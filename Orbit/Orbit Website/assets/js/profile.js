// ── Supabase ──────────────────────────────────────────────────────────────────
// All globals (window.sb, window.currentUser, window.orbitProfile,
// window.renderNavbarProfile, window.onSbReady, window.sbSessionPromise)
// are set synchronously in supabase.js which is deferred before this file.

// ── Page-loader ownership ─────────────────────────────────────────────────────
const _pjs_t0 = performance.now();
console.log('[Orbit profile] profile.js executing at', _pjs_t0.toFixed(1) + 'ms');
window.__pageOwnsLoader = true;

// ── NO module-scoped currentUser — always read window.currentUser ─────────────
// Having a local `let currentUser` shadowed window.currentUser and caused
// updateProfileUI / initProfile to see null even when the user was signed in.

let profileInitialised = false; // true once initProfile() has finished resolving the session

// ── Helpers ───────────────────────────────────────────────────────────────────
function starsHTML(rating) {
  return '\u2605'.repeat(rating) + '\u2606'.repeat(5 - rating);
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('en-IN', {
    year: 'numeric', month: 'short', day: 'numeric'
  });
}

// ── updateProfileUI ───────────────────────────────────────────────────────────
// Called by supabase.js via window.renderAllProfileNodes() whenever the global
// orbitProfile is updated (DB fetch or Realtime push). Reads window.currentUser
// and window.orbitProfile directly — no local shadow.
window.updateProfileUI = function () {
  if (!window.currentUser) return;
  const gAvatar = window.orbitProfile?.avatar_url;
  const gName   = window.orbitProfile?.full_name || 'Orbit User';

  const pAvatarEl = document.getElementById('profileAvatar');
  if (pAvatarEl && gAvatar) {
    pAvatarEl.src = gAvatar;
    pAvatarEl.style.display = 'block';
    const placeholder = document.querySelector('.profile-avatar-placeholder');
    if (placeholder) placeholder.style.display = 'none';
  }
  const pNameEl = document.getElementById('profileName');
  if (pNameEl) pNameEl.textContent = gName;
  const pInputEl = document.getElementById('nameInput');
  if (pInputEl && document.activeElement !== pInputEl) pInputEl.value = gName;
};

