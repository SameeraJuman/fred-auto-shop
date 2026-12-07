// keeps the signed in user's name and role in sessionStorage so every page can draw
// the sidebar and greeting straight away, before supabase answers
//
// this is only for display: it never decides what someone can see or do.
// page.js still checks the session and profile with supabase on every page,
// and row level security decides what data comes back

const KEY = "fred:profile";
const ROLES = ["admin", "staff"];

// the cached profile, or null if there isn't one (or it's been tampered with)
export function readCachedProfile() {
    try {
        const saved = JSON.parse(sessionStorage.getItem(KEY));
        if (saved && typeof saved.profile_id === "string" && typeof saved.full_name === "string" && ROLES.includes(saved.role)) {
            return saved;
        }
    } catch {
        // storage blocked or bad json: act as if nothing is cached
    }
    return null;
}

// only what the sidebar and greeting need
export function cacheProfile({ profile_id, full_name, role }) {
    try {
        sessionStorage.setItem(KEY, JSON.stringify({ profile_id, full_name: full_name ?? "", role }));
    } catch {
        // the next page will just show skeletons until supabase answers
    }
}

export function clearCachedProfile() {
    try {
        sessionStorage.removeItem(KEY);
    } catch {
        // nothing to clear
    }
}

// true when the cached copy no longer matches the real profile
export function profileChanged(cached, profile) {
    return !cached || cached.profile_id !== profile.profile_id || cached.full_name !== (profile.full_name ?? "") || cached.role !== profile.role;
}
