// every keyboard shortcut in the app, in one place: the list, the key handling, the hover hints and the help panel
//
// how it works:
// - each shortcut points at an element that's already on the page (a button to click or a search box to focus),
//   so a shortcut does exactly what clicking does, and does nothing when that element is hidden or disabled
// - page.js calls decorateShortcuts() straight away (hover hints + aria-keyshortcuts) and
//   enableShortcuts() once the login check has passed, with the real role (never the cached one)
// - escape is handled by each window, menu and drawer itself; it's listed in the help panel
//
// keys are written as "n", "/", "?", "g j" (g, then j) or "mod+enter" (ctrl on windows, cmd on a mac)
//
// usage (for buttons built in javascript):
//   import { shortcutHint, shortcutAria } from "../shared/shortcuts.js";
//   `<button aria-keyshortcuts="${shortcutAria("mod+enter")}" class="btn relative group">Save ${shortcutHint("mod+enter", "above")}</button>`

import { openPopover, closePopover } from "./motion.js";

const platform = navigator.userAgentData?.platform ?? navigator.platform ?? "";
export const isMac = /mac|iphone|ipad/i.test(platform);

// ---------- the shortcuts ----------

// how long after "g" the second key still counts
const SEQUENCE_MS = 1000;

// anywhere in the app; adminOnly ones are never shown to or run for staff
const GLOBAL_SHORTCUTS = [
    { keys: "mod+k", label: "Search customers, jobs and plates", run: openTopbarSearch },
    { keys: "?", label: "Show keyboard shortcuts", run: () => openHelp() },
];

// "g" then a letter goes to a page; `nav` matches the sidebar's link keys
export const GO_SHORTCUTS = [
    { keys: "g d", nav: "dashboard", label: "Go to dashboard", href: (role) => (role === "admin" ? "/pages/admin/" : "/pages/dashboard.html") },
    { keys: "g j", nav: "jobs", label: "Go to jobs", href: () => "/pages/jobs.html" },
    { keys: "g c", nav: "customers", label: "Go to customers", href: () => "/pages/customers.html" },
    { keys: "g a", nav: "appointments", label: "Go to appointments", href: () => "/pages/appointments.html" },
    { keys: "g p", nav: "partsAlerts", label: "Go to parts alerts", href: () => "/pages/admin/parts.html", adminOnly: true },
    { keys: "g r", nav: "reports", label: "Go to reports", href: () => "/pages/admin/reports.html", adminOnly: true },
    { keys: "g s", nav: "staff", label: "Go to staff management", href: () => "/pages/admin/staff.html", adminOnly: true },
];

// per page: `target` is clicked, or focused when `focus` is true; `hint` is where the hover hint goes when it isn't the target
// page keys are initPage's `page` option (its `active` sidebar key unless set)
const PAGE_SHORTCUTS = {
    dashboard: [
        { keys: "/", label: "Search the dashboard", target: "#dashboard-search", focus: true },
        { keys: "n", label: "New job", target: '[data-open="job"]' },
        { keys: "b", label: "New appointment", target: '[data-open="appointment"]' },
    ],
    jobs: [
        { keys: "/", label: "Search jobs", target: "#search", focus: true },
        { keys: "n", label: "New job", target: "#new-job-btn" },
    ],
    customers: [
        { keys: "/", label: "Search customers", target: "#search", focus: true },
        { keys: "n", label: "New customer", target: "#new-customer-btn" },
    ],
    customerDetails: [
        { keys: "n", label: "New job for this customer", target: "#new-job-btn" },
        { keys: "e", label: "Edit customer", target: "#edit-btn" },
    ],
    appointments: [
        { keys: "n", label: "New appointment", target: "#new-appointment" },
        { keys: "t", label: "Jump to today", target: "#today" },
        { keys: "v", label: "Switch between calendar and list", target: '.view-btn[aria-pressed="false"]', hint: ".view-btn" },
    ],
    partsAlerts: [
        { keys: "/", label: "Search parts", target: "#parts-search", focus: true, adminOnly: true },
        { keys: "n", label: "Add part", target: "#add-part-btn", adminOnly: true },
    ],
    reports: [],
    staff: [
        { keys: "n", label: "Invite staff", target: "#add-staff-btn", adminOnly: true },
    ],
};

// handled by the open window itself (escape) or the form handler below; listed in the help panel
const WINDOW_SHORTCUTS = [
    { keys: "mod+enter", label: "Save / submit the open form" },
    { keys: "esc", label: "Close the open window, menu or search" },
];

// ---------- labels ----------

