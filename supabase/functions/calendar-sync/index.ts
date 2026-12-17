import { createClient } from "npm:@supabase/supabase-js@2";
import { allowedOrigins, calendarFetch, failed, getAccessToken, GoogleError } from "../_shared/google.ts";

// keeps one appointment in step with its event on the shop's shared google calendar
// body: { appointment_id: uuid, action: "create" | "update" | "delete" }
// the event details always come from the database, never from the browser

const TIME_ZONE = "America/Guyana";
const EVENT_MINUTES = 60; // same as the overlap window on the appointments page
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS = ["create", "update", "delete"];

// google lets us choose the event id (letters a-v and digits), and a uuid without dashes fits,
// so a double click or a retry on create can't make a second event
const eventIdFor = (appointmentId: string) => appointmentId.replace(/-/g, "").toLowerCase();

// e.g. 2015 Toyota Allion (PAA 1234)
function vehicleText(vehicle: { year?: number; make?: string; model?: string; plate_number?: string } | null) {
  if (!vehicle) return "Not sure yet";
  const name = [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ");
  return vehicle.plate_number ? `${name} (${vehicle.plate_number})` : name;
}

// short reference shown in the app, e.g. APT-2026-3F9A
const referenceId = (appointment: { appointment_id: string; appointment_datetime: string }) =>
  `APT-${new Date(appointment.appointment_datetime).getUTCFullYear()}-${appointment.appointment_id.replace(/-/g, "").slice(-4).toUpperCase()}`;

// the google event body for an appointment
// deno-lint-ignore no-explicit-any
function eventBody(appointment: any) {
  const start = new Date(appointment.appointment_datetime);
  const end = new Date(start.getTime() + EVENT_MINUTES * 60000);
  const name = appointment.customers?.full_name ?? "Customer";
  // 0 means a popup when the appointment starts, so only a missing value falls back to the default
  const leadMinutes = Number(appointment.reminder_lead_minutes ?? 60);

  return {
    // patching a previously deleted event with this brings it back
    status: "confirmed",
    summary: `${name} – ${appointment.service_requested}`,
    description: [
      `Customer: ${name}`,
      `Contact: ${appointment.contact_number}`,
      `Vehicle: ${vehicleText(appointment.vehicles)}`,
      `Service: ${appointment.service_requested}`,
      `Reference: ${referenceId(appointment)}`
    ].join("\n"),
    start: { dateTime: start.toISOString(), timeZone: TIME_ZONE },
    end: { dateTime: end.toISOString(), timeZone: TIME_ZONE },
    reminders: {
      useDefault: false,
      // only reminder_enabled turns the popup off; a lead time of 0 still gets one (minutes: 0)
      overrides: appointment.reminder_enabled === false
        ? []
        : [{ method: "popup", minutes: leadMinutes }]
    }
  };
}

// creates the event, or patches it if it already exists; returns the event id
// deno-lint-ignore no-explicit-any
async function createEvent(token: string, appointment: any): Promise<string> {
  const id = eventIdFor(appointment.appointment_id);
  const response = await calendarFetch(token, "/events", "POST", { id, ...eventBody(appointment) });

  // 409: an event with this id is already there (a retry, or one deleted earlier), so update it
  if (response.status === 409) {
    await response.body?.cancel();
    return await patchEvent(token, appointment, id, false);
  }
  if (!response.ok) return await failed(response, "create");

  const event = await response.json();
  return event.id;
}

// patches the event; if google has lost it, creates it again
// deno-lint-ignore no-explicit-any
async function patchEvent(token: string, appointment: any, eventId: string, createIfMissing = true): Promise<string> {
  const response = await calendarFetch(token, `/events/${encodeURIComponent(eventId)}`, "PATCH", eventBody(appointment));

  if ((response.status === 404 || response.status === 410) && createIfMissing) {
    await response.body?.cancel();
    return await createEvent(token, appointment);
  }
  if (!response.ok) return await failed(response, "update");

  const event = await response.json();
  return event.id;
}

// deletes the event; 404 and 410 mean it's already gone, which is fine
async function deleteEvent(token: string, eventId: string) {
  const response = await calendarFetch(token, `/events/${encodeURIComponent(eventId)}`, "DELETE");
  if (response.ok || response.status === 404 || response.status === 410) {
    await response.body?.cancel();
    return;
  }
  await failed(response, "delete");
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

    // any active staff member or admin can sync, since staff book appointments too
    const { data: caller, error: callerError } = await admin
      .from("profiles")
      .select("is_active")
      .eq("profile_id", authData.user.id)
      .single();

    if (callerError || caller?.is_active !== true) {
      return respond({ error: "Active staff account required" }, 403);
    }

    const body = await req.json().catch(() => null);

        // cancel appointments whose events were deleted in google calendar
    if (body?.action === "pull") {
      const since = new Date(Date.now() - 30 * 86400000).toISOString();
      const { data: rows, error } = await admin
        .from("appointments")
        .select("appointment_id, google_event_id")
        .in("status", ["scheduled", "rescheduled"])
        .not("google_event_id", "is", null)
        .gte("appointment_datetime", since);
      if (error) return respond({ error: "Couldn't load appointments" }, 500);

      const accessToken = await getAccessToken();
      let count = 0;

      for (const row of rows) {
        const response = await calendarFetch(accessToken, `/events/${encodeURIComponent(row.google_event_id)}`, "GET");
        // google still returns a deleted event, marked as cancelled
        const event = response.ok ? await response.json() : null;
        if (!response.ok) await response.body?.cancel();
        if (response.status !== 410 && event?.status !== "cancelled") continue;

        const { error: saveError } = await admin
          .from("appointments")
          .update({ status: "cancelled", google_event_id: null, sync_status: "synced" })
          .eq("appointment_id", row.appointment_id);
        if (!saveError) count++;
      }

      return respond({ success: true, cancelled: count });
    }

    const appointmentId = body?.appointment_id;
    const action = body?.action;

    if (typeof appointmentId !== "string" || !UUID_PATTERN.test(appointmentId) || !ACTIONS.includes(action)) {
      return respond({ error: "Send an appointment_id and an action of create, update or delete" }, 400);
    }

    const { data: appointment, error: loadError } = await admin
      .from("appointments")
      .select(`
        appointment_id, contact_number, service_requested, appointment_datetime,
        reminder_lead_minutes, reminder_enabled, status, google_event_id,
        customers ( full_name ),
        vehicles ( year, make, model, plate_number )
      `)
      .eq("appointment_id", appointmentId)
      .maybeSingle();

    if (loadError) {
      // these fields describe the query (missing column, bad join, etc.), never the caller's token or keys
      console.error("Could not load appointment:", {
        message: loadError.message,
        code: loadError.code,
        details: loadError.details,
        hint: loadError.hint
      });
      return respond({ error: "Couldn't load the appointment", code: loadError.code }, 500);
    }
    if (!appointment) {
      return respond({ error: "Appointment not found" }, 404);
    }

    // a cancelled appointment only ever leaves the calendar, and only a cancelled one can
    const cancelled = appointment.status === "cancelled";
    if (cancelled !== (action === "delete")) {
      return respond({
        error: cancelled
          ? "This appointment is cancelled, so it can only be removed from the calendar"
          : "Only cancelled appointments can be removed from the calendar"
      }, 409);
    }

    // saves the outcome on the appointment so the page knows whether google is up to date
    const saveSync = (changes: Record<string, unknown>) =>
      admin.from("appointments").update(changes).eq("appointment_id", appointmentId);

    // the stored id, or the one we'd have used if a previous save of it never finished
    const eventId = appointment.google_event_id ?? eventIdFor(appointmentId);

    try {
      const accessToken = await getAccessToken();

      if (action === "delete") {
        await deleteEvent(accessToken, eventId);
        const { error } = await saveSync({ google_event_id: null, sync_status: "synced" });
        if (error) console.error("Could not save sync result:", error);
        return respond({ success: true, google_event_id: null });
      }

      const savedId = action === "create"
        ? await createEvent(accessToken, appointment)
        : await patchEvent(accessToken, appointment, eventId);

      const { error } = await saveSync({ google_event_id: savedId, sync_status: "synced" });
      if (error) {
        console.error("Could not save sync result:", error);
        return respond({ error: "The calendar was updated, but the appointment couldn't be marked as synced" }, 500);
      }

      return respond({ success: true, google_event_id: savedId });
    } catch (error) {
      await saveSync({ sync_status: "failed" });
      if (error instanceof GoogleError) {
        return respond({ error: error.message }, error.status);
      }
      throw error;
    }
  } catch (error) {
    console.error("Calendar sync error:", error);
    return respond({ error: "Internal server error" }, 500);
  }
});