// ── Main init ─────────────────────────────────────────────────────────────────
// We wait for the INITIAL_SESSION event from supabase.js instead of racing
// against sbSessionPromise. supabase.js always fires INITIAL_SESSION (even for
// null sessions) once the Supabase client has exchanged any OAuth tokens.
async function initProfile() {
  console.log('[Orbit profile] initProfile() start at', (performance.now() - _pjs_t0).toFixed(1) + 'ms');

  // If window.currentUser was already populated by supabase.js (INITIAL_SESSION
  // fired before this function ran), skip the wait and proceed immediately.
  // Otherwise suspend for up to 5 s for INITIAL_SESSION to arrive.
  if (window.currentUser === undefined || window.currentUser === null) {
    // Try the prewarmed promise first (fast path — covers most page loads)
    try {
      const result = await Promise.race([
        window.sbSessionPromise || window.sb.auth.getSession(),
        new Promise(resolve => setTimeout(() => resolve(null), 5000))
      ]);
      const user = result?.data?.session?.user ?? null;
      if (user) {
        window.currentUser = user;
      } else {
        // getSession returned null — could be OAuth redirect mid-exchange.
        // Wait a little longer for INITIAL_SESSION / SIGNED_IN to resolve it.
        await new Promise(resolve => {
          const unsub = window.sb.auth.onAuthStateChange((evt, sess) => {
            if (evt === 'INITIAL_SESSION' || evt === 'SIGNED_IN') {
              window.currentUser = sess?.user || null;
              // onAuthStateChange returns { data: { subscription } }
              // We can't call unsub() directly; schedule it micro-task.
              Promise.resolve().then(() => { try { unsub.data?.subscription?.unsubscribe?.(); } catch(_){} });
              resolve();
            }
          });
          // Absolute deadline: 6 s
          setTimeout(resolve, 6000);
        });
      }
    } catch (e) {
      console.warn('[Orbit profile] session resolution error:', e);
    }
  }

  profileInitialised = true;
  console.log('[Orbit profile] session resolved | user:', window.currentUser ? window.currentUser.email : '(none)');

  const loadingEl = document.getElementById('profileLoading');
  if (loadingEl) loadingEl.style.display = 'none';

  if (!window.currentUser) {
    const notSignedInEl = document.getElementById('profileNotSignedIn');
    if (notSignedInEl) notSignedInEl.style.display = 'block';
    window.renderNavbarProfile();
    window.dismissPageLoader('profile — no user');
    return;
  }

  window.renderNavbarProfile();
  const contentEl = document.getElementById('profileContent');
  if (contentEl) contentEl.style.display = 'block';

  // ── Initial render ────────────────────────────────────────────────────────
  // Use window.orbitProfile if supabase.js has already populated it (fast path).
  // Otherwise fall back to user_metadata so the picture is visible immediately —
  // window.updateProfileUI() will patch the DOM once the DB fetch finishes.
  const meta   = window.currentUser.user_metadata || {};
  const avatar = window.orbitProfile?.avatar_url || meta.avatar_url || meta.picture || null;
  const name   = window.orbitProfile?.full_name  || meta.full_name  || meta.name   || 'Orbit User';
  const email  = window.currentUser.email || '';

  const avatarEl = document.getElementById('profileAvatar');
  if (avatarEl) {
    if (avatar) {
      avatarEl.src = avatar;
      avatarEl.style.display = 'block';
    } else {
      avatarEl.style.display = 'none';
      const initial = (name || email || 'U')[0].toUpperCase();
      avatarEl.insertAdjacentHTML('afterend',
        `<div class="profile-avatar-placeholder">${initial}</div>`);
    }
  }
  const nameEl  = document.getElementById('profileName');
  if (nameEl)  nameEl.textContent  = name;
  const inputEl = document.getElementById('nameInput');
  if (inputEl) inputEl.value       = name;
  const emailEl = document.getElementById('profileEmail');
  if (emailEl) emailEl.textContent = email;

  // Load data in parallel
  await Promise.all([loadMyReviews(), loadMyVotes()]);
  initProfileEventHandlers();
  console.log('[Orbit profile] data loaded — dismissing loader at', (performance.now() - _pjs_t0).toFixed(1) + 'ms');
  window.dismissPageLoader('profile data ready');
}

