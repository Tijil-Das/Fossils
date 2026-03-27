// ── Supabase safe initializer ─────────────────────────────────────────────────
// The Supabase CDN script is loaded before this file (both deferred, so both
// run after HTML is fully parsed). We poll until `window.supabase` is available,
// then create the client. All consumers await `window.sbReady` before calling
// the client.
//
// Loader dismissal strategy:
//   • Static pages (changelog, terms, privacy, license, tutorial-*, etc.):
//     dismissed automatically once sbReady resolves. No data fetch needed.
//   • reviews page (user-opinion.html): sets window.__pageOwnsLoader = true
//     and calls dismissPageLoader() itself after loadReviews() completes.
//   • profile page: sets window.__pageOwnsLoader = true
//     and calls dismissPageLoader() itself after INITIAL_SESSION fires.
//   • contact.html: loader auto-dismissed on sbReady (no async data before render).

const _t0 = performance.now();
console.log('[Orbit] ① supabase.js executing at', _t0.toFixed(1) + 'ms');

// ── Loading overlay dismissal ─────────────────────────────────────────────────
let _loaderDismissed = false;
window.dismissPageLoader = function (reason) {
    if (_loaderDismissed) return;
    _loaderDismissed = true;
    const loader = document.getElementById('page-loader');
    if (loader) loader.classList.add('loaded');
    console.log('[Orbit] ⑥ loader dismissed at', (performance.now() - _t0).toFixed(1) + 'ms',
                reason ? '(' + reason + ')' : '');
};

// ── sbReady promise ───────────────────────────────────────────────────────────
window.sbReady = new Promise((resolve) => {
    function tryInit() {
        if (window.supabase && typeof window.supabase.createClient === 'function') {
            console.log('[Orbit] ② CDN ready — window.supabase defined at',
                        (performance.now() - _t0).toFixed(1) + 'ms');
            const sb = window.supabase.createClient(
                'https://wqpkigvdbxuzpjthnkyv.supabase.co',
                'sb_publishable_yKnFz2NhIk-HwKal1huTBg_5mwcYjg0'
            );
            window.sb = sb;
            window.currentUser = null;
            console.log('[Orbit] ③ window.sb created at', (performance.now() - _t0).toFixed(1) + 'ms');
            resolve(sb);
        } else {
            setTimeout(tryInit, 20);
        }
    }
    tryInit();
});

// ── Auto-dismiss for pages that don't own the loader ─────────────────────────
// Pages that fetch async data (reviews, profile) must set window.__pageOwnsLoader
// = true BEFORE sbReady resolves (i.e. at the top-level of their script, not
// inside a .then()). This prevents the auto-dismiss below from firing too early.
window.sbReady.then(() => {
    console.log('[Orbit] ④ sbReady resolved at', (performance.now() - _t0).toFixed(1) + 'ms');
    if (!window.__pageOwnsLoader) {
        // Small tick to let any synchronous post-sbReady work finish painting
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                window.dismissPageLoader('auto — static page');
            });
        });
    }
});

// ── Hard 5-second fallback ────────────────────────────────────────────────────
// Loader is ALWAYS dismissed eventually, even if CDN fetch fails or a page
// script throws before calling dismissPageLoader().
setTimeout(function () {
    if (!_loaderDismissed) {
        console.warn('[Orbit] ⚠ 5s fallback: force-dismissing loader');
        window.dismissPageLoader('5s fallback');
    }
}, 5000);
