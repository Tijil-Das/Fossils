// ── Supabase ──────────────────────────────────────────────────────────────────
// Initialized in supabase.js globally

// ── Page-loader ownership ─────────────────────────────────────────────────────
// Profile page owns the loader; supabase.js must NOT auto-dismiss it.
// We dismiss after INITIAL_SESSION so the auth state is known first.
const _pjs_t0 = performance.now();
console.log('[Orbit profile] profile.js executing at', _pjs_t0.toFixed(1) + 'ms');
window.__pageOwnsLoader = true;

// ── State ─────────────────────────────────────────────────────────────────────

// ── Helpers ───────────────────────────────────────────────────────────────────
function starsHTML(rating) {
  return '\u2605'.repeat(rating) + '\u2606'.repeat(5 - rating);
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('en-IN', {
    year: 'numeric', month: 'short', day: 'numeric'
  });
}

// ── Navbar Profile (shared pattern) ──────────────────────────────────────────
function renderNavbarProfile() {
  const containers = document.querySelectorAll('.nav-profile-container');
  containers.forEach(container => {
    if (!currentUser) {
      container.innerHTML = `<button class="nav-login-btn" id="navSignInBtn">Sign In</button>`;
    } else {
      const initial = (currentUser.user_metadata.full_name || currentUser.email || 'U')[0].toUpperCase();
      const avatarHtml = currentUser.user_metadata.avatar_url
        ? `<img src="${currentUser.user_metadata.avatar_url}" alt="Profile" class="nav-profile-img" decoding="async" loading="lazy">`
        : `<div class="nav-profile-placeholder">${initial}</div>`;
      container.innerHTML = `
        <div class="nav-profile-dropdown-wrapper">
          <button class="nav-profile-trigger navProfileTrigger">${avatarHtml}</button>
          <div class="nav-profile-dropdown navProfileDropdown">
            <div class="dropdown-header">
              <span class="dropdown-name">${currentUser.user_metadata.full_name || 'User'}</span>
              <span class="dropdown-email">${currentUser.email || ''}</span>
            </div>
            <a href="profile.html" class="dropdown-item">Orbit Account</a>
            <button class="dropdown-item text-danger navSignOutBtn">Sign Out</button>
          </div>
        </div>`;
    }
  });
}

document.addEventListener('click', (e) => {
  const trigger = e.target.closest('.navProfileTrigger');
  const dropdown = document.querySelector('.navProfileDropdown');
  if (trigger) {
    if (dropdown) dropdown.classList.toggle('show');
  } else if (dropdown && !e.target.closest('.nav-profile-dropdown-wrapper')) {
    dropdown.classList.remove('show');
  }
  if (e.target.closest('.navSignOutBtn')) signOut();
  // Sign In button on profile page (signed-out state)
  if (e.target.closest('#navSignInBtn')) signIn();
});

async function signIn() {
  await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.href }
  });
}

async function signOut() {
  await sb.auth.signOut();
  window.location.href = window.location.pathname + window.location.search;
}

