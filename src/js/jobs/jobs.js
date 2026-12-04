import { supabase } from "../lib/supabase.js";
import { initPage } from "../shared/page.js";
import { skeletonBlock, skeletonChips, skeletonRows, markLoading, doneLoading } from "../shared/skeleton.js";
import { flashMatching } from "../shared/motion.js";
import { initNewJobModal, openNewJobModal } from "./new-job-modal.js";
import { initJobDrawer, openJobDrawer, isJobDrawerOpen } from "./job-drawer.js";

// label, pill class and dot class for each status (keys match the job_status enum)
// class names are written out in full so tailwind can find them
const statuses = {
    overdue:          { label: "Overdue",          pill: "status-overdue",        dot: "bg-status-overdue" },
    in_progress:      { label: "In Progress",      pill: "status-in-progress",    dot: "bg-status-in-progress" },
    awaiting_parts:   { label: "Awaiting Parts",   pill: "status-awaiting-parts", dot: "bg-status-awaiting-parts" },
    not_started:      { label: "Not Started",      pill: "status-not-started",    dot: "bg-status-not-started" },
    ready_for_pickup: { label: "Ready for Pickup", pill: "status-ready",          dot: "bg-status-ready" },
    delivered:        { label: "Delivered",        pill: "status-delivered",      dot: "bg-status-delivered" },
};

// order the chips appear in
const chipKeys = ["overdue", "in_progress", "awaiting_parts", "not_started", "ready_for_pickup"];

const PAGE_SIZE = 10; // rows per page

// filled from supabase in loadJobs()
let jobs = [];

// what the user has picked
let view = "active";      // 'active' or 'delivered'
let statusFilter = "all"; // 'all' or a status key
let currentPage = 1;
let isLoaded = false; // nothing is drawn from `jobs` until the first load finishes, so empty states never flash

// page elements
const body = document.getElementById("jobs-body");
const search = document.getElementById("search");
const chipsBox = document.getElementById("status-chips");
const noResults = document.getElementById("no-results");
const totalCount = document.getElementById("total-count");
const showingText = document.getElementById("showing-text");
const pagination = document.getElementById("pagination");

const activeJobs = () => jobs.filter((j) => j.status !== "delivered");
const deliveredJobs = () => jobs.filter((j) => j.status === "delivered");

// small svg icons
const chevronLeft = `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="m15 6-6 6 6 6" /></svg>`;
const chevronRight = `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>`;

// text from the database gets escaped before it goes into html
function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text ?? "";
    return div.innerHTML;
}

// ---------- loading from supabase ----------

// one row of the table spanning every column, used for loading and error messages
function showMessageRow(html) {
    doneLoading(body);
    body.innerHTML = `<tr><td colspan="5" class="p-8 text-center text-muted">${html}</td></tr>`;
    noResults.classList.add("hidden");
}

// placeholders in the same spots as the real content, so nothing moves when it arrives
function showSkeletons() {
    totalCount.innerHTML = skeletonBlock("h-3.5 w-16", { inline: true });
    document.querySelectorAll(".view-btn").forEach((btn) => {
        btn.className = "view-btn px-3 py-1.5 rounded-md text-muted";
        btn.innerHTML = `${btn.dataset.view === "active" ? "Active" : "Delivered"} ${skeletonBlock("h-3 w-6", { inline: true })}`;
    });
    chipsBox.innerHTML = skeletonChips(6, "h-[30px] w-28");
    showTableSkeleton();
    showingText.innerHTML = skeletonBlock("h-4 w-32");
    pagination.innerHTML = skeletonBlock("h-10 w-40 rounded-none");
    // so these fade in when the jobs arrive (the table body is marked by skeletonRows)
    markLoading(totalCount, chipsBox, showingText, pagination, ...document.querySelectorAll(".view-btn"));
}

function showTableSkeleton() {
    noResults.classList.add("hidden");
    skeletonRows(body, {
        rows: PAGE_SIZE,
        // problem, customer, vehicle (+ plate), status pill, arrow
        columns: { 0: "h-4 w-5/6", 2: "h-6 w-48", 3: "h-6 w-28 rounded-full", 4: "size-4" },
    });
}

// the first load shows skeleton rows; reloads after a save keep the current rows until the new ones arrive
async function loadJobs() {
    if (!isLoaded) showTableSkeleton();

    // customers and vehicles are joined through the foreign keys on jobs
    const { data, error } = await supabase
        .from("jobs")
        .select(`
            job_id,
            problem_description,
            status,
            registered_at,
            customers ( full_name ),
            vehicles ( make, model, year, plate_number )
        `)
        .order("registered_at", { ascending: false });

    if (error) {
        console.error("Could not load jobs:", error);
        showMessageRow(`Couldn't load jobs. <button id="retry-btn" class="text-accent font-semibold hover:underline cursor-pointer">Try again</button>`);
        document.getElementById("retry-btn").addEventListener("click", async () => {
            if (await loadJobs()) renderAll();
        });
        return false;
    }

    // flatten each row into the shape the table uses
    jobs = data.map((row) => ({
        id: row.job_id,
        problem: row.problem_description,
        status: row.status,
        customer: row.customers?.full_name ?? "Unknown customer",
        vehicle: row.vehicles
            ? `${row.vehicles.year} ${row.vehicles.make} ${row.vehicles.model}`
            : "Unknown vehicle",
        plate: row.vehicles?.plate_number ?? "",
    }));

    isLoaded = true;
    return true;
}

