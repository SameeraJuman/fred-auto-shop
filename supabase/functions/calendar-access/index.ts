import { createClient } from "npm:@supabase/supabase-js@2";
import { allowedOrigins, calendarFetch, getAccessToken, GoogleError } from "../_shared/google.ts";

// shares the shop's google calendar with staff as "reader" and removes it when they leave
// body: { action: "grant" | "revoke", profile_id: uuid } or { action: "sync_all" }
// emails always come from profiles, never from the browser
// existing roles are never downgraded, and an owner rule (the shop account) is never touched

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS = ["grant", "revoke", "sync_all"];

type Outcome = "shared" | "removed" | "unchanged" | "skipped";
type Person = { profile_id: string; full_name: string | null; email: string | null; is_active: boolean };

// a problem with one person's email (e.g. no google account), so sync_all can carry on with the rest
class PersonError extends GoogleError {
  constructor(message: string) {
    super(message, 422);
  }
}

const nameOf = (person: Person) => person.full_name || person.email || "Unnamed";
const ruleIdFor = (email: string) => `user:${email}`;

// turns an unexpected acl response into an error; only the status and google's reason are logged
async function aclFailed(response: Response, what: string): Promise<never> {
  const details = await response.json().catch(() => ({}));
  const reason = details?.error?.errors?.[0]?.reason ?? details?.error?.status ?? "";
  console.error(`Google Calendar ${what} failed:`, response.status, reason);

  if (response.status === 401 || response.status === 403) {
    throw new GoogleError(
      "Google refused to change who can see the shop calendar. The shop's Google sign-in may need reconnecting with calendar sharing (calendar.acls) allowed",
      502
    );
  }
  if (response.status === 400) {
    throw new PersonError("Google couldn't share with this email. It needs to be a Google account (e.g. Gmail)");
  }
  if (response.status === 404) {
    throw new GoogleError("The shop calendar couldn't be found", 502);
  }
  throw new GoogleError(`Google Calendar couldn't ${what}`, 502);
}

// the person's current role on the shop calendar, or null when there's no rule (a 404 isn't an error here)
async function currentRole(token: string, email: string): Promise<string | null> {
  const response = await calendarFetch(token, `/acl/${encodeURIComponent(ruleIdFor(email))}`, "GET");
  if (response.status === 404 || response.status === 410) {
    await response.body?.cancel();
    return null;
  }
  if (!response.ok) return await aclFailed(response, "check sharing");

  const rule = await response.json();
  return rule.role ?? null;
}

// adds a reader rule only when the person has no rule at all; any existing role is left as it is
async function grant(token: string, email: string): Promise<Outcome> {
  const role = await currentRole(token, email);
  if (role === "owner") return "skipped";
  if (role) return "unchanged";

  const response = await calendarFetch(token, "/acl?sendNotifications=true", "POST", {
    role: "reader",
    scope: { type: "user", value: email }
  });
  // 409: the rule appeared in the meantime, which is fine
  if (response.status === 409) {
    await response.body?.cancel();
    return "unchanged";
  }
  if (!response.ok) return await aclFailed(response, "share the calendar");

  await response.body?.cancel();
  return "shared";
}

// removes any role except owner; 404 and 410 mean it's already gone
async function revoke(token: string, email: string): Promise<Outcome> {
  const role = await currentRole(token, email);
  if (role === "owner") return "skipped";
  if (!role) return "unchanged";

  const response = await calendarFetch(token, `/acl/${encodeURIComponent(ruleIdFor(email))}`, "DELETE");
  if (response.ok || response.status === 404 || response.status === 410) {
    await response.body?.cancel();
    return "removed";
  }
  return await aclFailed(response, "remove calendar access");
}