// ── Load Profile ──────────────────────────────────────────────────────────────
function loadProfile() {
  let initialised = false; // Guard: true after INITIAL_SESSION fires
  console.log('[Orbit profile] ④ loadProfile called at', (performance.now() - _pjs_t0).toFixed(1) + 'ms');

  // Use onAuthStateChange with INITIAL_SESSION as the primary initializer
  sb.auth.onAuthStateChange(async (event, session) => {
    if (event === 'INITIAL_SESSION') {
      initialised = true;
      currentUser = session?.user || null;
      console.log('[Orbit profile] ⑤ INITIAL_SESSION fired at', (performance.now() - _pjs_t0).toFixed(1) + 'ms',
                  '| user:', currentUser ? currentUser.email : '(none)');
      
      const loadingEl = document.getElementById('profileLoading');
      if (loadingEl) loadingEl.style.display = 'none';

      if (!currentUser) {
        const notSignedInEl = document.getElementById('profileNotSignedIn');
        if (notSignedInEl) notSignedInEl.style.display = 'block';
        renderNavbarProfile();
        if (typeof window.dismissPageLoader === 'function') window.dismissPageLoader('profile — no user');
        return;
      }

      renderNavbarProfile();
      const contentEl = document.getElementById('profileContent');
      if (contentEl) contentEl.style.display = 'block';

      // Profile info
      const avatar = currentUser.user_metadata.avatar_url;
      const name = currentUser.user_metadata.full_name || 'Orbit User';
      const email = currentUser.email || '';

  const avatarEl = document.getElementById('profileAvatar');
  if (avatar) {
    avatarEl.src = avatar;
  } else {
    avatarEl.style.display = 'none';
    const initial = (name || email || 'U')[0].toUpperCase();
    avatarEl.insertAdjacentHTML('afterend', `
      <div class="profile-avatar-placeholder">${initial}</div>`);
  }
  document.getElementById('profileName').textContent = name;
  document.getElementById('nameInput').value = name;
  document.getElementById('profileEmail').textContent = email;

  // Realtime Sync Subscription
  sb.channel('profile-changes')
    .on('postgres_changes', {
      event: 'UPDATE',
      schema: 'public',
      table: 'profiles',
      filter: `id=eq.${currentUser.id}`
    }, (payload) => {
        if (payload.new.full_name) {
            document.getElementById('profileName').textContent = payload.new.full_name;
            const dropName = document.querySelector('.dropdown-name');
            if (dropName) dropName.textContent = payload.new.full_name;
            const input = document.getElementById('nameInput');
            if (input) input.value = payload.new.full_name;
        }
        if (payload.new.avatar_url) {
            const currentAvatarEl = document.getElementById('profileAvatar');
            if (currentAvatarEl) {
                currentAvatarEl.src = payload.new.avatar_url;
                currentAvatarEl.style.display = 'block';
            }
            const placeholder = document.querySelector('.profile-avatar-placeholder');
            if (placeholder) placeholder.style.display = 'none';
            
            const dropImg = document.querySelector('.nav-profile-img');
            if (dropImg) dropImg.src = payload.new.avatar_url;
        }
    })
    .subscribe();

  // Load data in parallel
      await Promise.all([loadMyReviews(), loadMyVotes()]);
      initProfileEventHandlers();
      console.log('[Orbit profile] ⑥ profile data loaded — dismissing loader at', (performance.now() - _pjs_t0).toFixed(1) + 'ms');
      if (typeof window.dismissPageLoader === 'function') window.dismissPageLoader('profile data ready');
      
    } else if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
      // Only react to state changes that happen AFTER initialisation
      // (i.e. a real explicit sign-in or sign-out by the user).
      // Supabase fires SIGNED_IN on every background token refresh — we must
      // ignore those or we get an infinite reload loop.
      if (!initialised) return;

      const newId = session?.user?.id || null;
      const currentId = currentUser?.id || null;
      // Only reload if the signed-in user actually changed
      if (newId !== currentId) {
        window.location.href = window.location.pathname + window.location.search;
      }
    }
  });
}

// ── My Reviews ────────────────────────────────────────────────────────────────
async function loadMyReviews() {
  const { data, error } = await sb
    .from('reviews')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false });

  const container = document.getElementById('myReviewsList');

  if (error || !data || data.length === 0) {
    container.innerHTML = `<p class="profile-empty">You haven't rated or written any reviews yet. <a href="user-opinion.html?write=true">Leave one!</a></p>`;
    return;
  }

  container.innerHTML = data.map(r => {
    let title = '';
    let body = r.review_text || '';
    const match = r.review_text ? r.review_text.match(/^\*\*(.*?)\*\*(?:\n\n([\s\S]*))?$/) : null;
    if (match) { title = match[1]; body = match[2] || ''; }

    return `
      <div class="profile-review-card">
        <div class="profile-review-top">
          <div>
            <div style="margin-bottom: 8px;">
              <span style="font-weight: 700; color: #fff; font-size: 0.95rem;">You <span style="font-weight: 400; color: #71717a; margin: 0 2px;">rated</span> <span style="color: #f59e0b; letter-spacing: 1px; font-size: 0.85rem;">${starsHTML(r.rating)}</span></span>
              <div class="review-date" style="margin-top: 2px;">${r.updated_at ? '<span style="font-size: 0.75rem; color: #71717a; font-style: italic; margin-right: 4px;">Edited</span>' : ''}${formatDate(r.created_at)}</div>
            </div>
            ${title ? `<div class="review-title">${title}</div>` : ''}
            ${body ? `<p class="profile-review-body">${body}</p>` : ''}
            ${!title && !body ? `<p class="profile-review-body" style="color:#555;">Rating only</p>` : ''}
          </div>
        </div>
        <div class="review-footer">
          <div class="helpful-row" style="display: flex; align-items: center; gap: 8px;">
            <span style="font-size:0.8rem; color:#555;">
              👍 ${r.helpful_count || 0} found helpful &nbsp;·&nbsp; 👎 ${r.not_helpful_count || 0}
            </span>
          </div>
          <div class="review-own-actions">
            <button class="btn-edit-review profile-edit-review" data-id="${r.id}">Edit</button>
            <button class="btn-delete-review profile-delete-review" data-id="${r.id}">Delete</button>
          </div>
        </div>
      </div>`;
  }).join('');
}