const KEY_NAMES = { mod: isMac ? "⌘" : "Ctrl", enter: "Enter", esc: "Esc" };
const keyName = (k) => KEY_NAMES[k] ?? k.toUpperCase();

// each key you press, e.g. ["G", "J"], ["Ctrl+Enter"] or ["⌘Enter"]
function keyParts(keys) {
    return keys.split(" ").map((step) => step.split("+").map(keyName).join(isMac && step.startsWith("mod+") ? "" : "+"));
}

// e.g. "Ctrl+Enter", "⌘K", "N" or "G J"
export const shortcutLabel = (keys) => keyParts(keys).join(" ");

// value for aria-keyshortcuts; sequences like "g j" have no aria form, so they get none
export function shortcutAria(keys) {
    if (keys.includes(" ")) return "";
    return keys
        .split("+")
        .map((k) => (k === "mod" ? (isMac ? "Meta" : "Control") : k === "enter" ? "Enter" : k === "esc" ? "Escape" : k))
        .join("+");
}

// the faint hint shown on hover or keyboard focus; the element needs "relative group"
// place "above" for buttons near the bottom of the screen; align "left" for buttons near the left edge
export function shortcutHint(keys, place = "below", align = "right") {
    const position = place === "above" ? "bottom-full mb-1.5" : "top-full mt-1.5";
    const side = align === "left" ? "left-0" : "right-0";
    return `
        <span role="tooltip" data-shortcut-hint class="pointer-events-none absolute ${position} ${side} z-10 whitespace-nowrap font-mono text-[10px] normal-case tracking-wide text-muted/70
                   opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-hover:delay-300 group-focus-visible:opacity-100">
            <kbd>${shortcutLabel(keys)}</kbd>
        </span>`;
}

// adds the hover hint and aria-keyshortcuts to a button that's already on the page (e.g. a modal's save button in the html)
export function addShortcutHint(el, keys, place = "below") {
    if (!el || el.querySelector("[data-shortcut-hint]")) return;
    const aria = shortcutAria(keys);
    if (aria) el.setAttribute("aria-keyshortcuts", aria);
    el.classList.add("relative", "group");
    el.insertAdjacentHTML("beforeend", shortcutHint(keys, place));
}

// the small key badge inside a search box (same look as the dashboard's original one)
function searchBadge(keys) {
    return `<kbd data-shortcut-badge aria-hidden="true" class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[10px] text-muted border border-line-strong bg-raised rounded px-1.5 py-0.5">${shortcutLabel(keys)}</kbd>`;
}

// ---------- state ----------

let current = { page: null, role: null };
let enabled = false;
let pendingG = 0; // time "g" was pressed, 0 when not waiting for a second key

const allowed = (shortcut, role) => !shortcut.adminOnly || role === "admin";

// the shortcuts this person can use on this page, for the help panel and the key handler
function available() {
    const { page, role } = current;
    return {
        page: (PAGE_SHORTCUTS[page] ?? []).filter((s) => allowed(s, role)),
        go: GO_SHORTCUTS.filter((s) => allowed(s, role)),
        global: GLOBAL_SHORTCUTS,
        windows: WINDOW_SHORTCUTS,
    };
}

// ---------- page decoration ----------

/**
 * adds the hover hints and aria-keyshortcuts to this page's shortcut targets
 * runs before the login check, so the page looks finished straight away (staff never reach admin-only pages)
 * @param {string} page - key in PAGE_SHORTCUTS
 */
export function decorateShortcuts(page) {
    for (const shortcut of PAGE_SHORTCUTS[page] ?? []) {
        for (const el of document.querySelectorAll(shortcut.hint ?? shortcut.target)) {
            const aria = shortcutAria(shortcut.keys);
            if (aria) el.setAttribute("aria-keyshortcuts", aria);

            if (shortcut.focus) {
                // search boxes get a key badge inside the field, like the dashboard search had
                if (!el.parentElement.querySelector("[data-shortcut-badge]")) {
                    el.classList.add("pr-10");
                    el.insertAdjacentHTML("afterend", searchBadge(shortcut.keys));
                }
            } else if (!el.querySelector("[data-shortcut-hint]")) {
                el.classList.add("relative", "group");
                el.insertAdjacentHTML("beforeend", shortcutHint(shortcut.keys));
            }
        }
    }
}

/**
 * turns the shortcuts on for this page and role; called by page.js once the login check passes
 * @param {object} options
 * @param {string} options.page
 * @param {"staff"|"admin"} options.role - the verified role
 */
