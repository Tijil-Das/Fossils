// ── Supabase safe initializer ─────────────────────────────────────────────────
// The Supabase CDN script is loaded before this file, but on a cold-cache load
// the CDN fetch takes time. We poll until `window.supabase` is available, then
// create the client. All consumers await `window.sbReady` before calling the client.

// ── Loading overlay dismissal ─────────────────────────────────────────────────
// Hides #page-loader once Supabase is ready (or after 5 s max as a fallback).
function dismissLoader() {
  const loader = document.getElementById('page-loader');
  if (loader) loader.classList.add('loaded');
}

window.sbReady = new Promise((resolve) => {
  function tryInit() {
    if (window.supabase && typeof window.supabase.createClient === 'function') {
      const sb = window.supabase.createClient(
        'https://wqpkigvdbxuzpjthnkyv.supabase.co',
        'sb_publishable_yKnFz2NhIk-HwKal1huTBg_5mwcYjg0'
      );
      window.sb = sb;
      window.currentUser = null;
      resolve(sb);
    } else {
      // CDN not yet evaluated — retry every 20ms (silent, no UI impact)
      setTimeout(tryInit, 20);
    }
  }
  tryInit();
});

// Dismiss loader as soon as sbReady resolves
window.sbReady.then(dismissLoader);

// Hard 5-second fallback: loader is ALWAYS dismissed, even if CDN fails
setTimeout(dismissLoader, 5000);
