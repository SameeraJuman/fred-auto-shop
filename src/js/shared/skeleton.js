import { fadeIn } from "./motion.js";

// loading placeholders shown in the same spot and size as the real content
// every shape is built from the `skeleton` utility in main.css (a pulsing block in the theme's line colour)
//
// usage:
//   import { skeletonBlock, skeletonRows, skeletonCards, skeletonLines } from "../shared/skeleton.js";
//   skeletonRows($("jobs-body"), { rows: 10 });
//   $("list").innerHTML = skeletonCards(3);

// one block, e.g. skeletonBlock("h-8 w-12") for a stat number
// inline ones sit on the text line, so they can go inside headings and badges
export function skeletonBlock(size = "h-4 w-24", { inline = false } = {}) {
    const display = inline ? "inline-block align-middle" : "";
    return `<span class="skeleton ${display} ${size}" aria-hidden="true"></span>`;
}

// a few lines of text, the last one shorter like the end of a paragraph
export function skeletonLines(count = 3, { height = "h-3", gap = "space-y-2", widths = ["w-full", "w-11/12", "w-2/3"] } = {}) {
    const lines = Array.from({ length: count }, (_, i) =>
        skeletonBlock(`${height} ${i === count - 1 ? widths[widths.length - 1] : widths[i % (widths.length - 1)]}`),
    ).join("");
    return `<div class="${gap}" aria-hidden="true">${lines}</div>`;
}

// widths cycle per row so the table doesn't look like a grid of identical bars
const ROW_WIDTHS = [
    ["w-3/4", "w-1/2", "w-2/3"],
    ["w-1/2", "w-2/3", "w-3/4"],
    ["w-2/3", "w-3/4", "w-1/2"],
];

/**
 * fills a <tbody> with placeholder rows, one cell per visible column in the table's header
 * @param {HTMLElement} tbody
 * @param {object} [options]
 * @param {number} [options.rows] - how many rows
 * @param {string} [options.cell] - padding classes, the same as the real cells so the rows are the same height
 * @param {string} [options.bar] - height of the bar in each cell
 * @param {object} [options.columns] - per column overrides by index, e.g. { 0: "h-4 w-full", 4: "h-6 w-24 rounded-full" }
 */
export function skeletonRows(tbody, { rows = 6, cell = "px-5 py-4", bar = "h-4", columns = {} } = {}) {
    const headers = [...(tbody.closest("table")?.querySelectorAll("thead th") ?? [])];
    // columns hidden for this role (e.g. admin only) don't get a cell
    const visible = headers.filter((th) => !th.classList.contains("hidden"));
    const count = Math.max(1, visible.length);

    tbody.innerHTML = Array.from({ length: rows }, (_, r) => {
        const cells = Array.from({ length: count }, (_, c) => {
            const th = visible[c];
            const align = th?.classList.contains("text-right") ? "ml-auto" : th?.classList.contains("text-center") ? "mx-auto" : "";
            const size = columns[c] ?? `${bar} ${ROW_WIDTHS[r % 3][c % 3]}`;
            return `<td class="${cell}">${skeletonBlock(`${size} ${align}`)}</td>`;
        }).join("");
        return `<tr class="odd:bg-row even:bg-row-alt" aria-hidden="true">${cells}</tr>`;
    }).join("");

    tbody.setAttribute("aria-busy", "true");
}

// marks elements as showing skeletons, so doneLoading knows to fade the real content in
export function markLoading(...elements) {
    elements.forEach((el) => el?.setAttribute("aria-busy", "true"));
}

// call when real content replaces the skeletons: clears aria-busy and fades the content in
// (only the first time after loading, so filtering or searching later doesn't flicker)
export function doneLoading(...elements) {
    const loaded = elements.filter((el) => el?.hasAttribute("aria-busy"));
    loaded.forEach((el) => el.removeAttribute("aria-busy"));
    fadeIn(...loaded);
}

// cards for lists like today's appointments: an icon tile on the left and two lines of text
export function skeletonCards(count = 3, { tile = "size-10", padding = "p-3" } = {}) {
    return Array.from({ length: count }, (_, i) => `
        <div class="card ${padding} flex items-center gap-3" aria-hidden="true">
            ${skeletonBlock(`${tile} shrink-0 rounded-lg`)}
            <div class="min-w-0 flex-1 space-y-2">
                ${skeletonBlock(`h-4 ${["w-1/3", "w-2/5", "w-1/4"][i % 3]}`)}
                ${skeletonBlock(`h-3 ${["w-2/3", "w-1/2", "w-3/5"][i % 3]}`)}
            </div>
        </div>`).join("");
}

// rounded chips, e.g. status filters
export function skeletonChips(count = 4, size = "h-7 w-24") {
    return Array.from({ length: count }, () => skeletonBlock(`${size} rounded-full`)).join("");
}