export function enableShortcuts({ page, role }) {
    current = { page, role };
    if (enabled) return;
    enabled = true;
    // capture phase, so this sees keys before the page's own handlers (which still handle escape)
    window.addEventListener("keydown", onKeyDown, true);
}

// ---------- checks ----------

// the person is typing somewhere, so plain keys belong to the field
function isTyping(target) {
    return Boolean(target?.closest?.("input, textarea, select, [contenteditable=''], [contenteditable='true']"));
}

// on screen and not hidden by an ancestor (display, visibility or opacity 0 while fading out)
function isShown(el) {
    if (!el?.isConnected) return false;
    if (el.closest("[hidden], [inert], [data-closing='true']")) return false;
    return el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : el.offsetParent !== null;
}

const isUsable = (el) => isShown(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true";

// open windows (modals, drawers, the drawer's own boxes, the help panel), the top-most first
function openLayers() {
    const layers = [...document.querySelectorAll("[aria-modal='true'], [data-shortcut-scope]")].filter(isShown);
    // a box inside a drawer is above the drawer
    const innermost = layers.filter((layer) => !layers.some((other) => other !== layer && layer.contains(other)));
    const z = (el) => Number.parseInt(getComputedStyle(el).zIndex, 10) || 0;
    // highest z-index first; later in the page wins a tie
    return innermost
        .map((el, i) => ({ el, i }))
        .sort((a, b) => z(b.el) - z(a.el) || b.i - a.i)
        .map(({ el }) => el);
}

// ---------- key handling ----------

// "mod+k", "mod+enter", "mod+s", or the plain key ("n", "/", "?"), or null for anything else
function describe(e) {
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const otherMod = isMac ? e.ctrlKey : e.metaKey;
    if (e.altKey || otherMod) return null;
    if (mod) {
        if (e.shiftKey) return null;
        const key = e.key.toLowerCase();
        if (key === "enter" || key === "k" || key === "s") return `mod+${key}`;
        return null; // every other ctrl / cmd shortcut stays with the browser (ctrl+n, t, w, r, f...)
    }
    if (e.key.length !== 1) return null;
    // shift + a letter isn't a shortcut, but "?" (and "/" on some keyboards) need shift
    if (e.shiftKey && /[a-z]/i.test(e.key)) return null;
    return e.key.toLowerCase();
}

function onKeyDown(e) {
    if (e.defaultPrevented || e.isComposing) return;
    const key = describe(e);
    if (!key) return;

    if (helpOpen()) return; // the help panel has its own keys (escape, tab)

    // ctrl / cmd + enter submits the open form; ctrl / cmd + s is a hidden alias that also blocks the browser's save window
    if (key === "mod+enter" || key === "mod+s") {
        const layer = openLayers()[0];
        if (!layer) return; // no form open: ctrl+s is the browser's again
        e.preventDefault();
        if (!e.repeat) submitLayer(layer);
        return;
    }

    // everything below is for the page itself, so not while a window is open on top of it
    if (openLayers().length) return;

    if (key === "mod+k") {
        e.preventDefault();
        openTopbarSearch();
        return;
    }

    // plain keys belong to whatever field the person is typing in
    if (isTyping(e.target) || e.repeat) {
        pendingG = 0;
        return;
    }

    const { page, go, global } = available();

    // second key of a "g" sequence
    if (pendingG && Date.now() - pendingG < SEQUENCE_MS) {
        pendingG = 0;
        const target = go.find((s) => s.keys === `g ${key}`);
        if (target) {
            e.preventDefault();
            window.location.href = target.href(current.role);
        }
        return;
    }
    pendingG = 0;

    if (key === "g") {
        pendingG = Date.now();
        e.preventDefault();
        return;
    }

    const shortcut = [...global, ...page].find((s) => s.keys === key);
    if (!shortcut) return;

    if (shortcut.run) {
        e.preventDefault();
        shortcut.run();
        return;
    }

    // the element might be hidden (an admin only control, a page still loading) or disabled: then do nothing
    const el = [...document.querySelectorAll(shortcut.target)].find(isUsable);
    if (!el) return;
    e.preventDefault();
    if (shortcut.focus) {
        el.focus();
        el.select?.();
    } else {
        el.click();
    }
}

// presses the open window's main button: one marked data-shortcut-submit, otherwise its submit button
function submitLayer(layer) {
    const own = (el) => el.closest("[aria-modal='true'], [data-shortcut-scope]") === layer;
    const candidates = [
        ...layer.querySelectorAll("[data-shortcut-submit]"),
        ...layer.querySelectorAll("button[type='submit']"),
    ].filter(own);
    const button = candidates.find(isUsable);
    button?.click();
}

// the search in the top bar (on every page)
function openTopbarSearch() {
    const toggle = document.getElementById("search-toggle");
    const input = document.getElementById("global-search");
    if (!toggle || !input) return;
    if (toggle.getAttribute("aria-expanded") === "true") input.focus();
    else toggle.click();
}

// ---------- help panel ----------

let helpRoot = null;
let helpReturnFocus = null;

const helpOpen = () => Boolean(helpRoot) && !helpRoot.classList.contains("hidden") && helpRoot.dataset.closing !== "true";

const kbdHtml = (keys) =>
    keyParts(keys)
        .map((part) => `<kbd class="inline-flex min-w-6 justify-center rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-[11px] text-ink">${part}</kbd>`)
        .join(`<span class="text-[10px] text-muted">then</span>`);

function helpSection(title, list) {
    if (!list.length) return "";
    return `
        <section>
            <h3 class="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted">${title}</h3>
            <ul class="divide-y divide-line rounded-xl border border-line">
                ${list.map((s) => `
                    <li class="flex items-center justify-between gap-4 px-3 py-2 text-sm">
                        <span>${s.label}</span>
                        <span class="flex shrink-0 items-center gap-1">${kbdHtml(s.keys)}</span>
                    </li>`).join("")}
            </ul>
        </section>`;
}

function buildHelp() {
    document.body.insertAdjacentHTML("beforeend", `
        <div id="shortcut-help" class="hidden fixed inset-0 z-90 items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="shortcut-help-title">
            <div data-help-backdrop class="absolute inset-0 bg-black/60 backdrop-blur-[2px]"></div>
            <div class="relative w-full max-w-lg max-h-[85vh] flex flex-col card shadow-2xl">
                <header class="flex items-center justify-between gap-3 px-5 py-4 border-b border-line shrink-0">
                    <h2 id="shortcut-help-title" class="font-display text-base font-bold">Keyboard shortcuts</h2>
                    <button type="button" data-help-close aria-label="Close keyboard shortcuts"
                        class="size-8 rounded-lg bg-raised hover:bg-line-strong text-muted hover:text-ink flex items-center justify-center transition cursor-pointer">
                        <svg class="size-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
                    </button>
                </header>
                <div data-help-body tabindex="0" class="overflow-y-auto p-5 space-y-5 focus:outline-none"></div>
            </div>
        </div>`);
    helpRoot = document.getElementById("shortcut-help");
    helpRoot.addEventListener("click", (e) => {
        if (e.target.closest("[data-help-close]") || e.target.matches("[data-help-backdrop]")) closeHelp();
    });
    // capture phase, so escape and tab here don't reach the page underneath
    window.addEventListener("keydown", onHelpKey, true);
}

/** opens the list of shortcuts this person can use on this page */
export function openHelp() {
    if (!enabled) return; // not until the login check has passed, so the list matches the real role
    if (!helpRoot) buildHelp();
    if (helpOpen()) return;

    const { page, go, global, windows } = available();
    helpRoot.querySelector("[data-help-body]").innerHTML =
        helpSection("This page", page) +
        helpSection("Go to", go) +
        helpSection("Anywhere", global) +
        helpSection("In windows and forms", windows) +
        `<p class="text-xs text-muted">Letter shortcuts don't work while you're typing in a field.</p>`;

    helpReturnFocus = document.activeElement;
    openPopover(helpRoot, { display: "flex", effect: "fade" });
    openPopover(helpRoot.querySelector(".card"));
    helpRoot.querySelector("[data-help-close]").focus();
}

function closeHelp() {
    if (!helpOpen()) return;
    closePopover(helpRoot, { display: "flex", effect: "fade" });
    helpReturnFocus?.focus?.();
}

// escape closes it; tab and shift+tab stay inside it
function onHelpKey(e) {
    if (!helpOpen()) return;
    if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeHelp();
        return;
    }
    if (e.key === "Tab") {
        const focusable = [...helpRoot.querySelectorAll("button, [href], [tabindex]:not([tabindex='-1'])")].filter(isShown);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const inside = helpRoot.contains(document.activeElement);
        if (e.shiftKey && (document.activeElement === first || !inside)) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
            e.preventDefault();
            first.focus();
        }
        e.stopImmediatePropagation();
        return;
    }
    // any other shortcut waits until the panel is closed
    if (e.key !== "Shift") e.stopImmediatePropagation();
}