// ---------- active / delivered switch ----------
function renderToggle() {
    if (!isLoaded) return;
    document.querySelectorAll(".view-btn").forEach((btn) => {
        const isActive = btn.dataset.view === view;
        const count = btn.dataset.view === "active" ? activeJobs().length : deliveredJobs().length;
        btn.textContent = `${btn.dataset.view === "active" ? "Active" : "Delivered"} (${count})`;
        btn.className =
            "view-btn px-3 py-1.5 rounded-md transition " +
            (isActive ? "bg-accent text-neutral-950" : "text-muted hover:text-ink");
    });
}

// ---------- status chips ----------
function renderChips() {
    if (!isLoaded) return;
    // chips only make sense on the active view
    chipsBox.classList.toggle("hidden", view === "delivered");
    const list = activeJobs();

    const chip = (key, label, count) => {
        const selected = statusFilter === key;
        const dot = key === "all" ? "" : `<span class="w-1.5 h-1.5 rounded-full ${statuses[key].dot}"></span>`;
        return `
        <button data-status="${key}"
          class="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold tracking-wide uppercase transition
          ${selected ? "bg-accent text-neutral-950" : "bg-inset text-ink/75 hover:bg-raised"}">
          ${dot}${label} (${count})
        </button>`;
    };

    chipsBox.innerHTML =
        chip("all", "All", list.length) +
        chipKeys.map((k) => chip(k, statuses[k].label, list.filter((j) => j.status === k).length)).join("");
}

// ---------- table ----------
function renderTable() {
    if (!isLoaded) return;
    doneLoading(body);
    const term = search.value.toLowerCase().trim();
    const base = view === "active" ? activeJobs() : deliveredJobs();

    // match search text and the selected chip
    const filtered = base.filter((j) => {
        const text = `${j.customer} ${j.vehicle} ${j.plate} ${j.problem}`.toLowerCase();
        const statusOk = view === "delivered" || statusFilter === "all" || j.status === statusFilter;
        return text.includes(term) && statusOk;
    });

    // work out which rows belong on this page
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    const start = (currentPage - 1) * PAGE_SIZE;
    const pageJobs = filtered.slice(start, start + PAGE_SIZE);

    body.innerHTML = pageJobs
        .map((j) => {
            const status = statuses[j.status] ?? statuses.not_started;
            return `
      <tr data-id="${j.id}" class="group odd:bg-row even:bg-row-alt row-interactive">
        <td class="px-5 py-4">
          <p class="text-ink text-sm leading-snug line-clamp-2">${escapeHtml(j.problem)}</p>
        </td>
        <td class="px-5 py-4 text-sm font-semibold">${escapeHtml(j.customer)}</td>
        <td class="px-5 py-4">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span class="text-sm font-semibold">${escapeHtml(j.vehicle)}</span>
            ${j.plate ? `<span class="plate">${escapeHtml(j.plate)}</span>` : ""}
          </div>
        </td>
        <td class="px-5 py-4 text-center">
          <span class="pill ${status.pill}">
            <span class="w-1.5 h-1.5 rounded-full bg-current"></span>${status.label}
          </span>
        </td>
        <td class="px-5 py-4 text-muted group-hover:text-ink">${chevronRight}</td>
      </tr>`;
        })
        .join("");

    noResults.classList.toggle("hidden", filtered.length > 0);
    renderFooter(filtered.length, start, pageJobs.length, totalPages);
}

// ---------- footer: count and page buttons ----------

// page list like 1 … 4 5 6 … 100, always keeps first and last page
function pageNumbers(total, current) {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);

    const pages = [1];
    const from = Math.max(2, current - 1);
    const to = Math.min(total - 1, current + 1);

    if (from > 2) pages.push("...");
    for (let p = from; p <= to; p++) pages.push(p);
    if (to < total - 1) pages.push("...");
    pages.push(total);
    return pages;
}

