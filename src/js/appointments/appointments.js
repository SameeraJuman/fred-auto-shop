// appointments page: calendar and list views, status filters, and the actions on each appointment
// the record drawer is in appointment-drawer.js and the new / edit / reschedule boxes are in appointment-modals.js

import { supabase } from "../lib/supabase.js";
import { initPage } from "../shared/page.js";
import { skeletonBlock, doneLoading } from "../shared/skeleton.js";
import { setButtonBusy, flashMatching } from "../shared/motion.js";
import { showToast } from "../shared/toast.js";
import { confirmDialog, isConfirmOpen } from "../shared/confirm-dialog.js";
import {
    STATUS, icon, escapeHtml, statusBadge, sameDay, formatDateTime, formatTime,
    vehicleLabel, reminderLabel, isOpenStatus,
} from "./shared.js";
import {
    initAppointmentDrawer, openAppointmentDrawer, refreshAppointmentDrawer, closeAppointmentDrawer, isAppointmentDrawerOpen,
} from "./appointment-drawer.js";
import {
    initAppointmentModals, openNewAppointment, openEditAppointment, openRescheduleAppointment, isAppointmentModalOpen,
} from "./appointment-modals.js";
import { syncAppointment, syncActionFor, needsSync } from "./calendar-sync.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MAX_EVENTS_PER_DAY = 3; // calendar cells show this many, then "+2 more"

// ---------- state ----------
const state = {
    appointments: [],
    view: "list",       // "list" or "calendar"
    range: "month",     // "month", "week" or "day" (day is picked by clicking a calendar day)
    cursor: startOfDay(new Date()), // any date inside the period on screen
    tab: "upcoming",    // "upcoming", "past" or "all"
    status: null,       // status filter, null shows every status
    userId: null,
    loading: true,      // true until the first load finishes, so the counts and empty states don't flash
};

const $ = (id) => document.getElementById(id);

// ---------- dates ----------
function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date, days) {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
}

// first and last moment of the period on screen, as [start, end)
function periodBounds() {
    const c = state.cursor;
    if (state.range === "day") return [startOfDay(c), addDays(startOfDay(c), 1)];
    if (state.range === "week") {
        const start = addDays(startOfDay(c), -c.getDay());
        return [start, addDays(start, 7)];
    }
    return [new Date(c.getFullYear(), c.getMonth(), 1), new Date(c.getFullYear(), c.getMonth() + 1, 1)];
}

function inPeriod(appointment) {
    const [start, end] = periodBounds();
    const date = new Date(appointment.appointment_datetime);
    return date >= start && date < end;
}

// ---------- loading ----------
function fetchAppointments() {
    return supabase
        .from("appointments")
        .select(`
            *,
            customers ( customer_id, full_name, phone_number ),
            vehicles ( vehicle_id, customer_id, year, make, model, plate_number, colour ),
            profiles ( full_name )
        `)
        .order("appointment_datetime", { ascending: true });
}

// pending lets the first load start before the login check finishes; later reloads fetch fresh
async function loadAppointments(pending = fetchAppointments()) {
    const { data, error } = await pending;

    if (error) {
        console.error("Could not load appointments:", error);
        // shown in both views, so the calendar isn't left showing placeholders
        const message = `
            <div class="card p-8 text-center space-y-3">
                <p class="text-sm font-semibold">Couldn't load appointments</p>
                <p class="text-xs text-muted">Check your connection and try again.</p>
                <button type="button" data-retry class="btn btn-secondary text-xs">Retry</button>
            </div>`;
        for (const box of [$("appointment-list"), $("appointment-calendar")]) {
            box.removeAttribute("aria-busy");
            box.innerHTML = message;
            box.querySelector("[data-retry]").addEventListener("click", () => loadAppointments());
        }
        return;
    }

    state.appointments = data ?? [];
    state.loading = false;
    render();

    // keep the drawer in step if it's showing one of these
    refreshAppointmentDrawer(state.appointments);
}

const findAppointment = (id) => state.appointments.find((a) => a.appointment_id === id);

