const fs = require('fs');
const path = require('path');

const filePath = path.join(process.cwd(), 'assets', 'js', 'reviews.js');
let content = fs.readFileSync(filePath, 'utf8');

// Find and replace the init block at the end of the file
const markerStart = '// ── Init ──────────────────────────────────────────────────────────────────────';
const idx = content.lastIndexOf(markerStart);

if (idx === -1) {
    console.log('ERROR: Could not find init block');
    process.exit(1);
}

const newInit = `// ── Init ──────────────────────────────────────────────────────────────────────
// reviews.js is loaded on EVERY page (for navbar profile rendering).
// Only run the full reviews-page init when we're actually on user-opinion.html.
const isReviewsPage = window.location.pathname.split('/').pop().replace(/\\?.*$/, '') === 'user-opinion.html';

if (isReviewsPage) {
  // Full reviews-page init using the correct Supabase v2 INITIAL_SESSION pattern.
  // INITIAL_SESSION is the ONLY guaranteed signal that auth is fully resolved,
  // including OAuth token parsing after a redirect. We must NOT make DB queries
  // before this event, or they can hang indefinitely.
  function init() {
    initStarPicker();
    initCharacterCounters();

    sb.auth.onAuthStateChange(async (event, session) => {
      if (event === 'INITIAL_SESSION') {
        currentUser = session?.user || null;
        renderAuthBar();
        renderNavbarProfile();
        await loadReviews();
        await loadDownloadCount();

      } else if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
        // Genuine post-init auth change — reload cleanly.
        window.location.href = window.location.pathname + window.location.search;
      }
      // TOKEN_REFRESHED, USER_UPDATED etc. are intentionally ignored.
    });
  }

  init();

} else {
  // On all other pages, only update the navbar profile when auth resolves.
  // Do NOT reload – that causes infinite reload loops on non-reviews pages.
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
      currentUser = session?.user || null;
      renderNavbarProfile();
    }
  });
}
`;

content = content.substring(0, idx) + newInit;
fs.writeFileSync(filePath, content, 'utf8');
console.log('Successfully patched init in reviews.js');