function renderFooter(total, start, shown, totalPages) {
    // left side text
    showingText.innerHTML =
        total === 0
            ? `Showing <span class="font-semibold text-ink">0</span>`
            : `Showing <span class="font-semibold text-ink">${start + 1}–${start + shown}</span>
         of <span class="font-semibold text-ink">${total}</span>`;

    // one page button
    const pageBtn = (content, page, { current = false, disabled = false } = {}) => `
      <button data-page="${page}" ${disabled ? "disabled" : ""}
        class="min-w-10 h-10 px-3 flex items-center justify-center border-l border-line-strong first:border-l-0 transition
        ${current ? "bg-raised text-ink font-semibold" : "text-muted hover:bg-raised hover:text-ink"}
        disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent">
        ${content}
      </button>`;

    pagination.innerHTML =
        pageBtn(chevronLeft, currentPage - 1, { disabled: currentPage === 1 }) +
        pageNumbers(totalPages, currentPage)
            .map((p) =>
                p === "..."
                    ? `<span class="min-w-10 h-10 px-3 flex items-center justify-center border-l border-line-strong text-muted">…</span>`
                    : pageBtn(p, p, { current: p === currentPage }),
            )
            .join("") +
        pageBtn(chevronRight, currentPage + 1, { disabled: currentPage === totalPages });
}

// ---------- draw everything ----------
function renderAll() {
    if (!isLoaded) return;
    totalCount.textContent = `${view === "active" ? activeJobs().length : deliveredJobs().length} total`;
    renderToggle();
    renderChips();
    renderTable();
    doneLoading(totalCount, chipsBox, showingText, pagination, ...document.querySelectorAll(".view-btn"));
}

// soft highlight on a job's row after it's created or saved (if it's on this page of the table)
const flashJob = (id) => id && flashMatching(`#jobs-body tr[data-id="${id}"]`);

// ---------- events ----------
function setupEvents() {
    // active / delivered switch
    document.querySelectorAll(".view-btn").forEach((btn) =>
        btn.addEventListener("click", () => {
            view = btn.dataset.view;
            statusFilter = "all";
            currentPage = 1;
            renderAll();
        }),
    );

    // status chips (one listener on the container)
    chipsBox.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-status]");
        if (!btn) return;
        statusFilter = btn.dataset.status;
        currentPage = 1;
        renderChips();
        renderTable();
    });

    // search box
    search.addEventListener("input", () => {
        currentPage = 1;
        renderTable();
    });

    // page buttons
    pagination.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-page]");
        if (!btn || btn.disabled) return;
        currentPage = Number(btn.dataset.page);
        renderTable();
    });

    // clicking a row opens the job details drawer
    body.addEventListener("click", (e) => {
        const row = e.target.closest("tr[data-id]");
        if (row) openJobDrawer(row.dataset.id);
    });
}

// ---------- keyboard shortcut ----------

// ctrl+j opens the new job modal (cmd+j on a mac)
// ctrl+n can't be used: chrome keeps it for "new window" and pages can't take it over
function setupNewJobShortcut() {
    const platform = navigator.userAgentData?.platform ?? navigator.platform ?? "";
    const isMac = /mac|iphone|ipad/i.test(platform);

    // show the right hint on the button
    document.querySelector("[data-shortcut-label]").textContent = isMac ? "⌘J" : "Ctrl+J";
    document.getElementById("new-job-btn").setAttribute("aria-keyshortcuts", isMac ? "Meta+J" : "Control+J");

    document.addEventListener("keydown", (e) => {
        const modifier = isMac ? e.metaKey : e.ctrlKey;
        if (!modifier || e.shiftKey || e.altKey || e.repeat || e.key.toLowerCase() !== "j") return;

        e.preventDefault(); // stops the browser opening its downloads page
        if (isJobDrawerOpen()) return; // don't stack the new job modal on top of the job drawer
        openNewJobModal(); // does nothing if the modal is already open
    });
}

// ---------- start ----------
async function main() {
    // draws the sidebar now (from the cached profile) and checks the login in the background
    const pageReady = initPage({ active: "jobs" });
    showSkeletons();

    // the jobs load while the login is checked; row level security still decides what comes back
    const loading = loadJobs();

    const page = await pageReady;
    if (!page) return;

    setupEvents();

    // after a new job is saved, clear the filters so it shows at the top of the active list
    initNewJobModal({
        userId: page.user.id,
        onCreated: async (jobId) => {
            view = "active";
            statusFilter = "all";
            currentPage = 1;
            search.value = "";
            if (await loadJobs()) {
                renderAll();
                flashJob(jobId);
            }
        },
    });
    document.getElementById("new-job-btn").addEventListener("click", openNewJobModal);
    setupNewJobShortcut();

    // clicking a job opens the details drawer; after a save or delivery, reload the table
    initJobDrawer({
        userId: page.user.id,
        isAdmin: page.profile.role === "admin",
        onSaved: async (jobId) => {
            if (await loadJobs()) {
                renderAll();
                flashJob(jobId);
            }
        },
    });

    // open a job straight away when the url has ?job=<id> (the top bar search links here)
    const linkedJob = new URLSearchParams(location.search).get("job");
    if (linkedJob) {
        history.replaceState(null, "", location.pathname); // so refreshing doesn't reopen it
        openJobDrawer(linkedJob);
    }

    if (await loading) renderAll();
}

main();