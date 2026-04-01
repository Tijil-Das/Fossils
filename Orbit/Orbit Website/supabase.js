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

// ── SYNC Optimistic Auth ──────────────────────────────────────────────────────
// Prevent "Flash of Unauthenticated State" across page navigations by synchronously 
// grabbing the cached session before the async Supabase exchange happens.
try {
  const localSessionStr = localStorage.getItem('sb-wqpkigvdbxuzpjthnkyv-auth-token');
  if (localSessionStr) {
    const sessionObj = JSON.parse(localSessionStr);
    window.currentUser = sessionObj.user || null;
    if (window.currentUser) {
      window.orbitProfile = {
          avatar_url: window.currentUser.user_metadata?.avatar_url || window.currentUser.user_metadata?.picture || null,
          full_name: window.currentUser.user_metadata?.full_name || window.currentUser.user_metadata?.name || null
      };
    }
  }
} catch(e) {}

window.renderAllProfileNodes = function() {
    window.renderNavbarProfile();
    if (typeof window.updateProfileUI === 'function') window.updateProfileUI();
};

// ── Global Navbar Profile Renderer ────────────────────────────────────────────
// Defined here (in supabase.js) so it is available on EVERY page including
// index.html, changelog, tutorials etc. — not just reviews/profile pages.
window.renderNavbarProfile = function() {
    const containers = document.querySelectorAll('.nav-profile-container');
    if (containers.length === 0) return;
    containers.forEach(function(container) {
        if (!window.currentUser) {
            container.innerHTML = '<button class="nav-login-btn" id="navSignInBtn">Sign In</button>';
        } else {
            const name = window.orbitProfile?.full_name
                || window.currentUser.user_metadata?.full_name
                || window.currentUser.user_metadata?.name
                || window.currentUser.email
                || 'User';
            const avatarSrc = window.orbitProfile?.avatar_url
                || window.currentUser.user_metadata?.avatar_url
                || window.currentUser.user_metadata?.picture
                || null;
            const initial = name[0].toUpperCase();
            const avatarHtml = avatarSrc
                ? '<img src="' + avatarSrc + '" alt="Profile" class="nav-profile-img" decoding="async" referrerpolicy="no-referrer">'
                : '<div class="nav-profile-placeholder">' + initial + '</div>';
            container.innerHTML =
                '<div class="nav-profile-dropdown-wrapper">' +
                  '<button class="nav-profile-trigger navProfileTrigger">' + avatarHtml + '</button>' +
                  '<div class="nav-profile-dropdown navProfileDropdown">' +
                    '<div class="dropdown-header">' +
                      '<span class="dropdown-name">' + name + '</span>' +
                      '<span class="dropdown-email">' + (window.currentUser.email || '') + '</span>' +
                    '</div>' +
                    '<a href="profile.html" class="dropdown-item">Orbit Account</a>' +
                    '<button class="dropdown-item text-danger navSignOutBtn">Sign Out</button>' +
                  '</div>' +
                '</div>';
        }
    });
};

// ── Global navbar click delegation (sign-in, sign-out, dropdown) ──────────────
// Must live here so it covers pages that don't load reviews.js or profile.js.
document.addEventListener('click', function(e) {
    const trigger = e.target.closest('.navProfileTrigger');
    const dropdown = document.querySelector('.navProfileDropdown');
    if (trigger) {
        if (dropdown) dropdown.classList.toggle('show');
        return;
    }
    if (dropdown && !e.target.closest('.nav-profile-dropdown-wrapper')) {
        dropdown.classList.remove('show');
    }
    if (e.target.closest('.navSignOutBtn')) {
        window.sb.auth.signOut().then(function() {
            window.currentUser = null;
            window.orbitProfile = { full_name: null, avatar_url: null };
            window.renderNavbarProfile();
            window.location.href = window.location.pathname + window.location.search;
        });
        return;
    }
    if (e.target.closest('#navSignInBtn')) {
        window.sb.auth.signInWithOAuth({
            provider: 'google',
            options: { redirectTo: window.location.href }
        });
        return;
    }
});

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
