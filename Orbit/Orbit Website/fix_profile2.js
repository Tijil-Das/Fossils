const fs = require('fs');
const path = require('path');

const filePath = path.join(process.cwd(), 'assets', 'js', 'profile.js');
let content = fs.readFileSync(filePath, 'utf8');

const oldCodeStart = `// ── Load Profile ──────────────────────────────────────────────────────────────
async function loadProfile() {
  const { data: { session } } = await sb.auth.getSession();
  currentUser = session?.user || null;

  // Listen for auth changes – only reload if state genuinely changes
  const wasLoggedIn = !!currentUser;
  sb.auth.onAuthStateChange((event, session) => {
    const isNowLoggedIn = !!session?.user;
    if (isNowLoggedIn !== wasLoggedIn) {
      window.location.href = window.location.pathname + window.location.search;
    } else {
      currentUser = session?.user || null;
      renderNavbarProfile();
    }
  });

  document.getElementById('profileLoading').style.display = 'none';

  if (!currentUser) {
    document.getElementById('profileNotSignedIn').style.display = 'block';
    renderNavbarProfile();
    return;
  }

  renderNavbarProfile();
  document.getElementById('profileContent').style.display = 'block';

  // Profile info
  const avatar = currentUser.user_metadata.avatar_url;
  const name = currentUser.user_metadata.full_name || 'Orbit User';
  const email = currentUser.email || '';`;

const newCode = `// ── Load Profile ──────────────────────────────────────────────────────────────
function loadProfile() {
  // Use onAuthStateChange with INITIAL_SESSION as the primary initializer
  sb.auth.onAuthStateChange(async (event, session) => {
    if (event === 'INITIAL_SESSION') {
      currentUser = session?.user || null;
      
      const loadingEl = document.getElementById('profileLoading');
      if (loadingEl) loadingEl.style.display = 'none';

      if (!currentUser) {
        const notSignedInEl = document.getElementById('profileNotSignedIn');
        if (notSignedInEl) notSignedInEl.style.display = 'block';
        renderNavbarProfile();
        return;
      }

      renderNavbarProfile();
      const contentEl = document.getElementById('profileContent');
      if (contentEl) contentEl.style.display = 'block';

      // Profile info
      const avatar = currentUser.user_metadata.avatar_url;
      const name = currentUser.user_metadata.full_name || 'Orbit User';
      const email = currentUser.email || '';`;

// Also need to wrap the bottom of the function in the closing braces for the listener
const oldCodeEnd = `  // Load data in parallel
  await Promise.all([loadMyReviews(), loadMyVotes()]);
  initProfileEventHandlers();
}`;

const newCodeEnd = `  // Load data in parallel
      await Promise.all([loadMyReviews(), loadMyVotes()]);
      initProfileEventHandlers();
      
    } else if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
      // Genuine state change after load triggered explicitly by a user action
      window.location.href = window.location.pathname + window.location.search;
    }
  });
}`;

if (content.includes(oldCodeStart) && content.includes(oldCodeEnd)) {
    content = content.replace(oldCodeStart, newCode);
    content = content.replace(oldCodeEnd, newCodeEnd);
    fs.writeFileSync(filePath, content, 'utf8');
    console.log('Successfully updated loadProfile() in profile.js');
} else {
    console.log('Could not find target code in profile.js');
}
