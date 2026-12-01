// keeps appointments in step with the shop's shared google calendar through the calendar-sync edge function
// the browser only sends the appointment id and what happened; the function reads the details itself
// and holds the google credentials, so nothing secret ever reaches this file
// usage:
//   import { syncAppointment, syncActionFor, needsSync } from "./calendar-sync.js";
//   await syncAppointment(id, "create");          // after booking
//   await syncAppointment(id, "update");          // after an edit, reschedule or reminder change
//   await syncAppointment(id, "delete");          // after cancelling
//   await syncAppointment(id, syncActionFor(a));  // retry button

import { supabase } from "../lib/supabase.js";
import { showToast } from "../shared/toast.js";
import { isOpenStatus } from "./shared.js";

// the action that brings google up to date with an appointment as it is now
export function syncActionFor(appointment) {
    if (appointment.status === "cancelled") return "delete";
    return appointment.google_event_id ? "update" : "create";
}

// true when google may not match the appointment, so the page shows the warning and retry button
// past appointments and closed ones without an event are left alone
export function needsSync(appointment) {
    if (!appointment || appointment.sync_status === "synced") return false;
    if (appointment.status === "cancelled") return Boolean(appointment.google_event_id);
    return isOpenStatus(appointment.status) && new Date(appointment.appointment_datetime) > new Date();
}

// calls the edge function; never throws, returns { ok, error }
// unless quiet is set, a failure shows a warning toast (the appointment itself is already saved)
export async function syncAppointment(appointmentId, action, { quiet = false } = {}) {
    let errorText = "";

    try {
        const { data, error } = await supabase.functions.invoke("calendar-sync", {
            body: { appointment_id: appointmentId, action },
        });

        if (error) {
            // the function puts its own message in the response body
            errorText = error.message;
            if (typeof error.context?.json === "function") {
                const details = await error.context.json().catch(() => null);
                if (details?.error) errorText = details.error;
            }
        } else if (!data?.success) {
            errorText = data?.error ?? "Unknown error";
        }
    } catch (err) {
        errorText = err?.message ?? "Network error";
    }

    if (!errorText) return { ok: true };

    console.error("Google Calendar sync failed:", errorText);
    if (!quiet) showToast("Saved, but not synced to Google Calendar", "You can retry from the appointment", "warning");
    return { ok: false, error: errorText };
}
