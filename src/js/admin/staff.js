// staff management page (admins only)
// lists every account, invites new staff and deactivates or reactivates accounts

import { supabase } from "../lib/supabase.js";
import { initPage } from "../shared/page.js";
import { skeletonChips, skeletonRows, markLoading, doneLoading } from "../shared/skeleton.js";
import { setButtonBusy, flashMatching } from "../shared/motion.js";
import { confirmDialog, isConfirmOpen } from "../shared/confirm-dialog.js";
import { showToast } from "../shared/toast.js";
import { addShortcutHint } from "../shared/shortcuts.js";
import { setupInviteForm } from "./invite.js";

// label and pill classes for each account status
// class names are written out in full so tailwind can find them
const statuses = {
    active:      { label: "Active",      pill: "status-delivered" },
    invited:     { label: "Invited",     pill: "status-in-progress" },
    deactivated: { label: "Deactivated", pill: "status-not-started" },
};

const roles = {
    admin: { label: "Admin", pill: "status-ready" },
    staff: { label: "Staff", pill: "status-not-started" },
};

// order the chips appear in
const chipKeys = ["active", "invited", "deactivated"];

// filled from supabase in loadStaff()
let roster = [];
let me = null; // the signed in admin's profile

let statusFilter = "all";
let isBusy = false;
let isInviteOpen = false;
let lastFocused = null;

const $ = (id) => document.getElementById(id);

// text from the database gets escaped before it goes into html
function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text ?? "";
    return div.innerHTML;
}

// ---------- small helpers ----------

// deactivated beats invited, so a deactivated invite shows as deactivated
function statusOf(person) {
    if (!person.is_active) return "deactivated";
    if (person.must_set_password) return "invited";
    return "active";
}

const nameOf = (person) => person.full_name || person.email || "Unnamed";
const isMe = (person) => person.profile_id === me?.profile_id;

function initials(name) {
    return name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? "")
        .join("");
}

// e.g. 16 Nov 2026
const formatDate = (value) =>
    value ? new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—";

const pill = (look) =>
    `<span class="pill ${look.pill}"><span class="size-1.5 rounded-full bg-current"></span>${look.label}</span>`;

// ---------- loading from supabase ----------

// placeholders for the chips and the table (the count cards start as skeletons in the html)
// the count cards and chips fade in when the roster arrives (the table body is marked by skeletonRows)
const countParts = () => ["count-all", "count-active", "count-invited", "count-deactivated", "status-chips"].map((id) => $(id));

function showSkeletons() {
    markLoading(...countParts());
    $("status-chips").innerHTML = skeletonChips(4, "h-7 w-28");
    // name (avatar), email, role pill, status pill, added, action button
    skeletonRows($("staff-body"), {
        rows: 5,
        columns: { 0: "h-9 w-44", 1: "h-4 w-48", 2: "h-6 w-20 rounded-full", 3: "h-6 w-24 rounded-full", 4: "h-4 w-24", 5: "h-8 w-24 rounded-lg" },
    });
}

function showMessageRow(text) {
    doneLoading($("staff-body"));
    $("staff-body").innerHTML = `<tr><td colspan="6" class="p-8 text-center text-muted">${text}</td></tr>`;
}

async function loadStaff() {
    const { data, error } = await supabase
        .from("profiles")
        .select("profile_id, full_name, email, role, is_active, must_set_password, created_at, deactivated_at")
        .order("created_at", { ascending: false });

    if (error) {
        console.error("Could not load staff:", error);
        $("staff-error").textContent = "Couldn't load the staff list. Refresh the page to try again.";
        $("staff-error").classList.remove("hidden");
        showMessageRow("No staff to show.");
        ["active", "invited", "deactivated", "all"].forEach((key) => ($(`count-${key}`).textContent = "—"));
        $("status-chips").innerHTML = "";
        return false;
    }

    $("staff-error").classList.add("hidden");
    roster = data;
    return true;
}