// soft highlight on an appointment that was just saved (its list card or calendar entry)
const flashAppointment = (id) => id && flashMatching(`[data-open="${id}"]`);

// ---------- actions ----------

// saves a change to one appointment, syncs google calendar when asked, then reloads the page
// a failed sync leaves the change saved and shows a warning; the card then offers a retry
async function updateAppointment(appointment, changes, message, syncAction = null) {
    const saved = syncAction ? { ...changes, sync_status: "pending" } : changes;
    const { error } = await supabase.from("appointments").update(saved).eq("appointment_id", appointment.appointment_id);

    if (error) {
        console.error("Could not update appointment:", error);
        showToast("Couldn't save the change", "Please try again", "error");
        return false;
    }

    showToast(message, appointment.customers?.full_name ?? "");
    if (syncAction) await syncAppointment(appointment.appointment_id, syncAction);
    await loadAppointments();
    flashAppointment(appointment.appointment_id);
    return true;
}

// retry button on an appointment that google calendar doesn't match yet
async function retrySync(appointment) {
    const { ok, error } = await syncAppointment(appointment.appointment_id, syncActionFor(appointment), { quiet: true });
    if (ok) showToast("Synced to Google Calendar", appointment.customers?.full_name ?? "");
    else showToast("Still not synced to Google Calendar", error, "error");
    await loadAppointments();
    flashAppointment(appointment.appointment_id);
}

// button: the one that was clicked, which shows a spinner once the change is confirmed
async function setStatus(appointment, status, button = null) {
    const copy = {
        cancelled: {
            title: "Cancel this appointment?",
            message: `${appointment.customers?.full_name ?? "The customer"} on ${formatDateTime(appointment.appointment_datetime)}.`,
            confirmLabel: "Cancel appointment",
            cancelLabel: "Keep it",
            tone: "danger",
            done: "Appointment cancelled",
        },
        missed: {
            title: "Mark as missed?",
            message: "Use this when the customer didn't turn up. It counts towards the missed appointments report.",
            confirmLabel: "Mark as missed",
            cancelLabel: "Go back",
            tone: "danger",
            done: "Marked as missed",
        },
        completed: {
            title: "Mark as completed?",
            message: "Use this once the customer has come in for the visit.",
            confirmLabel: "Mark completed",
            cancelLabel: "Go back",
            tone: "primary",
            done: "Marked as completed",
        },
    }[status];

    if (!copy) return;
    const { done, ...dialog } = copy;
    if (!(await confirmDialog(dialog))) return;

    // cancelled ones come off the calendar; completed and missed ones stay on it as a record
    setButtonBusy(button, true);
    try {
        await updateAppointment(appointment, { status }, done, status === "cancelled" ? "delete" : null);
    } finally {
        setButtonBusy(button, false);
    }
}

// the calendar event's popup follows the reminder, so this updates the event too
async function toggleReminder(appointment) {
    const enabled = appointment.reminder_enabled === false;
    await updateAppointment(appointment, { reminder_enabled: enabled }, enabled ? "Reminder turned on" : "Reminder turned off", "update");
}