// ── My Reviews ────────────────────────────────────────────────────────────────
async function loadMyReviews() {
  const container = document.getElementById('myReviewsList');
  const { data, error } = await window.sb
    .from('reviews')
    .select('*')
    .eq('user_id', window.currentUser.id)
    .order('created_at', { ascending: false });

  // Only show "no reviews" when DB confirmed an empty result (not on error)
  if (error) {
    container.innerHTML = `<p class="profile-empty" style="color:#a1a1aa;">Couldn't load your reviews. Please refresh.</p>`;
    return;
  }
  if (!data || data.length === 0) {
    container.innerHTML = `<p class="profile-empty">You haven't given any Ratings or written any Reviews. <a href="user-opinion.html?write=true" style="color: #3b82f6; text-decoration: none; font-weight: 500;">Leave one!</a></p>`;
    return;
  }

  container.innerHTML = data.map(r => {
    let title = '';
    let body  = r.review_text || '';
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
            ${body  ? `<p class="profile-review-body">${body}</p>` : ''}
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
  const { data: votes, error } = await window.sb
    .from('review_helpful_votes')
    .select('vote_type, review_id')
    .eq('user_id', window.currentUser.id);

  if (error) {
    document.getElementById('votesForList').innerHTML     = `<p class="profile-empty" style="color:#a1a1aa;">Couldn't load votes. Please refresh.</p>`;
    document.getElementById('votesAgainstList').innerHTML = `<p class="profile-empty" style="color:#a1a1aa;">Couldn't load votes. Please refresh.</p>`;
    return;
  }
  if (!votes || votes.length === 0) {
    document.getElementById('votesForList').innerHTML     = `<p class="profile-empty">None</p>`;
    document.getElementById('votesAgainstList').innerHTML = `<p class="profile-empty">None</p>`;
    return;
  }

  const reviewIds = votes.map(v => v.review_id);
  const { data: reviews } = await window.sb
    .from('reviews')
    .select('id, rating, review_text, created_at, updated_at, user_id')
    .in('id', reviewIds);

  if (reviews && reviews.length > 0) {
    const userIds = [...new Set(reviews.map(r => r.user_id))];
    const { data: pData } = await window.sb.from('profiles').select('id, full_name, avatar_url').in('id', userIds);
    if (pData) {
      const pMap = {};
      pData.forEach(p => pMap[p.id] = p);
      reviews.forEach(r => r.profiles = pMap[r.user_id] || null);
    }
  }

  const reviewMap = {};
  (reviews || []).forEach(r => { reviewMap[r.id] = r; });

  renderVoteList('votesForList',     votes.filter(v => v.vote_type === 'yes'), reviewMap, 'yes');
  renderVoteList('votesAgainstList', votes.filter(v => v.vote_type === 'no'),  reviewMap, 'no');
}

function renderVoteList(containerId, votes, reviewMap, voteType) {
  const container   = document.getElementById(containerId);
  if (votes.length === 0) {
    container.innerHTML = `<p class="profile-empty">None</p>`;
    return;
  }

  const switchLabel = voteType === 'yes' ? 'Change vote to Not Helpful' : 'Change vote to Helpful';
  const switchVote  = voteType === 'yes' ? 'no' : 'yes';

  container.innerHTML = votes.map(v => {
    const r = reviewMap[v.review_id];
    if (!r) return '';

    let title = '';
    let body  = r.review_text || '';
    const match = r.review_text ? r.review_text.match(/^\*\*(.*?)\*\*(?:\n\n([\s\S]*))?$/) : null;
    if (match) { title = match[1]; body = match[2] || ''; }

    return `
      <div class="profile-review-card" id="vote-card-${r.id}">
        <div class="profile-review-top">
          <div class="review-card-header">
            ${r.profiles?.avatar_url
              ? `<img src="${r.profiles.avatar_url}" alt="${r.profiles?.full_name || 'User'}" style="width:36px;height:36px;border-radius:50%;">`
              : `<div class="reviewer-avatar-placeholder">${r.profiles?.full_name?.[0] || '?'}</div>`}
            <div class="reviewer-meta">
              <div class="reviewer-name">${r.profiles?.full_name || 'Orbit Member'} <span style="font-weight: 400; color: #71717a; margin: 0 2px;">rated</span> <span style="color: #f59e0b; letter-spacing: 1px; font-size: 0.85rem;">${starsHTML(r.rating)}</span></div>
              <div class="review-date">${r.updated_at ? '<span style="font-size: 0.75rem; color: #71717a; font-style: italic; margin-right: 4px;">Edited</span>' : ''}${formatDate(r.created_at)}</div>
            </div>
          </div>
        </div>
        ${title ? `<div class="review-title" style="margin-top:10px;">${title}</div>` : ''}
        ${body  ? `<p class="profile-review-body">${body}</p>` : ''}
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
    document.getElementById('nameInput').value = window.orbitProfile?.full_name || '';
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
    btn.disabled    = true;

    const { error: profileError } = await window.sb
      .from('profiles')
      .upsert({ id: window.currentUser.id, full_name: newName }, { onConflict: 'id' });

    if (!profileError) {
      document.getElementById('nameEditRow').style.display = 'none';
      document.getElementById('editNameBtn').style.display  = 'inline-flex';
    } else {
      console.warn('[Orbit] profiles upsert error:', profileError.message);
      alert("Couldn't save changes. Please try again.");
    }
    btn.textContent = 'Save';
    btn.disabled    = false;
  });

  // Page-level sign out button (separate from navbar dropdown)
  const profileSignOutBtn = document.getElementById('profileSignOutBtn');
  if (profileSignOutBtn) {
    profileSignOutBtn.addEventListener('click', async () => {
      await window.sb.auth.signOut();
      window.location.href = 'index.html';
    });
  }

  // Delete account
  const deleteConfirmInput = document.getElementById('deleteConfirmInput');
  const confirmDeleteBtn   = document.getElementById('confirmDeleteBtn');

  document.getElementById('deleteAccountBtn').addEventListener('click', () => {
    document.getElementById('deleteConfirmOverlay').style.display = 'flex';
    deleteConfirmInput.value              = '';
    confirmDeleteBtn.disabled             = true;
    confirmDeleteBtn.style.opacity        = '0.5';
    confirmDeleteBtn.style.cursor         = 'not-allowed';
    deleteConfirmInput.style.borderColor  = '#2a2a2a';
    setTimeout(() => deleteConfirmInput.focus(), 100);
  });

  document.getElementById('cancelDeleteBtn').addEventListener('click', () => {
    document.getElementById('deleteConfirmOverlay').style.display = 'none';
  });

  document.getElementById('deleteConfirmOverlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) e.currentTarget.style.display = 'none';
  });

  deleteConfirmInput.addEventListener('input', (e) => {
    const isDELETE = e.target.value.trim() === 'DELETE';
    confirmDeleteBtn.disabled            = !isDELETE;
    confirmDeleteBtn.style.opacity       = isDELETE ? '1'          : '0.5';
    confirmDeleteBtn.style.cursor        = isDELETE ? 'pointer'    : 'not-allowed';
    deleteConfirmInput.style.borderColor = isDELETE ? '#ef4444'    : '#2a2a2a';
  });

  document.getElementById('confirmDeleteBtn').addEventListener('click', async () => {
    const btn = document.getElementById('confirmDeleteBtn');
    btn.textContent = 'Deleting…';
    btn.disabled    = true;
    try {
      await window.sb.rpc('delete_user_account');
      await window.sb.auth.signOut();
      window.location.href = 'index.html';
    } catch (err) {
      btn.textContent = 'Error – try again';
      btn.disabled    = false;
    }
  });

  // Vote switch / remove delegation
  document.addEventListener('click', async (e) => {
    const switchBtn = e.target.closest('.profile-vote-switch');
    const removeBtn = e.target.closest('.profile-vote-remove');

    if (switchBtn || removeBtn) {
      const btn        = switchBtn || removeBtn;
      const reviewId   = btn.dataset.id;
      const voteType   = btn.dataset.vote;
      btn.textContent  = '…';
      btn.disabled     = true;

      await window.sb.rpc('cast_helpful_vote', {
        p_review_id: reviewId,
        p_user_id:   window.currentUser.id,
        p_vote_type: voteType
      });
      await loadMyVotes();
      return;
    }

    // Edit review → redirect to reviews page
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
      delBtn.disabled    = true;
      try {
        await window.sb.from('reviews').delete()
          .eq('id', delBtn.dataset.id)
          .eq('user_id', window.currentUser.id);
        await loadMyReviews();
      } catch (err) {
        console.error('Failed to delete review:', err);
        delBtn.textContent = 'Error';
        delBtn.disabled    = false;
      }
    }
  });
}

// ── Boot ──────────────────────────────────────────────────────────────────────
window.onSbReady(() => {
  console.log('[Orbit profile] onSbReady fired at', (performance.now() - _pjs_t0).toFixed(1) + 'ms');
  initProfile();
});