// ── My Votes ──────────────────────────────────────────────────────────────────
async function loadMyVotes() {
  const { data: votes, error } = await sb
    .from('review_helpful_votes')
    .select('vote_type, review_id')
    .eq('user_id', currentUser.id);

  if (error || !votes || votes.length === 0) {
    document.getElementById('votesForList').innerHTML = `<p class="profile-empty">No votes yet.</p>`;
    document.getElementById('votesAgainstList').innerHTML = `<p class="profile-empty">No votes yet.</p>`;
    return;
  }

  const reviewIds = votes.map(v => v.review_id);
  const { data: reviews } = await sb
    .from('reviews')
    .select('id, name, avatar_url, rating, review_text, created_at, updated_at')
    .in('id', reviewIds);

  const reviewMap = {};
  (reviews || []).forEach(r => { reviewMap[r.id] = r; });

  const forVotes = votes.filter(v => v.vote_type === 'yes');
  const againstVotes = votes.filter(v => v.vote_type === 'no');

  renderVoteList('votesForList', forVotes, reviewMap, 'yes');
  renderVoteList('votesAgainstList', againstVotes, reviewMap, 'no');
}

function renderVoteList(containerId, votes, reviewMap, voteType) {
  const container = document.getElementById(containerId);
  if (votes.length === 0) {
    container.innerHTML = `<p class="profile-empty">No votes here.</p>`;
    return;
  }

  const switchLabel = voteType === 'yes' ? 'Change vote to Not Helpful' : 'Change vote to Helpful';
  const switchVote = voteType === 'yes' ? 'no' : 'yes';

  container.innerHTML = votes.map(v => {
    const r = reviewMap[v.review_id];
    if (!r) return '';

    let title = '';
    let body = r.review_text || '';
    const match = r.review_text ? r.review_text.match(/^\*\*(.*?)\*\*(?:\n\n([\s\S]*))?$/) : null;
    if (match) { title = match[1]; body = match[2] || ''; }

    return `
      <div class="profile-review-card" id="vote-card-${r.id}">
        <div class="profile-review-top">
          <div class="review-card-header">
            ${r.avatar_url
              ? `<img src="${r.avatar_url}" alt="${r.name}" style="width:36px;height:36px;border-radius:50%;">`
              : `<div class="reviewer-avatar-placeholder">${r.name?.[0] || '?'}</div>`}
            <div class="reviewer-meta">
              <div class="reviewer-name">${r.name} <span style="font-weight: 400; color: #71717a; margin: 0 2px;">rated</span> <span style="color: #f59e0b; letter-spacing: 1px; font-size: 0.85rem;">${starsHTML(r.rating)}</span></div>
              <div class="review-date">${r.updated_at ? '<span style="font-size: 0.75rem; color: #71717a; font-style: italic; margin-right: 4px;">Edited</span>' : ''}${formatDate(r.created_at)}</div>
            </div>
          </div>
        </div>
        ${title ? `<div class="review-title" style="margin-top:10px;">${title}</div>` : ''}
        ${body ? `<p class="profile-review-body">${body}</p>` : ''}
        <div class="helpful-row" style="margin-top:12px;">
          <button class="helpful-btn profile-vote-switch" data-id="${r.id}" data-vote="${switchVote}">${switchLabel}</button>
          <button class="helpful-btn profile-vote-remove" data-id="${r.id}" data-vote="${voteType}" style="color:#ef4444; border-color:#ef4444;">Remove my vote</button>
        </div>
      </div>`;
  }).join('');
}

