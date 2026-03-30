// ── Supabase client ───────────────────────────────────────────────────────────
// Using global window.sb initialized in supabase.js

// ── Page-loader ownership ─────────────────────────────────────────────────────
// Signal to supabase.js that THIS page will dismiss the loader itself (after
// reviews data has been fetched and rendered), NOT automatically on sbReady.
const _rjs_t0 = performance.now();
console.log('[Orbit reviews] reviews.js executing at', _rjs_t0.toFixed(1) + 'ms');



// ── State ─────────────────────────────────────────────────────────────────────
let selectedRating = 0;
let isEditing = false;
let allReviews = [];
let activeFilter = 'all';
let activeSort = 'recent';
let helpfulVotes = {}; // { reviewId: 'yes' | 'no' }
const PAGE_SIZE = 15;
let reviewsOffset = 0;      // rows fetched so far
let hasMoreReviews = false; // true when DB has more rows beyond what's fetched
let allRatingsMeta = [];    // lightweight [{id,user_id,rating}] — full table, not paginated
let _authResolved = false;  // true only after getSession() has resolved in initReviewsPage

// ── Helpers ───────────────────────────────────────────────────────────────────
function starsHTML(rating) {
  return '\u2605'.repeat(rating) + '\u2606'.repeat(5 - rating);
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('en-IN', {
    year: 'numeric', month: 'short', day: 'numeric'
  });
}

function formatCount(n) {
  return n.toLocaleString('en-IN');
}

function showFormMsg(msg, type) {
  const el = document.getElementById('formMsg');
  el.textContent = msg;
  el.className = 'form-msg ' + type;
}

function clearFormMsg() {
  const el = document.getElementById('formMsg');
  el.className = 'form-msg';
  el.textContent = '';
}

// ── Star picker ───────────────────────────────────────────────────────────────
function initStarPicker() {
  const stars = document.querySelectorAll('#starPicker span');
  stars.forEach(star => {
    star.addEventListener('mouseenter', () => {
      const val = +star.dataset.val;
      stars.forEach(s => {
        s.classList.toggle('hover', +s.dataset.val <= val);
      });
    });
    star.addEventListener('mouseleave', () => {
      stars.forEach(s => s.classList.remove('hover'));
    });
    star.addEventListener('click', () => {
      selectedRating = +star.dataset.val;
      stars.forEach(s => {
        s.classList.toggle('active', +s.dataset.val <= selectedRating);
      });
    });
  });
}

function setStarPicker(rating) {
  selectedRating = rating;
  const stars = document.querySelectorAll('#starPicker span');
  stars.forEach(s => {
    s.classList.toggle('active', +s.dataset.val <= rating);
  });
}

// ── Auth bar ──────────────────────────────────────────────────────────────────
function renderAuthBar() {
  const bar = document.getElementById('authBar');
  if (!bar) return;
  
  // Clean, centered auth action bar (user info is in navbar)
  const hasReview = currentUser && allRatingsMeta.some(r => r.user_id === currentUser.id);

  if (!hasReview) {
    bar.innerHTML = `
      <div class="auth-actions" style="margin: 0 auto; display: flex; justify-content: center; width: 100%;">
        <button class="btn-write-review" id="writeReviewBtn">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>
          </svg>
          Rate & Write a Review
        </button>
      </div>
    `;
  } else {
    bar.innerHTML = `
      <div class="auth-actions" style="margin: 0 auto; display: flex; justify-content: center; gap: 16px; width: 100%; flex-wrap: wrap;">
        <button class="btn-write-review" id="writeReviewBtn" style="padding: 12px 28px;">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>
          </svg>
          Edit your Rating & Review
        </button>
        <button class="btn-delete-auth" id="deleteMainReviewBtn" style="padding: 12px 28px;">
          <svg style="width: 18px; height: 18px; fill: currentColor;" viewBox="0 0 24 24">
            <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/>
          </svg>
          Delete your Rating & Review
        </button>
      </div>
    `;
  }
}

// ── Auth ──────────────────────────────────────────────────────────────────────
// ── Navbar Profile ────────────────────────────────────────────────────────────
// ── Init ──────────────────────────────────────────────────────────────────────
function isOnReviewsPage() {
  // Cloudflare Pages strips the .html extension on hard reload,
  // so we must check for both 'user-opinion.html' and 'user-opinion'.
  const page = window.location.pathname.split('/').pop().split('?')[0];
  return page === 'user-opinion.html' || page === 'user-opinion';
}

