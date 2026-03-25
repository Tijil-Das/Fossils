const { createClient } = supabase;
const sb = createClient(
  'https://wqpkigvdbxuzpjthnkyv.supabase.co',
  'sb_publishable_yKnFz2NhIk-HwKal1huTBg_5mwcYjg0'
);
window.sb = sb;
window.currentUser = null;

// ── Shared Navbar Profile Renderer ────────────────────────────────────────────
// Runs on every page that loads this script, so the profile dropdown
// is always populated regardless of which page the user is on.
function renderNavbarProfile() {
  const containers = document.querySelectorAll('.nav-profile-container');
  if (containers.length === 0) return;

  containers.forEach(container => {
    if (!window.currentUser) {
      container.innerHTML = `<button class="nav-login-btn" id="navSignInBtn">Sign In</button>`;
    } else {
      const u = window.currentUser;
      const avatarHtml = u.user_metadata?.avatar_url
        ? `<img src="${u.user_metadata.avatar_url}" alt="Profile" class="nav-profile-img">`
        : `<div class="nav-profile-placeholder">${u.user_metadata?.full_name?.[0] || '?'}</div>`;

      container.innerHTML = `
        <div class="nav-profile-dropdown-wrapper">
          <button class="nav-profile-trigger navProfileTrigger">
            ${avatarHtml}
          </button>
          <div class="nav-profile-dropdown navProfileDropdown">
            <div class="dropdown-header">
              <span class="dropdown-name">${u.user_metadata?.full_name || 'User'}</span>
              <span class="dropdown-email">${u.email || ''}</span>
            </div>
            <a href="profile.html" class="dropdown-item">Profile</a>
            <button class="dropdown-item text-danger navSignOutBtn">Sign Out</button>
          </div>
        </div>
      `;
    }
  });
}
window.renderNavbarProfile = renderNavbarProfile;

// ── Global Dropdown Toggle & Sign Out ─────────────────────────────────────────
document.addEventListener('click', (e) => {
  const trigger = e.target.closest('.navProfileTrigger');
  const dropdown = document.querySelector('.navProfileDropdown');
  if (trigger) {
    if (dropdown) dropdown.classList.toggle('show');
  } else if (dropdown && !e.target.closest('.nav-profile-dropdown-wrapper')) {
    dropdown.classList.remove('show');
  }
  if (e.target.closest('.navSignOutBtn')) {
    sb.auth.signOut().then(() => {
      window.currentUser = null;
      renderNavbarProfile();
      if (typeof renderAuthBar === 'function') renderAuthBar();
    });
  }
});

// ── Global Auth Init ───────────────────────────────────────────────────────────
sb.auth.getSession().then(({ data: { session } }) => {
  window.currentUser = session?.user || null;
  renderNavbarProfile();
});

sb.auth.onAuthStateChange((_event, session) => {
  window.currentUser = session?.user || null;
  renderNavbarProfile();
  if (typeof renderAuthBar === 'function') renderAuthBar();
});
