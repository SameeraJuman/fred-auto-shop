// small message that slides up in the bottom right corner, then fades out; shared by every page
// (the motion comes from shared/motion.js, and is skipped for people with prefers-reduced-motion)
// usage:
//   import { showToast } from "../shared/toast.js";
//   showToast("Customer added", "Ravi Persaud was saved");
//   showToast("Couldn't save", "Check your connection and try again", "error");
//   showToast("Saved, but not synced", "Retry from the appointment", "warning");

import { slideIn, fadeOut } from "./motion.js";

const SHOW_FOR = 3500; // ms on screen before it fades out

const ICONS = {
    success: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z",
    error: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z",
    warning: "M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z",
};

// class names are written out in full so tailwind can find them
const TONES = {
    success: { border: "border-accent/40", icon: "bg-accent/20 text-accent", subtitle: "text-accent" },
    error: { border: "border-status-overdue/40", icon: "bg-status-overdue/20 text-status-overdue", subtitle: "text-status-overdue" },
    warning: { border: "border-status-awaiting-parts/40", icon: "bg-status-awaiting-parts/20 text-status-awaiting-parts", subtitle: "text-status-awaiting-parts" },
};

let timer = null;

const $ = (id) => document.getElementById(id);

function ensureMarkup() {
    if ($("app-toast")) return;
    document.body.insertAdjacentHTML("beforeend", `
        <div id="app-toast" role="status" aria-live="polite"
            class="hidden fixed bottom-6 right-6 z-80 pointer-events-none">
            <div id="app-toast-box" class="bg-surface border rounded-xl shadow-2xl px-4 py-3 flex items-center gap-3 max-w-sm">
                <span id="app-toast-icon" class="size-7 rounded-full flex items-center justify-center shrink-0">
                    <svg class="size-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path id="app-toast-path" /></svg>
                </span>
                <div class="min-w-0">
                    <p id="app-toast-title" class="text-xs font-bold text-ink"></p>
                    <p id="app-toast-subtitle" class="text-[11px]"></p>
                </div>
            </div>
        </div>`);
}

export function showToast(title, subtitle = "", tone = "success") {
    ensureMarkup();
    const look = TONES[tone] ?? TONES.success;

    $("app-toast-title").textContent = title;
    $("app-toast-subtitle").textContent = subtitle;
    $("app-toast-subtitle").className = `text-[11px] ${look.subtitle}`;
    $("app-toast-box").className = `bg-surface border ${look.border} rounded-xl shadow-2xl px-4 py-3 flex items-center gap-3 max-w-sm`;
    $("app-toast-icon").className = `size-7 rounded-full flex items-center justify-center shrink-0 ${look.icon}`;
    $("app-toast-path").setAttribute("d", ICONS[tone] ?? ICONS.success);

    const toast = $("app-toast");
    toast.classList.remove("hidden");
    slideIn(toast);

    clearTimeout(timer);
    timer = setTimeout(() => {
        timer = null;
        // a newer toast may have started while this one was fading
        fadeOut(toast, () => {
            if (!timer) toast.classList.add("hidden");
        });
    }, SHOW_FOR);
}