// ── Event Handlers ────────────────────────────────────────────────────────────
function initProfileEventHandlers() {
  // Edit name toggle
  document.getElementById('editNameBtn').addEventListener('click', () => {
    document.getElementById('nameEditRow').style.display = 'flex';
    document.getElementById('editNameBtn').style.display = 'none';
    document.getElementById('nameInput').focus();
  });

  document.getElementById('cancelEditNameBtn').addEventListener('click', () => {
    document.getElementById('nameEditRow').style.display = 'none';
    document.getElementById('editNameBtn').style.display = 'inline-flex';
    document.getElementById('nameInput').value = currentUser.user_metadata.full_name || '';
  });

  document.getElementById('saveNameBtn').addEventListener('click', async () => {
    const newName = document.getElementById('nameInput').value.trim();
    if (!newName) return;

    if (!navigator.onLine) {
      alert("Couldn't Save. Make sure you are connected to the Internet");
      return;
    }

    const btn = document.getElementById('saveNameBtn');
    btn.textContent = 'Saving…';
    btn.disabled = true;

    // 1. Update Supabase Auth user_metadata (always works for authenticated user)
    const { error: authError } = await sb.auth.updateUser({ data: { full_name: newName } });
    if (!authError) {
      // Update in-memory user so navbar and other UI reflects immediately
      if (currentUser && currentUser.user_metadata) {
        currentUser.user_metadata.full_name = newName;
      }

      document.getElementById('profileName').textContent = newName;
      renderNavbarProfile();

      // 2. Also sync to profiles table (best-effort).
      //    Use upsert so the row is created if it doesn't exist yet
      //    (a bare UPDATE silently affects 0 rows for new users, meaning
      //    the name is never persisted and Realtime never broadcasts the change).
      const { error: profileError } = await sb.from('profiles')
        .upsert({ id: currentUser.id, full_name: newName }, { onConflict: 'id' });
      if (profileError) {
        console.warn('[Orbit profiles table update warning]:', profileError.message);
      }

      // 3. Also update name in any existing reviews
      await sb.from('reviews').update({ name: newName }).eq('user_id', currentUser.id);

      document.getElementById('nameEditRow').style.display = 'none';
      document.getElementById('editNameBtn').style.display = 'inline-flex';
    } else {
      console.error('[Orbit auth update error]:', authError);
      alert("Couldn't save changes. Please try again.");
    }
    btn.textContent = 'Save';
    btn.disabled = false;
  });

  // Sign out
  document.getElementById('profileSignOutBtn').addEventListener('click', signOut);

  // Delete account
  const deleteConfirmInput = document.getElementById('deleteConfirmInput');
  const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');

  document.getElementById('deleteAccountBtn').addEventListener('click', () => {
    document.getElementById('deleteConfirmOverlay').style.display = 'flex';
    deleteConfirmInput.value = '';
    confirmDeleteBtn.disabled = true;
    confirmDeleteBtn.style.opacity = '0.5';
    confirmDeleteBtn.style.cursor = 'not-allowed';
    deleteConfirmInput.style.borderColor = '#2a2a2a';
    setTimeout(() => deleteConfirmInput.focus(), 100);
  });
  
  document.getElementById('cancelDeleteBtn').addEventListener('click', () => {
    document.getElementById('deleteConfirmOverlay').style.display = 'none';
  });
  
  document.getElementById('deleteConfirmOverlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) e.currentTarget.style.display = 'none';
  });

  deleteConfirmInput.addEventListener('input', (e) => {
    if (e.target.value.trim() === 'DELETE') {
      confirmDeleteBtn.disabled = false;
      confirmDeleteBtn.style.opacity = '1';
      confirmDeleteBtn.style.cursor = 'pointer';
      deleteConfirmInput.style.borderColor = '#ef4444';
    } else {
      confirmDeleteBtn.disabled = true;
      confirmDeleteBtn.style.opacity = '0.5';
      confirmDeleteBtn.style.cursor = 'not-allowed';
      deleteConfirmInput.style.borderColor = '#2a2a2a';
    }
  });
  document.getElementById('confirmDeleteBtn').addEventListener('click', async () => {
    const btn = document.getElementById('confirmDeleteBtn');
    btn.textContent = 'Deleting…';
    btn.disabled = true;

    try {
      // Delete all user data then the auth account
      await sb.rpc('delete_user_account');
      await sb.auth.signOut();
      window.location.href = 'index.html';
    } catch (err) {
      btn.textContent = 'Error – try again';
      btn.disabled = false;
    }
  });

  // Vote switch/remove delegation
  document.addEventListener('click', async (e) => {
    const switchBtn = e.target.closest('.profile-vote-switch');
    const removeBtn = e.target.closest('.profile-vote-remove');

    if (switchBtn || removeBtn) {
      const btn = switchBtn || removeBtn;
      const reviewId = btn.dataset.id;
      const voteType = btn.dataset.vote;

      btn.textContent = '…';
      btn.disabled = true;

      await sb.rpc('cast_helpful_vote', {
        p_review_id: reviewId,
        p_user_id: currentUser.id,
        p_vote_type: voteType
      });

      // Reload votes section
      await loadMyVotes();
    }
    
    // Edit review
    const editBtn = e.target.closest('.profile-edit-review');
    if (editBtn) {
      window.location.href = `user-opinion.html?edit=${editBtn.dataset.id}`;
      return;
    }

    // Delete review
    const delBtn = e.target.closest('.profile-delete-review');
    if (delBtn) {
      if (!confirm('Delete your review? This cannot be undone.')) return;
      delBtn.textContent = '...';
      delBtn.disabled = true;
      try {
        await sb.from('reviews').delete().eq('id', delBtn.dataset.id).eq('user_id', currentUser.id);
        await loadMyReviews();
      } catch (err) {
        console.error('Failed to delete review:', err);
        delBtn.textContent = 'Error';
        delBtn.disabled = false;
      }
      return;
    }
  });
}

// ── Init ──────────────────────────────────────────────────────────────────────────────
window.onSbReady(() => {
  console.log('[Orbit profile] ④ sbReady resolved at', (performance.now() - _pjs_t0).toFixed(1) + 'ms');
  loadProfile();
});
