const fs = require('fs');
const path = require('path');

const filePath = path.join(process.cwd(), 'assets', 'js', 'profile.js');
let content = fs.readFileSync(filePath, 'utf8');

const oldCode = `// ── Load Profile ──────────────────────────────────────────────────────────────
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
  });`;

const newCode = `// ── Load Profile ──────────────────────────────────────────────────────────────
function loadProfile() {
  // Use onAuthStateChange with INITIAL_SESSION as the primary initializer
  sb.auth.onAuthStateChange(async (event, session) => {
    if (event === 'INITIAL_SESSION') {
      currentUser = session?.user || null;
      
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
      const email = currentUser.email || '';

      const avatarEl = document.getElementById('profileAvatar');
      if (avatar) {
        avatarEl.src = avatar;
      } else {
        avatarEl.style.display = 'none';
        avatarEl.insertAdjacentHTML('afterend', \`
          <div class="profile-avatar-placeholder">\${name[0] || '?'}</div>\`);
      }
      document.getElementById('profileName').textContent = name;
      document.getElementById('profileEmail').textContent = email;

      // Badges
      const badgesEl = document.getElementById('profileBadges');
      if (badgesEl) {
        const badgesHtml = [
          { icon: '🌟', label: 'Early Adopter' },
          { icon: '🚀', label: 'Pro User' },
          { icon: '💡', label: 'Contributor' }
        ].map(b => \`<span class="profile-badge">\${b.icon} \${b.label}</span>\`).join('');
        badgesEl.innerHTML = badgesHtml;
      }

      // Stats
      const statsEl = document.getElementById('profileStats');
      if (statsEl) {
        statsEl.innerHTML = \`
          <div class="stat-card">
            <div class="stat-value">42</div>
            <div class="stat-label">Study Sessions</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">128h</div>
            <div class="stat-label">Total Time</div>
          </div>
        \`;
      }
    } else if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
      window.location.href = window.location.pathname + window.location.search;
    }
  });
}

// Ignore the rest of the old loadProfile body since we moved it inside INITIAL_SESSION`;

// Manual string replacement since the old loadProfile body is quite long
const oldStart = `// ── Load Profile ──────────────────────────────────────────────────────────────
async function loadProfile() {`;
const oldEnd = `  // Stats
      const statsEl = document.getElementById('profileStats');
      if (statsEl) {
        statsEl.innerHTML = \`
          <div class="stat-card">
            <div class="stat-value">42</div>
            <div class="stat-label">Study Sessions</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">128h</div>
            <div class="stat-label">Total Time</div>
          </div>
        \`;
      }
    } else if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
      window.location.href = window.location.pathname + window.location.search;
    }
  });
}`;

const startIndex = content.indexOf(oldStart);
if (startIndex !== -1) {
    // Find the end of the loadProfile function
    const endStr = '      }\n    }\n  });\n}'; // Trying to find the matching brace
    // Instead of parsing, we can just replace everything up to the next section
    const nextSectionIndex = content.indexOf('// ── Edit Profile (Modal) ──────────────────────────────────────────────────────');
    if (nextSectionIndex !== -1) {
        content = content.substring(0, startIndex) + newCode.replace('// Ignore the rest of the old loadProfile body since we moved it inside INITIAL_SESSION', '') + '\n' + content.substring(nextSectionIndex);
        fs.writeFileSync(filePath, content, 'utf8');
        console.log('Successfully updated loadProfile() in profile.js');
    }
}
