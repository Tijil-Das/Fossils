(async function testBridge() {
  console.log('[Bridge Test] Starting...');
  try {
    const res = await fetch('http://127.0.0.1:57482/accounts', { mode: 'cors' });
    const data = await res.json();
    console.log('[Bridge Test] Success:', data);
  } catch (e) {
    console.warn('[Bridge Test] Failed:', e.message);
  }
})();

let localAppAccounts = null;

async function detectOrbitApp() {
  if (localAppAccounts !== null) return localAppAccounts;
  try {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 1500);
    const res = await fetch('http://127.0.0.1:57482/accounts', { 
      signal: controller.signal,
      mode: 'cors'
    });
    if (!res.ok) return false;
    const data = await res.json();
    if (data && data.accounts && data.accounts.length > 0) {
      localAppAccounts = data.accounts.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
      return localAppAccounts;
    }
    return false;
  } catch (e) {
    console.warn('[Orbit Bridge] detectOrbitApp failed:', e.message);
    localAppAccounts = false;
    return false;
  }
}

async function renderNavbarProfile() {
  const containers = document.querySelectorAll('.nav-profile-container');
  const bridgeAccounts = await detectOrbitApp();
  console.log('[Bridge] renderNavbarProfile called, bridgeAccounts:', bridgeAccounts, 'found containers:', containers.length);
  
  if (containers.length === 0) return;

  containers.forEach(container => {
    // Note: currentUser is global state set by supabase initialization
    if (!window.currentUser) {
      if (bridgeAccounts && bridgeAccounts.length > 0) {
        const topAcc = bridgeAccounts[0];
        const initial = (topAcc.name || topAcc.email || 'U')[0].toUpperCase();
        const avatarHtml = topAcc.avatar
          ? `<img src="${topAcc.avatar}" alt="Profile" class="nav-profile-img" style="width: 28px; height: 28px; border-radius: 50%;">`
          : `<div class="nav-profile-placeholder" style="width: 28px; height: 28px; border-radius: 50%; background: #3b82f6; display: flex; align-items: center; justify-content: center; font-size: 14px; font-weight: bold;">${initial}</div>`;
        
        container.innerHTML = `
          <button class="nav-login-btn app-aware-signin" onclick="signIn('${topAcc.email}')" style="display: flex; align-items: center; gap: 8px; padding: 4px 14px; padding-left: 6px; border-radius: 999px; background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.3); transition: all 0.2s; cursor: pointer;">
            ${avatarHtml}
            <span style="font-weight: 600; font-size: 0.9rem; color: #60a5fa;">Continue as ${topAcc.name.split(' ')[0]}</span>
          </button>
        `;
      } else {
        container.innerHTML = `<button class="nav-login-btn" id="navSignInBtn">Sign In</button>`;
      }
    } else {
      const initial = (window.currentUser.user_metadata.full_name || window.currentUser.email || 'U')[0].toUpperCase();
      const avatarHtml = window.currentUser.user_metadata.avatar_url
        ? `<img src="${window.currentUser.user_metadata.avatar_url}" alt="Profile" class="nav-profile-img" decoding="async" loading="lazy">`
        : `<div class="nav-profile-placeholder">${initial}</div>`;
      container.innerHTML = `
        <div class="nav-profile-dropdown-wrapper">
          <button class="nav-profile-trigger navProfileTrigger">${avatarHtml}</button>
          <div class="nav-profile-dropdown navProfileDropdown">
            <div class="dropdown-header">
              <span class="dropdown-name">${window.currentUser.user_metadata.full_name || 'User'}</span>
              <span class="dropdown-email">${window.currentUser.email || ''}</span>
            </div>
            <a href="profile.html" class="dropdown-item">Profile</a>
            <button class="dropdown-item text-danger navSignOutBtn">Sign Out</button>
          </div>
        </div>`;
    }
  });
}

// Ensure click events for these buttons are handled globally
document.addEventListener('click', (e) => {
  const trigger = e.target.closest('.navProfileTrigger');
  const dropdown = document.querySelector('.navProfileDropdown');
  if (trigger) {
    if (dropdown) dropdown.classList.toggle('show');
  } else if (dropdown && !e.target.closest('.nav-profile-dropdown-wrapper')) {
    dropdown.classList.remove('show');
  }
  if (e.target.closest('.navSignOutBtn') && window.signOut) window.signOut();
  if (e.target.closest('#navSignInBtn') && window.signIn) window.signIn();
});

// Polyfill signIn and signOut if they arent defined tightly. (Orbit typically defines them in supabase.js or globally).
window.signIn = async function(hintEmail = null) {
  const options = { redirectTo: window.location.href };
  if (hintEmail) {
    options.queryParams = { prompt: 'none', login_hint: hintEmail };
  }
  await window.sb.auth.signInWithOAuth({ provider: 'google', options });
};

window.signOut = async function() {
  await window.sb.auth.signOut();
  window.location.href = window.location.pathname + window.location.search;
};

// ── Global Auth Sync & Initial Render ──────────────────────────────────────────
(async function initBridgeAuth() {
  // 1. Wait for Supabase to be ready and session promise to exist
  if (!window.sb || !window.sbSessionPromise) {
    // If supabase.js hasn't run yet, wait a tiny bit
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  
  // 2. Sync initial session state
  try {
    const { data: { session } } = await window.sbSessionPromise;
    window.currentUser = session?.user || null;
  } catch (e) {
    console.warn('[Bridge] Error fetching initial session:', e);
  }

  // 3. Listen for future auth changes globally
  window.sb.auth.onAuthStateChange((event, session) => {
    console.log('[Bridge] Global Auth State Change:', event);
    window.currentUser = session?.user || null;
    renderNavbarProfile();
  });

  // 4. Initial render (Bridge detection happens inside here)
  renderNavbarProfile();
})();