// ---------- heading counts and period ----------
function renderCounts() {
    if (state.loading) return; // the html starts with skeletons here
    doneLoading($("total-count"), $("range-count"));
    const today = new Date();
    const [start, end] = periodBounds();
    const containsToday = today >= start && today < end;

    // count only open appointments that are still ahead, same as the coming up tab
    const open = state.appointments.filter((a) =>
        inPeriod(a) && isOpenStatus(a.status) && new Date(a.appointment_datetime) >= new Date()).length;

    let when;
    if (state.range === "day") {
        when = sameDay(state.cursor, today) ? "today" : `on ${state.cursor.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
    } else if (state.range === "week") {
        when = containsToday ? "this week" : `week of ${start.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
    } else {
        when = containsToday ? "this month" : `in ${start.toLocaleDateString("en-US", { month: "long" })}`;
    }

    $("total-count").textContent = state.appointments.length;
    $("range-count").textContent = `${open} coming up ${when}`;
}

function renderPeriod() {
    const [start, end] = periodBounds();
    let text;

    if (state.range === "day") {
        text = state.cursor.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" });
    } else if (state.range === "week") {
        const last = addDays(end, -1);
        text = `${start.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${last.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
    } else {
        text = start.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }

    $("period").textContent = text;
}

// completed, cancelled and missed can never be coming up, so the tabs don't apply to them
function isClosedFilter() {
    return Boolean(state.status) && !isOpenStatus(state.status);
}

// ---------- toggles, tabs and status filters ----------
function renderControls() {
    document.querySelectorAll(".view-btn").forEach((btn) => {
        const selected = btn.dataset.view === state.view;
        btn.classList.toggle("bg-accent/15", selected);
        btn.classList.toggle("text-accent", selected);
        btn.classList.toggle("text-muted", !selected);
        btn.classList.toggle("hover:text-ink", !selected);
        btn.setAttribute("aria-pressed", selected);
    });

    document.querySelectorAll(".range-btn").forEach((btn) => {
        const selected = btn.dataset.range === state.range;
        btn.classList.toggle("bg-accent", selected);
        btn.classList.toggle("text-neutral-950", selected);
        btn.classList.toggle("text-muted", !selected);
        btn.classList.toggle("hover:text-ink", !selected);
        btn.setAttribute("aria-pressed", selected);
    });

    // the underline is always there (transparent when not selected), so the tabs never shift
    document.querySelectorAll(".tab-btn").forEach((btn) => {
        const selected = btn.dataset.tab === state.tab;
        btn.classList.toggle("border-accent", selected);
        btn.classList.toggle("text-accent", selected);
        btn.classList.toggle("border-transparent", !selected);
        btn.classList.toggle("text-muted", !selected);
        btn.classList.toggle("hover:text-ink", !selected);
        btn.setAttribute("aria-pressed", selected);
    });

    $("tabs").classList.toggle("hidden", state.view !== "list" || isClosedFilter());
    $("appointment-list").classList.toggle("hidden", state.view !== "list");
    $("appointment-calendar").classList.toggle("hidden", state.view !== "calendar");
}

function renderLegend() {
    // every chip keeps the same 1px border and padding whether it's selected or not,
    // only the colours change, so nothing moves when you click
    const base = "inline-flex items-center gap-2 px-2.5 py-1 rounded-md border text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer";
    const idle = "bg-raised border-transparent text-ink/80 hover:text-ink hover:border-line-strong";
    const now = new Date();

    // count what's in the shown period, and in list view only what's in the selected tab
    const counted = state.appointments.filter((a) => {
        if (!inPeriod(a)) return false;
        if (state.view !== "list" || state.tab === "all") return true;
        const upcoming = isOpenStatus(a.status) && new Date(a.appointment_datetime) >= now;
        return state.tab === "upcoming" ? upcoming : !upcoming;
    });

    // "all statuses" is selected when no status filter is set
    const allChip = `
        <button type="button" data-status="" aria-pressed="${!state.status}"
            class="${base} ${state.status ? idle : "bg-accent/10 border-accent text-accent"}">All statuses (${counted.length})</button>`;

    const inShownPeriod = state.appointments.filter(inPeriod);

    const statusChips = Object.entries(STATUS).map(([key, info]) => {
        const selected = state.status === key;
        // closed statuses ignore the tabs, open ones follow them
        const source = isOpenStatus(key) ? counted : inShownPeriod;
        const count = source.filter((a) => a.status === key).length;
        return `
            <button type="button" data-status="${key}" aria-pressed="${selected}"
                class="${base} ${selected ? info.chip : idle}">
                <span class="size-2 rounded-full ${info.dot}"></span>${info.label} (${count})
            </button>`;
    }).join("");

    $("legend").innerHTML = allChip + statusChips;
}

// ---------- list view ----------
function listedAppointments() {
    const now = new Date();

    const list = state.appointments.filter((a) => {
        if (!inPeriod(a)) return false;
        if (state.status && a.status !== state.status) return false;

        const upcoming = isOpenStatus(a.status) && new Date(a.appointment_datetime) >= now;
        // a closed status shows everything with that status, whichever tab was open
        if (isClosedFilter()) return true;
        if (state.tab === "upcoming") return upcoming;
        if (state.tab === "past") return !upcoming;
        return true;
    });

    // upcoming reads soonest first, past and all read newest first
    const direction = state.tab === "upcoming" ? 1 : -1;
    return list.sort((a, b) => direction * (new Date(a.appointment_datetime) - new Date(b.appointment_datetime)));
}

function dateBlock(appointment) {
    const date = new Date(appointment.appointment_datetime);
    const closed = !isOpenStatus(appointment.status);

    if (sameDay(date, new Date())) {
        return `<span class="text-[11px] font-bold tracking-wider text-accent">TODAY</span>`;
    }

    return `
        <span class="text-[10px] font-bold tracking-wider text-muted uppercase">${date.toLocaleDateString("en-US", { month: "short" })}</span>
        <span class="font-display text-lg font-bold leading-tight ${closed ? "text-muted" : "text-accent"}">${date.getDate()}</span>`;
}

function card(appointment) {
    const open = isOpenStatus(appointment.status);
    const reminderOn = appointment.reminder_enabled !== false;
    const name = appointment.customers?.full_name ?? "Unknown customer";

    return `
        <article data-open="${appointment.appointment_id}" tabindex="0" role="button"
            aria-label="Open appointment for ${escapeHtml(name)}"
            class="group card card-interactive px-4 py-4 flex items-center gap-4 focus:outline-none focus-visible:border-accent">

            <!-- date -->
            <div class="w-12 shrink-0 flex flex-col items-center justify-center text-center">${dateBlock(appointment)}</div>

            <div class="min-w-0 flex-1 space-y-1.5">
                <div class="flex flex-wrap items-center gap-2">
                    <h3 class="text-sm font-bold">${escapeHtml(name)}</h3>
                    ${statusBadge(appointment.status)}
                    <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-line-strong text-[10px] font-semibold text-muted">
                        ${icon(reminderOn ? "bell" : "bellOff", "size-3")} ${reminderLabel(appointment)}
                    </span>
                    ${needsSync(appointment) ? `
                    <span class="inline-flex items-center gap-1 pl-1.5 rounded border border-status-awaiting-parts/40 bg-status-awaiting-parts/10 text-[10px] font-semibold text-status-awaiting-parts">
                        ${icon("warning", "size-3")} Not synced to Google Calendar
                        <button type="button" data-action="sync" data-id="${appointment.appointment_id}"
                            class="px-1.5 py-0.5 border-l border-status-awaiting-parts/40 font-bold hover:bg-status-awaiting-parts/20 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
                            Retry
                        </button>
                    </span>` : ""}
                </div>
                <p class="flex items-center gap-1.5 text-xs font-semibold text-accent">
                    ${icon("wrench", "size-3.5")}<span class="truncate">${escapeHtml(appointment.service_requested)}</span>
                </p>
                <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                    <span>${formatDateTime(appointment.appointment_datetime)}</span>
                    <span aria-hidden="true">•</span>
                    <span class="inline-flex items-center gap-1">${icon("car", "size-3.5")}${escapeHtml(vehicleLabel(appointment.vehicles))}</span>
                </p>
            </div>

            <!-- quick actions; clicks here don't open the drawer -->
            <div class="flex items-center gap-1 shrink-0">
                <button type="button" data-action="reminder" data-id="${appointment.appointment_id}"
                    class="size-8 rounded-lg flex items-center justify-center transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed
                           ${reminderOn ? "text-accent hover:bg-accent/10" : "text-muted hover:bg-raised hover:text-ink"}"
                    title="${reminderOn ? "Turn reminder off" : "Turn reminder on"}" aria-label="${reminderOn ? "Turn reminder off" : "Turn reminder on"}"
                    aria-pressed="${reminderOn}" ${open ? "" : "disabled"}>
                    ${icon(reminderOn ? "bell" : "bellOff", "size-4")}
                </button>
                ${open ? `
                <button type="button" data-action="cancel" data-id="${appointment.appointment_id}"
                    class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-muted hover:text-status-overdue hover:bg-status-overdue/10 transition cursor-pointer">
                    Cancel
                </button>` : ""}
                <span class="text-muted group-hover:text-ink transition">${icon("chevronRight", "size-5")}</span>
            </div>
        </article>`;
}

// cards shaped like the real ones: date, name and badges, service, date and vehicle, quick actions
function listSkeleton() {
    return Array.from({ length: 4 }, (_, i) => `
        <div class="card px-4 py-4 flex items-center gap-4" aria-hidden="true">
            <div class="w-12 shrink-0 flex flex-col items-center gap-1.5">
                ${skeletonBlock("h-2.5 w-7")}
                ${skeletonBlock("h-5 w-6")}
            </div>
            <div class="min-w-0 flex-1 space-y-2">
                <div class="flex items-center gap-2">
                    ${skeletonBlock(`h-4 ${["w-32", "w-40", "w-28", "w-36"][i]}`)}
                    ${skeletonBlock("h-4 w-20 rounded")}
                </div>
                ${skeletonBlock(`h-3 ${["w-48", "w-40", "w-56", "w-44"][i]}`)}
                ${skeletonBlock("h-3 w-64 max-w-full")}
            </div>
            ${skeletonBlock("size-8 shrink-0 rounded-lg")}
        </div>`).join("");
}

function renderList() {
    if (state.loading) {
        $("appointment-list").setAttribute("aria-busy", "true");
        $("appointment-list").innerHTML = listSkeleton();
        return;
    }
    doneLoading($("appointment-list"));

    const list = listedAppointments();

    if (!list.length) {
        const message = state.status
            ? `No ${STATUS[state.status].label.toLowerCase()} appointments here.`
            : state.tab === "upcoming"
                ? "Nothing coming up in this period."
                : "No appointments in this period.";

        $("appointment-list").innerHTML = `
            <div class="border border-dashed border-line-strong rounded-xl p-10 text-center space-y-2">
                <p class="text-sm font-semibold">${message}</p>
                <p class="text-xs text-muted">Try another tab or period, or book a new appointment.</p>
            </div>`;
        return;
    }

    $("appointment-list").innerHTML = list.map(card).join("");
}

// ---------- calendar view ----------
function renderCalendar() {
    const [start, end] = periodBounds();

    // month view starts on the sunday before the 1st and always shows 6 weeks
    let first = start;
    let days = Math.round((end - start) / 86400000);
    if (state.range === "month") {
        first = addDays(start, -start.getDay());
        days = 42;
    }

    const today = new Date();
    const visible = state.appointments.filter((a) => !state.status || a.status === state.status);
    const tall = state.range !== "month";
    const columns = state.range === "day" ? "grid-cols-1" : "grid-cols-7";

    let html = `<div class="card overflow-hidden"><div class="grid ${columns} gap-px bg-line">`;

    if (state.range === "day") {
        html += `<div class="bg-table-head px-3 py-2.5 text-[11px] font-bold uppercase tracking-wider text-muted">
            ${state.cursor.toLocaleDateString("en-US", { weekday: "long" })}</div>`;
    } else {
        html += WEEKDAYS.map((d) => `<div class="bg-table-head px-2 py-2.5 text-center text-[11px] font-bold uppercase tracking-wider text-muted">${d}</div>`).join("");
    }

    for (let i = 0; i < days; i++) {
        const day = addDays(first, i);
        const outside = state.range === "month" && day.getMonth() !== state.cursor.getMonth();
        const isToday = sameDay(day, today);

        const dayAppointments = visible
            .filter((a) => sameDay(new Date(a.appointment_datetime), day))
            .sort((a, b) => new Date(a.appointment_datetime) - new Date(b.appointment_datetime));

        const limit = tall ? dayAppointments.length : MAX_EVENTS_PER_DAY;
        const shown = dayAppointments.slice(0, limit);

        // still loading: placeholder events the size of real ones, in a varying number per day (shifted each week)
        const placeholders = state.loading && !outside ? [1, 0, 2, 0, 1, 1, 0][(i + Math.floor(i / 7) * 3) % 7] + (tall ? 1 : 0) : 0;
        const extra = dayAppointments.length - shown.length;

        html += `
            <div data-day="${day.toLocaleDateString("en-CA")}" tabindex="0" role="button"
                aria-label="Show ${day.toLocaleDateString("en-US", { month: "long", day: "numeric" })}"
                class="${tall ? "min-h-64" : "min-h-28"} p-2 flex flex-col gap-1 cursor-pointer transition focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent
                       ${isToday ? "bg-accent/5 hover:bg-accent/10" : "bg-surface hover:bg-raised"} ${outside ? "opacity-40" : ""}">
                <span class="size-6 rounded-full flex items-center justify-center text-xs font-semibold
                    ${isToday ? "bg-accent text-neutral-950" : "text-ink"}">${day.getDate()}</span>
                ${shown.map((a) => `
                    <button type="button" data-open="${a.appointment_id}"
                        class="w-full text-left truncate rounded px-1.5 py-1 text-[10px] font-semibold cursor-pointer hover:brightness-125 ${STATUS[a.status]?.badge ?? "bg-raised text-muted"}">
                        ${formatTime(a.appointment_datetime)} · ${escapeHtml(a.customers?.full_name ?? "Appointment")}
                    </button>`).join("")}
                ${extra > 0 ? `<span class="px-1.5 text-[10px] font-semibold text-muted">+${extra} more</span>` : ""}
                ${Array.from({ length: placeholders }, () => skeletonBlock("h-[23px] w-full rounded")).join("")}
            </div>`;
    }

    html += "</div></div>";
    $("appointment-calendar").innerHTML = html;
    if (state.loading) $("appointment-calendar").setAttribute("aria-busy", "true");
    else doneLoading($("appointment-calendar"));
}

// ---------- page ----------
function render() {
    renderCounts();
    renderPeriod();
    renderControls();
    renderLegend();
    if (state.view === "list") renderList();
    else renderCalendar();
}

function movePeriod(step) {
    const c = state.cursor;
    if (state.range === "day") state.cursor = addDays(c, step);
    else if (state.range === "week") state.cursor = addDays(c, step * 7);
    else state.cursor = new Date(c.getFullYear(), c.getMonth() + step, 1);
    render();
}

// clicking a day in the calendar lists just that day
function showDay(isoDate) {
    const [y, m, d] = isoDate.split("-").map(Number);
    state.cursor = new Date(y, m - 1, d);
    state.range = "day";
    state.view = "list";
    state.tab = "all";
    render();
}

function openDrawer(id) {
    const appointment = findAppointment(id);
    if (appointment) openAppointmentDrawer(appointment);
}

function setupEvents() {
    $("new-appointment").addEventListener("click", () => openNewAppointment());

    document.querySelectorAll(".view-btn").forEach((btn) =>
        btn.addEventListener("click", () => {
            state.view = btn.dataset.view;
            // the calendar has no single-day grid worth showing, so go back to the week
            if (state.view === "calendar" && state.range === "day") state.range = "week";
            render();
        }),
    );

    document.querySelectorAll(".range-btn").forEach((btn) =>
        btn.addEventListener("click", () => {
            state.range = btn.dataset.range;
            render();
        }),
    );

    document.querySelectorAll(".tab-btn").forEach((btn) =>
        btn.addEventListener("click", () => {
            state.tab = btn.dataset.tab;
            render();
        }),
    );

    $("today").addEventListener("click", () => {
        state.cursor = startOfDay(new Date());
        render();
    });
    $("previous").addEventListener("click", () => movePeriod(-1));
    $("next").addEventListener("click", () => movePeriod(1));

    $("legend").addEventListener("click", (e) => {
        const btn = e.target.closest("[data-status]");
        if (!btn) return;
        // the all chip has an empty value, which clears the filter
        const key = btn.dataset.status || null;
        state.status = state.status === key ? null : key;
        render();
    });

    // list: the quick action buttons first, otherwise the card opens the drawer
    $("appointment-list").addEventListener("click", async (e) => {
        const action = e.target.closest("[data-action]");
        if (action) {
            e.stopPropagation();
            const appointment = findAppointment(action.dataset.id);
            if (!appointment || action.disabled) return;
            if (action.dataset.action === "cancel") {
                // asks first; the spinner starts once they confirm
                action.disabled = true;
                await setStatus(appointment, "cancelled", action);
                action.disabled = false;
                return;
            }
            // the reminder bell and sync retry save straight away: spinner only, they're small buttons
            setButtonBusy(action, true, { label: null });
            try {
                if (action.dataset.action === "reminder") await toggleReminder(appointment);
                if (action.dataset.action === "sync") await retrySync(appointment);
            } finally {
                setButtonBusy(action, false);
            }
            return;
        }
        const cardEl = e.target.closest("[data-open]");
        if (cardEl) openDrawer(cardEl.dataset.open);
    });

    // calendar: an appointment opens the drawer, anywhere else in the cell lists that day
    $("appointment-calendar").addEventListener("click", (e) => {
        const event = e.target.closest("[data-open]");
        if (event) return openDrawer(event.dataset.open);
        const day = e.target.closest("[data-day]");
        if (day) showDay(day.dataset.day);
    });

    // enter or space on a focused card or calendar day
    document.querySelector("main").addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const target = e.target;
        if (target.matches("article[data-open]")) {
            e.preventDefault();
            openDrawer(target.dataset.open);
        } else if (target.matches("[data-day]")) {
            e.preventDefault();
            showDay(target.dataset.day);
        }
    });
}

// links from other pages:
//   ?appointment=<id>                opens that appointment (dashboard)
//   ?new=1&customer=<id>             opens the new appointment box for that customer (customer details)
function handleLinks() {
    const params = new URLSearchParams(window.location.search);

    const id = params.get("appointment");
    const linked = id && findAppointment(id);
    if (linked) {
        state.cursor = startOfDay(new Date(linked.appointment_datetime));
        state.tab = "all";
        render();
        openAppointmentDrawer(linked);
    }

    if (["1", "true"].includes(params.get("new"))) {
        openNewAppointment({ customerId: params.get("customer") });
    }

    // tidy the address bar so a refresh doesn't open things again
    if (params.size) history.replaceState(null, "", window.location.pathname);
}

// picks up events that were deleted in google calendar
async function pullGoogleDeletions() {
    const { data, error } = await supabase.functions.invoke("calendar-sync", { body: { action: "pull" } });
    if (!error && data?.cancelled > 0) await loadAppointments();
}

async function init() {
    // draws the sidebar now (from the cached profile) and checks the login in the background
    const pageReady = initPage({ active: "appointments" });

    // the controls don't need any data, and the list shows skeletons while state.loading is true
    render();

    // the appointments load while the login is checked; row level security still decides what comes back
    const firstLoad = fetchAppointments();

    const session = await pageReady;
    if (!session) return;
    state.userId = session.user.id;

    initAppointmentDrawer({
        onStatus: setStatus,
        onEdit: (a) => openEditAppointment(a),
        // a missed one opens the same box, which books a new appointment and keeps the missed row
        onReschedule: (a) => openRescheduleAppointment(a),
        onSync: retrySync,
        // escape closes the box on top first, not the drawer behind it
        isCovered: () => isAppointmentModalOpen() || isConfirmOpen(),
    });

    initAppointmentModals({
        userId: state.userId,
        getAppointments: () => state.appointments,
        onSaved: async ({ appointmentId, closeDrawer }) => {
            if (closeDrawer && isAppointmentDrawerOpen()) closeAppointmentDrawer();
            await loadAppointments();
            // jump to the saved appointment's period so it's on screen
            const saved = appointmentId && findAppointment(appointmentId);
            if (saved && !inPeriod(saved)) {
                state.cursor = startOfDay(new Date(saved.appointment_datetime));
                render();
            }
            flashAppointment(appointmentId);
        },
    });

    setupEvents();
    await loadAppointments(firstLoad);
    handleLinks();
    pullGoogleDeletions();
}


init();