// ---------- counts and chips ----------
function renderCounts() {
    const count = (key) => roster.filter((p) => statusOf(p) === key).length;

    $("count-all").textContent = roster.length;
    chipKeys.forEach((key) => ($(`count-${key}`).textContent = count(key)));

    const chip = (key, label, total) => {
        const selected = statusFilter === key;
        return `
        <button type="button" data-status="${key}" aria-pressed="${selected}"
          class="px-3 py-1.5 rounded-full text-[11px] font-bold tracking-wide uppercase transition cursor-pointer
          ${selected ? "bg-accent text-neutral-950" : "bg-inset text-ink/75 hover:bg-raised"}">
          ${label} (${total})
        </button>`;
    };

    $("status-chips").innerHTML =
        chip("all", "All", roster.length) +
        chipKeys.map((key) => chip(key, statuses[key].label, count(key))).join("");
    doneLoading(...countParts());
}

// ---------- table ----------

// buttons for one row; you can't change your own account
function actionButtons(person) {
    if (isMe(person)) {
        return `<span class="text-xs text-muted">Your account</span>`;
    }
    if (!person.is_active) {
        return `<button type="button" data-action="reactivate" data-id="${person.profile_id}" class="btn btn-secondary px-3 py-1.5 text-xs">Reactivate</button>`;
    }
    // plain red text until hovered (transparent border keeps the size the same on hover)
    return `<button type="button" data-action="deactivate" data-id="${person.profile_id}"
        class="btn px-3 py-1.5 text-xs text-status-overdue border border-transparent hover:bg-status-overdue/10 hover:border-status-overdue/40">Deactivate</button>`;
}

function renderTable() {
    // deactivated accounts go to the bottom
    const list = roster
        .filter((p) => statusFilter === "all" || statusOf(p) === statusFilter)
        .sort((a, b) => Number(statusOf(a) === "deactivated") - Number(statusOf(b) === "deactivated"));

    if (!list.length) {
        showMessageRow("No staff found for this filter.");
        return;
    }

    doneLoading($("staff-body"));
    $("staff-body").innerHTML = list
        .map((p) => {
            // deactivated: name, email, role and added date fade back and the avatar goes grey;
            // the "deactivated on" date (missing for accounts deactivated before it was recorded),
            // the status pill and the reactivate button stay at full strength
            const off = !p.is_active;
            const dim = off ? "opacity-50" : "";
            return `
      <tr data-id="${p.profile_id}" class="odd:bg-row even:bg-row-alt">
        <td class="px-5 py-4">
          <div class="flex items-center gap-3">
            <span class="size-9 shrink-0 rounded-full bg-accent/15 text-accent text-xs font-bold flex items-center justify-center ${off ? "grayscale opacity-50" : ""}">
              ${escapeHtml(initials(nameOf(p)))}
            </span>
            <span class="min-w-0">
              <span class="block text-sm font-semibold ${dim}">${escapeHtml(nameOf(p))}</span>
              ${off && p.deactivated_at ? `<span class="block text-xs text-muted">Deactivated on ${formatDate(p.deactivated_at)}</span>` : ""}
            </span>
            ${isMe(p) ? `<span class="rounded bg-accent px-1.5 py-0.5 text-[10px] font-bold text-neutral-950">YOU</span>` : ""}
          </div>
        </td>
        <td class="px-5 py-4 text-sm text-muted"><span class="${dim}">${escapeHtml(p.email)}</span></td>
        <td class="px-5 py-4"><span class="inline-flex ${dim}">${pill(roles[p.role] ?? roles.staff)}</span></td>
        <td class="px-5 py-4">${pill(statuses[statusOf(p)])}</td>
        <td class="px-5 py-4 text-sm text-muted whitespace-nowrap"><span class="${dim}">${formatDate(p.created_at)}</span></td>
        <td class="px-5 py-4 text-right">${actionButtons(p)}</td>
      </tr>`;
        })
        .join("");
}

