// draws the user guide: topics on the left, one article in the middle, its headings on the right
// the address hash picks the topic, so each one can be linked to (guide.html#jobs)
import { initPage } from "../shared/page.js";
import { TOPICS } from "./content.js";

const $ = (id) => document.getElementById(id);
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");

let topics = [];

function navHtml(current) {
    const groups = [...new Set(topics.map((t) => t.group))];
    return groups.map((group) => `
        <p class="mb-2 font-display font-semibold text-ink">${group}</p>
        <ul class="mb-6 border-l border-line">
            ${topics.filter((t) => t.group === group).map((t) => `
                <li><a href="#${t.id}" ${t === current ? 'aria-current="page"' : ""}
                    class="-ml-px block border-l py-1.5 pl-4 ${t === current ? "border-accent text-accent font-semibold" : "border-transparent text-muted hover:border-line-strong hover:text-ink"}">${t.title}</a></li>`).join("")}
        </ul>`).join("");
}

const body = (content) => Array.isArray(content)
    ? `<ol class="list-decimal space-y-2 pl-5 marker:text-accent">${content.map((step) => `<li>${step}</li>`).join("")}</ol>`
    : `<p>${content}</p>`;

function pagerLink(topic, label, align) {
    if (!topic) return "<span></span>";
    return `<a href="#${topic.id}" class="card card-interactive p-4 ${align}">
        <span class="block text-xs text-muted">${label}</span><span class="font-semibold">${topic.title}</span></a>`;
}

function render() {
    // an unknown hash, or an admin topic opened by staff, falls back to the first topic
    const index = Math.max(0, topics.findIndex((t) => t.id === location.hash.slice(1)));
    const topic = topics[index];

    $("guide-nav").innerHTML = navHtml(topic);
    $("guide-select").value = topic.id;
    $("guide-article").innerHTML = `
        <p class="text-sm font-semibold text-accent">${topic.group}</p>
        <h1 class="mt-1 font-display text-3xl font-bold">${topic.title}</h1>
        <p class="mt-3 text-muted">${topic.intro}</p>
        <img src="${topic.image}" alt="${topic.title} screen" class="mt-6 w-full rounded-[10px] border border-line" />
        ${topic.sections.map(([heading, content]) => `
            <section id="${slug(heading)}" class="scroll-mt-22 mt-8 space-y-3 leading-7">
                <h2 class="font-display text-xl font-semibold">${heading}</h2>${body(content)}
            </section>`).join("")}
        <div class="mt-12 grid grid-cols-2 gap-3 border-t border-line pt-6">
            ${pagerLink(topics[index - 1], "Previous", "text-left")}
            ${pagerLink(topics[index + 1], "Next", "text-right")}
        </div>`;

    // these scroll without changing the hash, which is already used for the topic
    $("guide-toc").innerHTML = `<p class="mb-2 font-display font-semibold">On this page</p>` +
        topic.sections.map(([heading]) => `<button type="button" data-target="${slug(heading)}" class="block py-1 text-left text-muted hover:text-ink cursor-pointer">${heading}</button>`).join("");
}

const page = await initPage({ active: "guide" });
if (page) {
    topics = TOPICS.filter((t) => !t.admin || page.profile.role === "admin");
    $("guide-select").innerHTML = topics.map((t) => `<option value="${t.id}">${t.title}</option>`).join("");
    $("guide-select").addEventListener("change", (e) => { location.hash = e.target.value; });
    $("guide-toc").addEventListener("click", (e) => {
        const target = e.target.closest("[data-target]")?.dataset.target;
        if (target) $(target).scrollIntoView({ behavior: "smooth" });
    });
    window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
    render();
}
