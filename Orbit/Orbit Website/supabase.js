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

// ── Eagerly pre-fetch auth session on every page ──────────────────────────────
// IMPORTANT: Do NOT call getSession() during an OAuth redirect.
// When the URL contains #access_token or ?code=, the Supabase SDK processes
// those tokens asynchronously. Calling getSession() before that exchange
// completes returns null and poisons the sbSessionPromise cache — causing
// the reviews page to stay in an unauthenticated state after sign-in.
// In the OAuth case, auth state is delivered reliably via INITIAL_SESSION
// from onAuthStateChange. Reviews.js handles both paths.
(function() {
    var hash = window.location.hash || '';
    var search = window.location.search || '';
    var isOAuthRedirect = hash.indexOf('access_token') !== -1
        || hash.indexOf('error_description') !== -1
        || search.indexOf('code=') !== -1;
    if (isOAuthRedirect) {
        // Leave sbSessionPromise as a promise that resolves once INITIAL_SESSION fires.
        // reviews.js will consume it via onAuthStateChange instead.
        window.sbSessionPromise = new Promise(function(resolve) {
            window.sb.auth.onAuthStateChange(function(event, session) {
                if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') {
                    resolve({ data: { session: session } });
                }
            });
        });
    } else {
        window.sbSessionPromise = window.sb.auth.getSession();
    }
})();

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