function renderAll() {
    renderCounts();
    renderTable();
}

// ---------- shop calendar access ----------

const RETRY_HINT = "You can retry with Sync calendar access.";

// the error text an edge function sent back, or the fallback
async function errorText(error, data, fallback) {
    let text = data?.error ?? fallback;
    try {
        text = (await error?.context?.json())?.error ?? text;
    } catch {
        // body wasn't JSON, keep what we have
    }
    return text;
}

// calls the calendar-access edge function; never throws, returns { ok, data, error }
async function callCalendarAccess(body) {
    try {
        const { data, error } = await supabase.functions.invoke("calendar-access", { body });
        if (error || !data?.success) {
            console.error("Calendar access error:", error ?? data);
            return { ok: false, error: await errorText(error, data, "Google Calendar didn't respond.") };
        }
        return { ok: true, data };
    } catch (err) {
        console.error("Calendar access error:", err);
        return { ok: false, error: "Google Calendar didn't respond." };
    }
}

// shares the calendar with one account (grant) or removes it (revoke) after the account change is saved
// a failure only warns: the invite or (de)activation has already happened and stays as it is
async function updateCalendarAccess(profileId, action, warningTitle) {
    const result = profileId
        ? await callCalendarAccess({ action, profile_id: profileId })
        : { ok: false, error: "The new account's id wasn't returned." };

    if (!result.ok) showToast(warningTitle, `${result.error} ${RETRY_HINT}`, "warning");
    return result.ok;
}

// e.g. "Shared with 2, removed 1"
function syncSummary(data) {
    const parts = [];
    if (data.shared) parts.push(`shared with ${data.shared}`);
    if (data.removed) parts.push(`removed ${data.removed}`);
    if (data.skipped) parts.push(`skipped ${data.skipped} (calendar owner)`);
    if (!parts.length) return "Everyone was already up to date.";
    const text = parts.join(", ");
    return text[0].toUpperCase() + text.slice(1) + ".";
}

// shares with every active account and removes every deactivated one
async function syncCalendarAccess() {
    const button = $("sync-calendar-btn");
    if (button.disabled) return;
    setButtonBusy(button, true, { label: "Syncing..." });

    const result = await callCalendarAccess({ action: "sync_all" });

    setButtonBusy(button, false);

    if (!result.ok) {
        showToast("Couldn't sync calendar access", result.error, "error");
        return;
    }

    const failed = result.data.failed ?? [];
    if (failed.length) {
        const names = failed.map((f) => f.name).join(", ");
        showToast(
            `Calendar access synced, but ${failed.length} failed`,
            `${names}: ${failed[0].error}`,
            "warning",
        );
        return;
    }
    showToast("Calendar access synced", syncSummary(result.data));
}

// ---------- deactivate / reactivate ----------

// soft highlight on someone's row after their account changes
const flashPerson = (id) => id && flashMatching(`#staff-body tr[data-id="${id}"]`);

// calls the manage-staff edge function, which checks the caller is an admin
// button: the one that was clicked, which spins once the change is confirmed
async function changeAccess(person, action, button = null) {
    const deactivating = action === "deactivate";

    const confirmed = await confirmDialog({
        title: deactivating ? `Deactivate ${nameOf(person)}?` : `Reactivate ${nameOf(person)}?`,
        message: deactivating
            ? "They won't be able to sign in. Their jobs and records stay as they are."
            : "They'll be able to sign in again.",
        confirmLabel: deactivating ? "Deactivate" : "Reactivate",
        tone: deactivating ? "danger" : "primary",
    });
    if (!confirmed) return;

    isBusy = true;
    setButtonBusy(button, true, { label: deactivating ? "Deactivating..." : "Reactivating..." });
    const { data, error } = await supabase.functions.invoke("manage-staff", {
        body: { action, profile_id: person.profile_id },
    });

    if (error || !data?.success) {
        isBusy = false;
        setButtonBusy(button, false);
        // the function puts its own error message in the response body
        console.error("Manage staff error:", error ?? data);
        showToast(`Couldn't ${action} account`, await errorText(error, data, "Please try again."), "error");
        return;
    }

    showToast(deactivating ? "Account deactivated" : "Account reactivated", nameOf(person));
    if (await loadStaff()) {
        renderAll();
        flashPerson(person.profile_id);
    }

    // the account change is saved; now follow it on the shop calendar
    await updateCalendarAccess(
        person.profile_id,
        deactivating ? "revoke" : "grant",
        deactivating
            ? "Account deactivated, but calendar access wasn't removed"
            : "Account reactivated, but the calendar wasn't shared",
    );
    isBusy = false;
}

