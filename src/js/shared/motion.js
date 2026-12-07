// shared ui motion: fade-ins, menus, overlays, busy buttons and "just saved" highlights
// the animations themselves are defined in main.css (--animate-*), together with the
// row-interactive, card-interactive, overlay-backdrop, modal-panel and drawer-panel utilities
//
// everything here uses tailwind's motion-safe: variant, so people with prefers-reduced-motion
// get the same states without the movement, and nothing ever waits on an animation to finish
//
// usage:
//   import { fadeIn, openPopover, closePopover, setButtonBusy, flash } from "../shared/motion.js";
//   fadeIn(tbody);                         // real rows replacing skeletons
//   openPopover(menu); closePopover(menu); // menus, dropdowns and small overlays
//   setButtonBusy(saveBtn, true);          // spinner + disabled while saving
//   flash(row);                            // soft highlight on a row or card that was just saved

// class names are written out in full so tailwind can find them
const FADE_IN = "motion-safe:animate-fade-in";
const FADE_OUT = "motion-safe:animate-fade-out";
const POP_IN = "motion-safe:animate-pop-in";
const POP_OUT = "motion-safe:animate-pop-out";
const TOAST_IN = "motion-safe:animate-toast-in";
const FLASH = "motion-safe:animate-flash";

export const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// plays a one-off animation class from the start, even if it ran on this element before
function play(el, className) {
    el.classList.remove(className);
    void el.offsetWidth; // reflow, so removing and re-adding the class restarts it
    el.classList.add(className);
    el.addEventListener("animationend", () => el.classList.remove(className), { once: true });
}

// plays an exit animation, then calls done; calls done straight away when there's nothing to play
function playOut(el, className, done) {
    el.classList.add(className);
    const running = !prefersReducedMotion() && getComputedStyle(el).animationName !== "none";
    if (!running) {
        el.classList.remove(className);
        done();
        return;
    }
    el.addEventListener("animationend", () => {
        el.classList.remove(className);
        done();
    }, { once: true });
}

// ---------- data arriving ----------

// fades content in, e.g. real rows replacing skeleton rows
export function fadeIn(...elements) {
    elements.forEach((el) => el && play(el, FADE_IN));
}

// ---------- menus, dropdowns and overlays ----------

// true when the element is closed or on its way out (so a quick second click reopens it)
export const isPopoverHidden = (el) => el.classList.contains("hidden") || el.dataset.closing === "true";

/**
 * shows a hidden menu, dropdown or overlay with a quick fade and scale-in
 * @param {HTMLElement} el
 * @param {object} [options]
 * @param {string} [options.display] - class to show it with when it's hidden with hidden/flex swaps (e.g. "flex")
 * @param {"pop"|"fade"} [options.effect] - pop scales in (menus, dialogs), fade doesn't (full screen layers)
 */
export function openPopover(el, { display = null, effect = "pop" } = {}) {
    if (!el) return;
    delete el.dataset.closing;
    el.classList.remove(POP_OUT, FADE_OUT);
    el.classList.remove("hidden");
    if (display) el.classList.add(display);
    play(el, effect === "fade" ? FADE_IN : POP_IN);
}

// hides it again with a quick fade-out; the element stops taking clicks straight away
export function closePopover(el, { display = null, effect = "pop" } = {}) {
    if (!el || isPopoverHidden(el)) return;
    el.dataset.closing = "true";
    el.classList.remove(POP_IN, FADE_IN);
    el.classList.add("pointer-events-none");
    playOut(el, effect === "fade" ? FADE_OUT : POP_OUT, () => {
        // it may have been reopened while fading out
        if (el.dataset.closing !== "true") return;
        delete el.dataset.closing;
        el.classList.remove("pointer-events-none");
        if (display) el.classList.remove(display);
        el.classList.add("hidden");
    });
}

export function togglePopover(el, open, options) {
    if (open) openPopover(el, options);
    else closePopover(el, options);
}

// ---------- toasts ----------

export function slideIn(el) {
    el.classList.remove(FADE_OUT);
    play(el, TOAST_IN);
}

export function fadeOut(el, done = () => {}) {
    playOut(el, FADE_OUT, done);
}

// ---------- busy buttons ----------

// small spinner that matches the button's text colour; it stays still with reduced motion
export function spinner(size = "size-4") {
    return `<svg class="${size} shrink-0 motion-safe:animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="3" class="opacity-25"></circle>
        <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="3" stroke-linecap="round"></path>
    </svg>`;
}

/**
 * disables a submit / save button and shows a spinner while a request runs, so it can't be pressed twice
 * the button's original contents (label, icons, shortcut hints) come back when it's set back to idle
 * @param {HTMLButtonElement} btn
 * @param {boolean} busy
 * @param {object} [options]
 * @param {string|null} [options.label] - text next to the spinner, e.g. "Saving..."; null shows only the spinner (icon buttons)
 */
export function setButtonBusy(btn, busy, { label = "Saving..." } = {}) {
    if (!btn) return;

    if (busy) {
        if (btn.dataset.busy === "true") return;
        btn.dataset.busy = "true";
        btn.dataset.idleHtml = btn.innerHTML;
        // keep the width it had, so the buttons around it don't move
        btn.style.minWidth = `${btn.offsetWidth}px`;
        btn.disabled = true;
        btn.setAttribute("aria-busy", "true");
        const small = btn.classList.contains("text-xs") || btn.classList.contains("text-[11px]");
        btn.innerHTML = `${spinner(small ? "size-3.5" : "size-4")}${label === null ? "" : `<span>${label}</span>`}`;
        return;
    }

    if (btn.dataset.busy !== "true") return;
    btn.innerHTML = btn.dataset.idleHtml;
    delete btn.dataset.busy;
    delete btn.dataset.idleHtml;
    btn.style.minWidth = "";
    btn.disabled = false;
    btn.removeAttribute("aria-busy");
}

// ---------- "just saved" highlight ----------

// a soft accent background that fades out over about a second
export function flash(...elements) {
    elements.forEach((el) => el && play(el, FLASH));
}

// flashes everything matching a selector, e.g. flashMatching(`[data-job="${id}"]`) after a reload
export function flashMatching(selector, root = document) {
    if (!selector) return;
    flash(...root.querySelectorAll(selector));
}