// ── 1. Reviews page initialization ───────────────────────────────────────────
// initReviewsPage is called EXACTLY ONCE per page load.
// Auth is resolved via sbSessionPromise (fast, normal loads) OR via
// window._authDeferred (OAuth redirect case, where sbSessionPromise may return
// null before SIGNED_IN fires).
window.initReviewsPage = async function () {
  reviewsPageAlreadyInit = true;
  _authResolved = false;
  initStarPicker();
  initCharacterCounters();
  console.log('[Orbit reviews] ④ initReviewsPage start at', (performance.now() - _rjs_t0).toFixed(1) + 'ms');

  // Create a deferred that onAuthStateChange can resolve if SIGNED_IN arrives
  // after sbSessionPromise resolves with null (OAuth redirect case).
  window._authDeferred = null;
  const authDeferredPromise = new Promise(resolve => {
    window._authDeferred = resolve;
  });

  // ── Track A: Auth in background — does NOT block first paint ─────────────────
  setNavAuthPending();
  const authPromise = (async () => {
    try {
      // Consume the pre-warmed promise from supabase.js.
      const result = await Promise.race([
        window.sbSessionPromise || sb.auth.getSession(),
        new Promise(resolve => setTimeout(() => resolve({ data: { session: null } }), 3000))
      ]);
      const user = result?.data?.session?.user ?? null;
      if (user) {
        // Got a real user — done.
        currentUser = user;
        return user;
      }
      // Got null — this is the OAuth redirect case where getSession() fired
      // before the token exchange completed. Wait for SIGNED_IN to deliver
      // the real session, but cap at 8 seconds to avoid hanging forever.
      const signedInResult = await Promise.race([
        authDeferredPromise,
        new Promise(resolve => setTimeout(() => resolve(null), 8000))
      ]);
      currentUser = signedInResult;
      return signedInResult;
    } catch { return null; }
  })();

  // ── Track B: Load reviews immediately (public content, no auth required) ─────
  await loadReviews();
  console.log('[Orbit reviews] ⑤ loadReviews complete at', (performance.now() - _rjs_t0).toFixed(1) + 'ms');

  // ── Patch: Apply auth result to the three auth-dependent UI nodes ─────────────
  const user = await authPromise;
  currentUser = user;
  _authResolved = true;
  if (currentUser) await loadUserVotes();
  renderNavbarProfile();
  renderAuthBar();
  patchOwnCard();
  await loadDownloadCount().catch(() => {});
  console.log('[Orbit reviews] ⑥ all done at', (performance.now() - _rjs_t0).toFixed(1) + 'ms');
};

// Auto-trigger on hard load (F5, direct URL, right-click → reload).
let reviewsPageAlreadyInit = false;

window.onSbReady(() => {
  console.log('[Orbit reviews] ④ sbReady resolved at', (performance.now() - _rjs_t0).toFixed(1) + 'ms');
  if (isOnReviewsPage()) {
    window.initReviewsPage();
  }

  // ── 2. Navbar sync — all pages ────────────────────────────────────────────────
  sb.auth.onAuthStateChange(async (event, session) => {
    if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
      currentUser = session?.user || null;

      if (isOnReviewsPage() && reviewsPageAlreadyInit) {
        if (event === 'SIGNED_IN') {
          // Resolve the deferred so initReviewsPage's authPromise unblocks
          // (handles the OAuth redirect case where getSession() returned null).
          if (window._authDeferred) {
            window._authDeferred(currentUser);
            window._authDeferred = null; // fire-once
          }

          // If initReviewsPage has already fully resolved (_authResolved = true),
          // do a surgical patch of just the auth-dependent nodes — no DB re-fetch.
          if (_authResolved) {
            window.sbSessionPromise = null;
            if (currentUser) await loadUserVotes();
            renderNavbarProfile();
            renderAuthBar();
            patchOwnCard();
            applyFilterSort();
          }
          // If _authResolved is false, initReviewsPage is still running and will
          // patch auth nodes itself once authPromise resolves — nothing to do here.
        } else if (event === 'SIGNED_OUT') {
          helpfulVotes = {};
          renderNavbarProfile();
          if (_authResolved) {
            renderAuthBar();
            applyFilterSort();
          }
        } else {
          // INITIAL_SESSION — just update navbara
          renderNavbarProfile();
        }
      } else {
        // Non-reviews pages: just sync the navbar
        renderNavbarProfile();
      }
    }
  });
});