// ---------- invite modal ----------

function openInvite() {
    if (isInviteOpen) return;
    lastFocused = document.activeElement;
    $("inviteForm").reset();

    $("invite-modal").classList.remove("hidden");
    document.body.classList.add("overflow-hidden");
    // next frame so the fade-in transition actually runs
    requestAnimationFrame(() => {
        $("invite-modal").querySelector("[data-modal-backdrop]").classList.replace("opacity-0", "opacity-100");
        $("invite-box").classList.remove("opacity-0", "scale-95");
    });
    isInviteOpen = true;
    $("inviteFullName").focus();
}

// force skips the "still sending" check, for closing right after a successful invite
function closeInvite(force = false) {
    // don't close while the invite is still sending
    if (!isInviteOpen || (!force && $("inviteButton").disabled)) return;

    $("invite-modal").querySelector("[data-modal-backdrop]").classList.replace("opacity-100", "opacity-0");
    $("invite-box").classList.add("opacity-0", "scale-95");
    document.body.classList.remove("overflow-hidden");
    isInviteOpen = false;
    setTimeout(() => {
        if (!isInviteOpen) $("invite-modal").classList.add("hidden");
    }, 200);
    lastFocused?.focus?.();
}

// ---------- events ----------
function setupEvents() {
    addShortcutHint($("inviteButton"), "mod+enter", "above");
    // filter chips (one listener on the container)
    $("status-chips").addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-status]");
        if (!btn) return;
        statusFilter = btn.dataset.status;
        renderAll();
    });

    // deactivate and reactivate buttons
    $("staff-body").addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-action]");
        if (!btn || isBusy) return;
        const person = roster.find((p) => p.profile_id === btn.dataset.id);
        if (person) changeAccess(person, btn.dataset.action, btn);
    });

    // invite modal
    $("add-staff-btn").addEventListener("click", openInvite);
    $("invite-modal").addEventListener("click", (e) => {
        if (e.target.closest("[data-modal-close]") || e.target.matches("[data-modal-backdrop]")) closeInvite();
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && isInviteOpen && !isConfirmOpen()) closeInvite();
    });

    // after an invite: close the modal, show a toast, reload the table and share the shop calendar
    setupInviteForm({
        onInvited: async (email, profileId) => {
            closeInvite(true);
            showToast("Invitation sent", email);
            if (await loadStaff()) {
                renderAll();
                flashPerson(profileId);
            }
            await updateCalendarAccess(profileId, "grant", "Invitation sent, but the calendar wasn't shared");
        },
    });

    $("sync-calendar-btn").addEventListener("click", syncCalendarAccess);
}

// ---------- start ----------
async function main() {
    // draws the sidebar now (from the cached profile) and checks the login in the background
    const pageReady = initPage({ active: "staff", adminOnly: true });
    showSkeletons();

    // the roster loads while the login is checked; row level security still decides what comes back,
    // and nothing is drawn until the check says this is an admin
    const loading = loadStaff();

    const page = await pageReady;
    if (!page) return;

    me = page.profile;
    setupEvents();

    if (await loading) renderAll();
}

main();