// active staff get access, deactivated staff lose it
async function apply(token: string, person: Person): Promise<Outcome> {
  const email = person.email?.trim().toLowerCase();
  if (!email) throw new PersonError("There's no email on this account");
  return person.is_active ? await grant(token, email) : await revoke(token, email);
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const originAllowed = !origin || allowedOrigins().has(origin);

  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
    Vary: "Origin"
  };
  // only echo back origins we know; the browser blocks every other site
  if (origin && originAllowed) headers["Access-Control-Allow-Origin"] = origin;

  const respond = (body: object, status = 200) =>
    new Response(JSON.stringify(body), { status, headers });

  if (!originAllowed) {
    return respond({ error: "Origin not allowed" }, 403);
  }

  if (req.method === "OPTIONS") {
    return new Response(null, { headers });
  }

  if (req.method !== "POST") {
    return respond({ error: "Method not allowed" }, 405);
  }

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // check who is asking
    const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) {
      return respond({ error: "Unauthorized" }, 401);
    }

    const authClient = createClient(url, anonKey);
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) {
      return respond({ error: "Unauthorized" }, 401);
    }

    const admin = createClient(url, serviceKey);

    // only active admins who have finished setting their password can change calendar access
    const { data: caller, error: callerError } = await admin
      .from("profiles")
      .select("role, is_active, must_set_password")
      .eq("profile_id", authData.user.id)
      .single();

    if (
      callerError ||
      caller?.role !== "admin" ||
      caller?.is_active !== true ||
      caller?.must_set_password !== false
    ) {
      return respond({ error: "Admin access required" }, 403);
    }

    const body = await req.json().catch(() => null);
    const action = body?.action;
    const profileId = body?.profile_id;

    if (!ACTIONS.includes(action) || (action !== "sync_all" && (typeof profileId !== "string" || !UUID_PATTERN.test(profileId)))) {
      return respond({ error: "Send an action of grant, revoke or sync_all, with a profile_id for grant and revoke" }, 400);
    }

    try {
      if (action === "sync_all") {
        const { data: people, error: loadError } = await admin
          .from("profiles")
          .select("profile_id, full_name, email, is_active");

        if (loadError) {
          console.error("Could not load staff:", { message: loadError.message, code: loadError.code });
          return respond({ error: "Couldn't load the staff list", code: loadError.code }, 500);
        }

        const accessToken = await getAccessToken();
        const totals = { shared: 0, removed: 0, unchanged: 0, skipped: 0 };
        const failures: { name: string; error: string }[] = [];

        // one at a time keeps us well inside google's rate limits for a shop-sized list
        for (const person of people as Person[]) {
          try {
            totals[await apply(accessToken, person)]++;
          } catch (error) {
            // a bad email only fails that person; anything else (e.g. no permission) stops the whole sync
            if (!(error instanceof PersonError)) throw error;
            failures.push({ name: nameOf(person), error: error.message });
          }
        }

        return respond({ success: true, ...totals, failed: failures });
      }

      const { data: person, error: personError } = await admin
        .from("profiles")
        .select("profile_id, full_name, email, is_active")
        .eq("profile_id", profileId)
        .maybeSingle();

      if (personError) {
        console.error("Could not load staff member:", { message: personError.message, code: personError.code });
        return respond({ error: "Couldn't load the staff member", code: personError.code }, 500);
      }
      if (!person) {
        return respond({ error: "Staff member not found" }, 404);
      }

      // access follows the account: only active accounts get it, only deactivated ones lose it
      if (person.is_active !== (action === "grant")) {
        return respond({
          error: person.is_active
            ? "This account is active, so its calendar access can't be removed"
            : "This account is deactivated, so the calendar can't be shared with it"
        }, 409);
      }

      const result = await apply(await getAccessToken(), person as Person);
      return respond({ success: true, result });
    } catch (error) {
      if (error instanceof GoogleError) {
        return respond({ error: error.message }, error.status);
      }
      throw error;
    }
  } catch (error) {
    console.error("Calendar access error:", error);
    return respond({ error: "Internal server error" }, 500);
  }
});
