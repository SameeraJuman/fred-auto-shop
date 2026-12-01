// google helpers shared by the calendar functions (calendar-sync, calendar-access)
// credentials come only from supabase secrets and are never logged

const CALENDAR_API = "https://www.googleapis.com/calendar/v3/calendars";

// a google failure we can describe to the user without leaking anything
export class GoogleError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

// the browser origins allowed to call the calendar functions: local dev plus whatever SITE_URL is set to
export function allowedOrigins() {
  const origins = new Set(["http://localhost:5173"]);
  const site = Deno.env.get("SITE_URL")?.trim().replace(/\/+$/, "");
  if (site) origins.add(site);
  return origins;
}

// swaps the shop account's refresh token for a short-lived access token
export async function getAccessToken() {
  const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
  const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");
  const refreshToken = Deno.env.get("GOOGLE_REFRESH_TOKEN");
  if (!clientId || !clientSecret || !refreshToken) {
    throw new GoogleError("Google Calendar is not configured", 500);
  }

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    })
  });

  if (!response.ok) {
    // only the status and google's error code are logged, never the body (it can echo credentials)
    const details = await response.json().catch(() => ({}));
    console.error("Google token exchange failed:", response.status, details?.error);
    if (details?.error === "invalid_grant") {
      throw new GoogleError("The shop's Google sign-in has expired. An admin needs to reconnect it", 502);
    }
    throw new GoogleError("Couldn't sign in to Google Calendar", 502);
  }

  const data = await response.json();
  return data.access_token as string;
}

// one call to the calendar api for the shop calendar; path is relative to it (e.g. "/events", "/acl")
// returns the response so callers can check the status
export async function calendarFetch(token: string, path: string, method: string, body?: object) {
  const calendarId = Deno.env.get("GOOGLE_CALENDAR_ID");
  if (!calendarId) throw new GoogleError("Google Calendar is not configured", 500);

  return await fetch(`${CALENDAR_API}/${encodeURIComponent(calendarId)}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: body ? JSON.stringify(body) : undefined
  });
}

// turns an unexpected calendar event response into a GoogleError
export async function failed(response: Response, what: string): Promise<never> {
  const details = await response.json().catch(() => ({}));
  console.error(`Google Calendar ${what} failed:`, response.status, details?.error?.status ?? "");
  if (response.status === 401 || response.status === 403) {
    throw new GoogleError("Google Calendar refused access to the shop calendar", 502);
  }
  if (response.status === 404) {
    throw new GoogleError("The shop calendar couldn't be found", 502);
  }
  throw new GoogleError(`Google Calendar couldn't ${what} the event`, 502);
}
