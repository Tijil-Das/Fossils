// ── Supabase initializer ───────────────────────────────────────────────────────
// Both the CDN script and this file are `defer`'d. Deferred scripts execute in
// DOM order, so window.supabase is guaranteed to be defined before this runs.
// No polling needed.
//
// Loader dismissal strategy:
//   • Static pages (changelog, terms, privacy, license, tutorial-*, index, etc.)
//     and user-opinion.html: no #page-loader in their HTML — spinner removed entirely.
//   • profile.html: sets window.__pageOwnsLoader = true (at top of profile.js)
//     and calls dismissPageLoader() itself after INITIAL_SESSION fires.

// ── Create client synchronously ───────────────────────────────────────────────
window.sb = window.supabase.createClient(
    'https://wqpkigvdbxuzpjthnkyv.supabase.co',
    'sb_publishable_yKnFz2NhIk-HwKal1huTBg_5mwcYjg0'
);
window.currentUser = null;
window.orbitProfile = { full_name: null, avatar_url: null };
window.renderAllProfileNodes = function() {
    if (typeof window.renderNavbarProfile === 'function') window.renderNavbarProfile();
    // Custom trigger for profile.js rendering logic if available
    if (typeof window.updateProfileUI === 'function') window.updateProfileUI();
};

let globalProfileChannel = null;

window.sb.auth.onAuthStateChange(async (event, session) => {
    // Only INITIAL_SESSION, SIGNED_IN, SIGNED_OUT events matter here
    if (event !== 'INITIAL_SESSION' && event !== 'SIGNED_IN' && event !== 'SIGNED_OUT') return;

    window.currentUser = session?.user || null;
    
    if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') {
        if (!window.currentUser) {
            window.orbitProfile = { full_name: null, avatar_url: null };
            window.renderAllProfileNodes();
            return;
        }

        const metadata = window.currentUser.user_metadata || {};
        const defaultName = metadata.full_name || metadata.name || null;
        const defaultAvatar = metadata.avatar_url || metadata.picture || null;

        const { data } = await window.sb
            .from('profiles')
            .select('full_name, avatar_url')
            .eq('id', window.currentUser.id)
            .single();
            
        if (data) {
            window.orbitProfile = {
                full_name: data.full_name || defaultName,
                avatar_url: data.avatar_url || defaultAvatar
            };
        } else {
            window.orbitProfile = { full_name: defaultName, avatar_url: defaultAvatar };
        }
        window.renderAllProfileNodes();

        if (globalProfileChannel) {
            window.sb.removeChannel(globalProfileChannel);
        }
        globalProfileChannel = window.sb
            .channel('global-profile-realtime')
            .on('postgres_changes', {
                event: '*',
                schema: 'public',
                table: 'profiles',
                filter: `id=eq.${window.currentUser.id}`
            }, (payload) => {
                if (payload.new) {
                    if (payload.new.full_name !== undefined) window.orbitProfile.full_name = payload.new.full_name;
                    if (payload.new.avatar_url !== undefined) window.orbitProfile.avatar_url = payload.new.avatar_url;
                    window.renderAllProfileNodes();
                }
            })
            .subscribe();

    } else if (event === 'SIGNED_OUT') {
        window.orbitProfile = { full_name: null, avatar_url: null };
        if (globalProfileChannel) {
            window.sb.removeChannel(globalProfileChannel);
            globalProfileChannel = null;
        }
        window.renderAllProfileNodes();
    }
});

// ── Eagerly pre-fetch auth session on every page ──────────────────────────────
// Fired immediately so that pages loaded after this one (e.g. navigating to
// user-opinion.html from index.html) can consume an already-resolved promise
// instead of re-fetching. reviews.js and profile.js both await this.
// On OAuth redirects, this may resolve with a null session before the token
// exchange completes — reviews.js handles that via onAuthStateChange SIGNED_IN.
window.sbSessionPromise = window.sb.auth.getSession();

// ── onSbReady: event-based helper ─────────────────────────────────────────────
// Since window.sb is set synchronously above, cb() is always called immediately.
// Consumer code: window.onSbReady(function() { /* use window.sb here */ });
window.onSbReady = function (cb) { cb(); };

// ── Backward compat: keep window.sbReady as an already-resolved promise ────────
// Any legacy .then() calls still work without modification.
window.sbReady = Promise.resolve(window.sb);

// ── Loading overlay dismissal ──────────────────────────────────────────────────
let _loaderDismissed = false;
window.dismissPageLoader = function (reason) {
    if (_loaderDismissed) return;
    _loaderDismissed = true;
    const loader = document.getElementById('page-loader');
    if (loader) loader.classList.add('loaded');
};

// ── Auto-dismiss for pages that don't own the loader ──────────────────────────
// requestAnimationFrame fires AFTER all deferred scripts have executed, so
// window.__pageOwnsLoader will have been set by reviews.js / profile.js
// before this callback runs.
requestAnimationFrame(function () {
    if (!window.__pageOwnsLoader) {
        window.dismissPageLoader('auto — page does not own loader');
    }
});

// ── Hard 3-second fallback ────────────────────────────────────────────────────
// Guarantees the loader is always dismissed even if a page script throws.
setTimeout(function () {
    if (!_loaderDismissed) {
        console.warn('[Orbit] ⚠ 3s fallback: force-dismissing loader');
        window.dismissPageLoader('3s fallback');
    }
}, 3000);
