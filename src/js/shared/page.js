// runs at the top of every logged-in page
// draws the sidebar and top bar straight away (from the cached profile, or placeholders),
// then checks the login and loads the real profile from supabase
//
// usage:
//   import { initPage } from "../shared/page.js";
//   const pageReady = initPage({ active: "jobs" }); // the layout is on screen once this line returns
//   const loading = loadJobs();                     // so data can load while the login is checked
//   const page = await pageReady;                   // { user, profile } or null
//   if (!page) return;
//
//   initPage({ active: "reports", adminOnly: true }) for reports, parts alerts, staff management, etc.
//   initPage({ active: "customers", page: "customerDetails" }) when the page's shortcuts differ from its sidebar key
//
// the cached profile only decides what the layout looks like while supabase answers.
// access always comes from the supabase check below and from row level security,
// so pages must wait for initPage before showing data or wiring up actions

import { supabase } from "../lib/supabase.js";
import { renderSidebar, updateSidebar } from "./sidebar.js";
import { renderTopbar } from "./topbar.js";
import { readCachedProfile, cacheProfile, clearCachedProfile, profileChanged } from "./profile-cache.js";
import { decorateShortcuts, enableShortcuts } from "./shortcuts.js";

// the sign in page is the root index.html
const SIGN_IN_PAGE = "/";

// same landing pages as login.js
const HOME_BY_ROLE = {
    admin: "/pages/admin/",
    staff: "/pages/dashboard.html",
};

// what's in the cache right now, for pages that draw a name (the dashboard greeting) before the check finishes
export const cachedProfile = () => readCachedProfile();

function goToSignIn() {
    clearCachedProfile();
    window.location.replace(SIGN_IN_PAGE);
}

async function signOut() {
    clearCachedProfile();
    await supabase.auth.signOut();
    window.location.replace(SIGN_IN_PAGE);
}

// signing out in another tab (supabase tells every tab) also clears this tab's cache
supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") clearCachedProfile();
});

// someone without access to this page goes back to their own dashboard
// replace() so the back button doesn't bring them here again; the page's data is never drawn,
// and row level security still decides what supabase would send
function leavePage(role) {
    window.location.replace(HOME_BY_ROLE[role] ?? SIGN_IN_PAGE);
}

/**
 * draws the layout now, then checks the login with supabase
 * everything before the first await runs as soon as this is called, so the layout never waits for the network
 * @param {object} options
 * @param {string} options.active - sidebar key for this page
 * @param {boolean} [options.adminOnly] - true for reports, parts alerts, staff management, etc.
 * @param {string} [options.page] - which keyboard shortcuts this page has (see shortcuts.js); defaults to `active`
 * @returns {Promise<{ user: object, profile: object } | null>} null if the page should stop loading
 */
export async function initPage({ active, adminOnly = false, page = active } = {}) {
    const cached = readCachedProfile();

    renderSidebar({
        active,
        role: cached?.role ?? null,
        name: cached?.full_name ?? "",
        onSignOut: signOut,
    });
    renderTopbar();
    // shortcut hints on the page's buttons now; the shortcuts themselves only work after the login check below
    decorateShortcuts(page);

    // show the page content just before the next frame is painted: by then the page script has run
    // its synchronous start (skeletons in place), but this doesn't wait for the login check
    requestAnimationFrame(() => {
        document.querySelectorAll("[data-page-loading]").forEach((el) => el.removeAttribute("data-page-loading"));
    });

    // reads the session saved in this browser (no network unless the token needs refreshing)
    const {
        data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
        goToSignIn();
        return null;
    }

    // getUser checks the session with supabase, not just local storage;
    // the profile loads at the same time instead of waiting for it
    const [userResult, profileResult] = await Promise.all([
        supabase.auth.getUser(),
        supabase
            .from("profiles")
            .select("profile_id, full_name, email, role, is_active, must_set_password")
            .eq("profile_id", session.user.id)
            .single(),
    ]);

    const user = userResult.data?.user;
    if (userResult.error || !user || user.id !== session.user.id) {
        goToSignIn();
        return null;
    }

    const { data: profile, error: profileError } = profileResult;

    // same checks login.js does: no profile, not activated yet, or deactivated
    if (
        profileError ||
        !profile ||
        profile.must_set_password ||
        !profile.is_active
    ) {
        await signOut();
        return null;
    }

    // the name or role changed since it was cached (or nothing was cached): save it and redraw the sidebar
    if (profileChanged(cached, profile)) {
        cacheProfile(profile);
        updateSidebar({ active, role: profile.role, name: profile.full_name });
    }

    // the real role decides this, never the cached one
    if (adminOnly && profile.role !== "admin") {
        leavePage(profile.role);
        return null;
    }

    // with the real role, so staff never get admin-only shortcuts
    enableShortcuts({ page, role: profile.role });

    return { user, profile };
}
