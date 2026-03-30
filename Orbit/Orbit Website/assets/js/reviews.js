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
      // Sort accounts by lastUsedAt descending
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

// ── Auth ──────────────────────────────────────────────────────────────────────
async function signIn(hintEmail = null) {
  const options = { redirectTo: window.location.href };
  if (hintEmail) {
    options.queryParams = {
      prompt: 'none',
      login_hint: hintEmail
    };
  }
  await sb.auth.signInWithOAuth({
    provider: 'google',
    options
  });
}

async function signOut() {
  await sb.auth.signOut();
  window.location.href = window.location.pathname + window.location.search;
}

// ── Navbar Profile ────────────────────────────────────────────────────────────
async function renderNavbarProfile() {
  const containers = document.querySelectorAll('.nav-profile-container');
  if (containers.length === 0) return;
  
  const bridgeAccounts = await detectOrbitApp();

  containers.forEach(container => {
    if (!currentUser) {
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
      const initial = (currentUser.user_metadata.full_name || currentUser.email || 'U')[0].toUpperCase();
      const avatarHtml = currentUser.user_metadata.avatar_url 
        ? `<img src="${currentUser.user_metadata.avatar_url}" alt="Profile" class="nav-profile-img" decoding="async" loading="lazy">`
        : `<div class="nav-profile-placeholder">${initial}</div>`;

      container.innerHTML = `
        <div class="nav-profile-dropdown-wrapper">
          <button class="nav-profile-trigger navProfileTrigger">
            ${avatarHtml}
          </button>
          <div class="nav-profile-dropdown navProfileDropdown">
            <div class="dropdown-header">
               <span class="dropdown-name">${currentUser.user_metadata.full_name || 'User'}</span>
               <span class="dropdown-email">${currentUser.email || ''}</span>
            </div>
            <a href="profile.html" class="dropdown-item">Profile</a>
            <button class="dropdown-item text-danger navSignOutBtn">Sign Out</button>
          </div>
        </div>
      `;
    }
  });
}

// ── Reviews ───────────────────────────────────────────────────────────────────
async function loadUserVotes() {
  if (!currentUser) { helpfulVotes = {}; return; }
  const { data } = await sb
    .from('review_helpful_votes')
    .select('review_id, vote_type')
    .eq('user_id', currentUser.id);
  helpfulVotes = {};
  if (data) data.forEach(v => { helpfulVotes[v.review_id] = v.vote_type; });
}

async function loadReviews() {
  const grid = document.getElementById('reviewsGrid');
  const skel = document.getElementById('reviewsSkeleton');
  if (!grid || !skel) return;

  // Reset pagination for a fresh load
  reviewsOffset = 0;
  allReviews = [];
  hasMoreReviews = false;

  // Hard 30-second timeout — fetch summary meta + first page in parallel.
  let metaResult, pageResult;
  try {
    const result = await Promise.race([
      Promise.all([
        sb.from('reviews').select('id, user_id, rating, review_text'),         // all ratings — for summary+auth
        sb.from('reviews').select('*').order('created_at', { ascending: false }).range(0, PAGE_SIZE - 1)
      ]),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 30000))
    ]);
    [metaResult, pageResult] = result;
  } catch (err) {
    const sidebar = document.getElementById('reviewsSidebar');
    if (sidebar) sidebar.style.display = 'none';
    skel.style.display = 'none';
    grid.style.display = 'grid';
    grid.innerHTML = `<div class="reviews-empty">
      <div class="empty-icon">⚠️</div>
      <p>Couldn't Load Reviews. Please Reload the page</p>
      <button onclick="window.location.reload()" style="margin-top: 15px; background: transparent; border: 1px solid #3b82f6; color: #3b82f6; border-radius: 999px; padding: 8px 20px; font-weight: 600; cursor: pointer; transition: all 0.2s;">Reload Page</button>
    </div>`;
    return;
  }

  skel.style.display = 'none';
  grid.style.display = 'grid';

  if (metaResult.error || pageResult.error || !metaResult.data || !pageResult.data) {
    grid.innerHTML = `<div class="reviews-empty">
      <div class="empty-icon">⚠️</div>
      <p>Couldn't Load Reviews. Please Reload the page</p>
      <button onclick="window.location.reload()" style="margin-top: 15px; background: transparent; border: 1px solid #3b82f6; color: #3b82f6; border-radius: 999px; padding: 8px 20px; font-weight: 600; cursor: pointer; transition: all 0.2s;">Reload Page</button>
    </div>`;
    return;
  }

  allRatingsMeta = metaResult.data;
  allReviews = pageResult.data;
  reviewsOffset = allReviews.length;
  hasMoreReviews = allReviews.length === PAGE_SIZE;

  // Only show the filter sidebar if there are 2 or more total reviews
  if (allRatingsMeta.length >= 2) {
    const sidebar = document.getElementById('reviewsSidebar');
    if (sidebar) sidebar.style.display = 'block';
  } else if (allRatingsMeta.length === 0) {
    grid.innerHTML = `<div class="reviews-empty"><p>No reviews yet. Be the first!</p></div>`;
  }

  await loadUserVotes();
  // Show skeleton in auth bar if auth hasn't resolved yet; real state patched in initReviewsPage.
  if (_authResolved) renderAuthBar(); else showAuthBarSkeleton();
  renderRatingSummary(allRatingsMeta); // use full meta for accurate average + distribution
  applyFilterSort();
  initFilterSort();

  // Auto-open review modal if ?write=true or ?edit=id (from profile page)
  const urlParams = new URLSearchParams(window.location.search);
  const writeParam = urlParams.get('write');
  const editParam = urlParams.get('edit');

  if (writeParam === 'true' || editParam) {
    if (currentUser) {
      if (editParam) {
        // Find review in fetched page; if not present, fetch it directly by ID
        let review = allReviews.find(r => r.id === editParam);
        if (!review) {
          const { data } = await sb.from('reviews').select('*').eq('id', editParam).single();
          review = data;
        }
        if (review && review.user_id === currentUser.id) {
          const escapedText = (review.review_text || '').replace(/`/g, '\\`').replace(/\\/g, '\\\\');
          startEdit(review.id, review.rating, escapedText);
        }
      } else {
        const modal = document.getElementById('reviewModalOverlay');
        if (modal) modal.style.display = 'flex';
      }
      // Clear the param from URL to avoid re-opening on manual refresh
      window.history.replaceState({}, '', window.location.pathname);
    } else {
      const modal = document.getElementById('loginModalOverlay');
      if (modal) modal.style.display = 'flex';
    }
  }
}

function renderRatingSummary(reviews) {
  const box = document.getElementById('ratingSummaryBox');
  if (!box) return;

  // Only count reviews that have written text — matches exactly what renderReviewCards() displays.
  const textReviews = reviews.filter(r => r.review_text && r.review_text.trim() !== '');
  if (!textReviews.length) { box.style.display = 'none'; return; }

  const avg = textReviews.reduce((sum, r) => sum + r.rating, 0) / textReviews.length;
  const total = textReviews.length;

  document.getElementById('avgScore').innerHTML = `<span class="rating-label">AVERAGE</span> <span>${avg.toFixed(1)}</span>`;
  document.getElementById('avgStars').innerHTML = starsHTML(Math.round(avg));
  document.getElementById('avgCount').textContent = `from ${total} Review${total !== 1 ? 's' : ''}`;

  const dist = document.getElementById('ratingDistribution');
  if (dist) {
    dist.innerHTML = [5,4,3,2,1].map(star => {
      const count = textReviews.filter(r => r.rating === star).length;
      const pct = total ? Math.round((count / total) * 100) : 0;
      return `
        <div class="dist-row">
          <span class="dist-star">${star} \u2605</span>
          <div class="dist-bar-wrap"><div class="dist-bar" style="width:${pct}%;"></div></div>
          <span class="dist-count">${count}</span>
        </div>`;
    }).join('');
  }

  box.style.display = 'flex';
}

let currentFiltered = [];

function applyFilterSort() {
  // Fix: sync pill + radio UI to current state on every call (survives reload cycles)
  document.querySelectorAll('.filter-pill').forEach(p => {
    p.classList.toggle('active', p.dataset.filter === activeFilter);
  });
  document.querySelectorAll('input[name="sort"]').forEach(r => {
    r.checked = r.value === activeSort;
  });

  let filtered = [...allReviews];
  if (activeFilter !== 'all') filtered = filtered.filter(r => r.rating === +activeFilter);

  if (activeSort === 'recent') filtered.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  else if (activeSort === 'helpful') filtered.sort((a, b) => (b.helpful_count || 0) - (a.helpful_count || 0));
  else if (activeSort === 'highest') filtered.sort((a, b) => b.rating - a.rating);
  else if (activeSort === 'lowest') filtered.sort((a, b) => a.rating - b.rating);

  currentFiltered = filtered;
  renderReviewCards();
}

function initFilterSort() {
  // Fix: use cloneNode to strip any previously attached listeners before re-binding.
  // Prevents accumulation across repeated loadReviews() calls (submit, delete, auth change).
  document.querySelectorAll('.filter-pill').forEach(pill => {
    const clone = pill.cloneNode(true);
    pill.parentNode.replaceChild(clone, pill);
    clone.addEventListener('click', () => {
      activeFilter = clone.dataset.filter;
      applyFilterSort(); // applyFilterSort() handles the CSS sync
    });
  });

  document.querySelectorAll('input[name="sort"]').forEach(radio => {
    const clone = radio.cloneNode(true);
    radio.parentNode.replaceChild(clone, radio);
    clone.addEventListener('change', () => {
      activeSort = clone.value;
      applyFilterSort();
    });
  });
}

function renderReviewCards() {
  const grid = document.getElementById('reviewsGrid');
  if (!grid) return;

  // Only show reviews that have written text (star-only ratings are excluded from the card view)
  const displayableReviews = currentFiltered.filter(r => r.review_text && r.review_text.trim() !== '');

  if (!displayableReviews.length) {
    grid.innerHTML = `
      <div class="reviews-empty">
        <div class="empty-icon">💬</div>
        <p>No written reviews found.</p>
      </div>`;
    return;
  }

  let html = displayableReviews.map(r => {
    const isOwn = currentUser && r.user_id === currentUser.id;
    let displayTitle = '';
    let displayBody = r.review_text || '';
    const match = r.review_text ? r.review_text.match(/^\*\*(.*?)\*\*(?:\n\n([\s\S]*))?$/) : null;
    if (match) {
      displayTitle = `<div class="review-title">${match[1]}</div>`;
      displayBody = match[2] || '';
    }

    const helpfulCount = r.helpful_count || 0;
    const notHelpfulCount = r.not_helpful_count || 0;
    const myVote = helpfulVotes[r.id];
    const escapedText = (r.review_text||'').replace(/`/g, '\\`').replace(/\\/g, '\\\\');

    return `
      <div class="review-card" id="card-${r.id}">
        <div class="review-card-top">
          <div class="review-card-header">
            ${r.avatar_url
              ? `<img src="${r.avatar_url}" alt="${r.name}" decoding="async" loading="lazy">`
              : `<div class="reviewer-avatar-placeholder">${(r.name || 'U')[0].toUpperCase()}</div>`
            }
            <div class="reviewer-meta">
              <div class="reviewer-name">${r.name} <span style="font-weight: 400; color: #71717a; margin: 0 2px;">rated</span> <span style="color: #f59e0b; letter-spacing: 1px; font-size: 0.85rem;">${starsHTML(r.rating)}</span></div>
              <div class="review-date">${r.updated_at ? '<span style="font-size: 0.75rem; color: #71717a; font-style: italic; margin-right: 4px;">Edited</span>' + formatDate(r.updated_at) : formatDate(r.created_at)}</div>
            </div>
          </div>
        </div>
        <div class="review-text">${displayTitle}${displayBody ? `<p>${displayBody}</p>` : ''}</div>
        <div class="review-footer">
          <div class="helpful-row">
            <span class="helpful-label">Helpful?</span>
            <button class="helpful-btn ${myVote === 'yes' ? 'voted' : ''}" data-id="${r.id}" data-vote="yes">Yes (${helpfulCount})</button>
            <button class="helpful-btn ${myVote === 'no' ? 'voted' : ''}" data-id="${r.id}" data-vote="no">No (${notHelpfulCount})</button>
          </div>
          ${isOwn ? `
          <div class="review-own-actions">
            <button class="btn-edit-review" onclick="startEdit('${r.id}', ${r.rating}, \`${escapedText}\`)">Edit</button>
            <button class="btn-delete-review" onclick="deleteReview('${r.id}')">Delete</button>
          </div>` : ''}
        </div>
      </div>`;
  }).join('');

  // Fix: Show More triggers a real DB fetch for the next page
  if (hasMoreReviews) {
    html += `
      <div class="load-more-wrapper" style="text-align: center; margin-top: 2rem; margin-bottom: 2rem;">
        <button id="loadMoreReviewsBtn" style="background: transparent; border: 1px solid #3b82f6; color: #3b82f6; border-radius: 999px; padding: 10px 24px; font-weight: 600; cursor: pointer; transition: all 0.2s;">
          Show More
        </button>
      </div>
    `;
  }

  grid.innerHTML = html;
}

// ── Load more (DB-level pagination) ──────────────────────────────────────────
async function loadMoreReviews() {
  if (!hasMoreReviews) return;
  const btn = document.getElementById('loadMoreReviewsBtn');
  if (btn) { btn.textContent = 'Loading...'; btn.disabled = true; }

  const { data, error } = await sb
    .from('reviews')
    .select('*')
    .order('created_at', { ascending: false })
    .range(reviewsOffset, reviewsOffset + PAGE_SIZE - 1);

  if (!error && data && data.length > 0) {
    allReviews = [...allReviews, ...data];
    reviewsOffset += data.length;
    hasMoreReviews = data.length === PAGE_SIZE;
    await loadUserVotes(); // re-sync votes for newly appended reviews
    applyFilterSort();
  } else {
    // Error or empty page — no more data available
    hasMoreReviews = false;
    renderReviewCards();
  }
}

// ── Submit / Edit ─────────────────────────────────────────────────────────────
document.addEventListener('click', async (e) => {
  // Dropdown toggle logic for Navbar Profile
  const trigger = e.target.closest('.navProfileTrigger');
  const dropdown = document.querySelector('.navProfileDropdown');
  
  if (trigger) {
    if (dropdown) dropdown.classList.toggle('show');
  } else if (dropdown && !e.target.closest('.nav-profile-dropdown-wrapper')) {
    dropdown.classList.remove('show');
  }

  // Navbar login/logout and form sign in
  if (e.target.closest('#navSignInBtn') || e.target.closest('#modalSignInBtn') || e.target.closest('#signInBtn')) {
    signIn();
    return;
  }
  if (e.target.closest('.navSignOutBtn') || e.target.closest('#signOutBtn')) {
    signOut();
    return;
  }

  // Load More logic — fetch next page from DB and append
  if (e.target.closest('#loadMoreReviewsBtn')) {
    loadMoreReviews();
    return;
  }

  // Helpful vote
  const helpfulBtn = e.target.closest('.helpful-btn');
  if (helpfulBtn) {
    // Auth check first
    if (!currentUser) {
      document.getElementById('voteSignInOverlay').style.display = 'flex';
      return;
    }

    const reviewId = helpfulBtn.dataset.id;
    const vote = helpfulBtn.dataset.vote;
    
    // Find the review to update optimistically
    const review = allReviews.find(r => r.id === reviewId);
    const prevVote = helpfulVotes[reviewId];

    if (prevVote === vote) {
      // Un-vote logic (undo whatever was there)
      delete helpfulVotes[reviewId];
      if (review) {
        const col = vote === 'yes' ? 'helpful_count' : 'not_helpful_count';
        review[col] = Math.max(0, (review[col] || 0) - 1);
      }
    } else {
      // New vote or change vote
      if (prevVote && review) {
        // Remove previous vote count
        const prevCol = prevVote === 'yes' ? 'helpful_count' : 'not_helpful_count';
        review[prevCol] = Math.max(0, (review[prevCol] || 0) - 1);
      }
      helpfulVotes[reviewId] = vote;
      if (review) {
        const col = vote === 'yes' ? 'helpful_count' : 'not_helpful_count';
        review[col] = (review[col] || 0) + 1;
      }
    }

    // Optimistic UI re-render immediately
    renderReviewCards();

    // Persist to DB
    const { error: voteErr } = await sb.rpc('cast_helpful_vote', {
      p_review_id: reviewId,
      p_user_id: currentUser.id,
      p_vote_type: vote
    });

    if (voteErr) {
      console.error('Vote RPC error:', voteErr);
    }

    // Always re-fetch both vote state and counts from DB to stay accurate
    const [votesResult, reviewResult] = await Promise.all([
      sb.from('review_helpful_votes').select('review_id, vote_type').eq('user_id', currentUser.id),
      sb.from('reviews').select('id, helpful_count, not_helpful_count').eq('id', reviewId).single()
    ]);

    // Sync vote state
    if (votesResult.data) {
      helpfulVotes = {};
      votesResult.data.forEach(v => { helpfulVotes[v.review_id] = v.vote_type; });
    }

    // Sync counts on the in-memory review
    if (reviewResult.data && review) {
      review.helpful_count = reviewResult.data.helpful_count;
      review.not_helpful_count = reviewResult.data.not_helpful_count;
    }

    // Final re-render with confirmed DB state
    renderReviewCards();
    return;
  }

  // Vote Sign-in modal dismiss
  const voteOverlay = document.getElementById('voteSignInOverlay');
  if (voteOverlay && (e.target.closest('#voteCancelBtn') || e.target === voteOverlay)) {
    voteOverlay.style.display = 'none';
    return;
  }
  if (e.target.closest('#voteSignInBtn')) {
    signIn();
    return;
  }

  // Write Review Button
  if (e.target.closest('#writeReviewBtn')) {
    if (!currentUser) {
      const modal = document.getElementById('loginModalOverlay');
      if (modal) modal.style.display = 'flex';
      return;
    }

    // Check if user already has a review
    const existingReview = allReviews.find(r => r.user_id === currentUser.id);
    if (existingReview) {
      const escapedText = (existingReview.review_text || '').replace(/`/g, '\\`').replace(/\\/g, '\\\\');
      startEdit(existingReview.id, existingReview.rating, escapedText);
      return;
    }

    isEditing = false;
    setStarPicker(0);
    if (document.getElementById('reviewTitle')) document.getElementById('reviewTitle').value = '';
    document.getElementById('reviewText').value = '';
    clearFormMsg();

    document.getElementById('formTitle').textContent = 'Rate & Write a Review';
    document.getElementById('submitReviewBtn').textContent = 'Submit Review';

    const reviewModal = document.getElementById('reviewModalOverlay');
    if (reviewModal) {
      reviewModal.style.display = 'flex';
      updateCharCounts();
    }
    return;
  }

  // Delete Main Review Button (from auth bar)
  if (e.target.closest('#deleteMainReviewBtn')) {
    if (!currentUser) return;
    deleteReview();
    return;
  }

  // Modal Cancel or Click Outside
  const modalOverlay = document.getElementById('loginModalOverlay');
  if (modalOverlay && (e.target.closest('#modalCancelBtn') || e.target === modalOverlay)) {
    modalOverlay.style.display = 'none';
    return;
  }
  const reviewModal = document.getElementById('reviewModalOverlay');
  if (reviewModal && (e.target.closest('#cancelReviewBtn') || e.target === reviewModal)) {
    reviewModal.style.display = 'none';
    clearFormMsg();
    return;
  }

  // Submit Review
  if (e.target && e.target.id === 'submitReviewBtn') {
    const titleVal = document.getElementById('reviewTitle') ? document.getElementById('reviewTitle').value.trim() : '';
    const textVal = document.getElementById('reviewText').value.trim();
    
    if (!selectedRating) { showFormMsg('Please select a star rating.', 'error'); return; }
    
    if (titleVal.length > 45) { showFormMsg('Title cannot exceed 45 characters.', 'error'); return; }
    if (textVal.length > 400) { showFormMsg('Description cannot exceed 400 characters.', 'error'); return; }
    
    if (textVal && !titleVal) {
      showFormMsg('Please Give a Title to your Review.', 'error');
      return;
    }
    
    let combinedText = textVal;
    if (titleVal) {
      combinedText = `**${titleVal}**`;
      if (textVal) combinedText += `\n\n${textVal}`;
    }

    const btn = e.target;
    btn.disabled = true;
    btn.textContent = isEditing ? 'Saving...' : 'Submitting...';
    clearFormMsg();

    if (isEditing) {
      const { error } = await sb
        .from('reviews')
        .update({ 
          rating: selectedRating, 
          review_text: combinedText,
          updated_at: new Date().toISOString(),
          created_at: new Date().toISOString()
        })
        .eq('user_id', currentUser.id);

      if (error) {
        showFormMsg('Something went wrong. Please try again.', 'error');
        btn.disabled = false;
        btn.textContent = 'Save Changes';
        return;
      }
    } else {
      const { error } = await sb.from('reviews').insert({
        user_id: currentUser.id,
        name: currentUser.user_metadata.full_name || 'Orbit User',
        avatar_url: currentUser.user_metadata.avatar_url || null,
        rating: selectedRating,
        review_text: combinedText
      });

      if (error) {
        if (error.code === '23505') {
          showFormMsg('You have already submitted a review. Use the Edit button on your review.', 'error');
        } else {
          showFormMsg('Something went wrong. Please try again.', 'error');
        }
        btn.disabled = false;
        btn.textContent = 'Submit Review';
        return;
      }
    }

    const isOnlyRating = !titleVal && !textVal;
    const successMsg = isOnlyRating 
      ? 'Rating Submitted. Thanks for your rating! Your feedback helps us improve.' 
      : 'Review Submitted. Thanks for your review! Your feedback helps us improve.';
    
    showFormMsg(successMsg, 'success');
    
    // Clear inputs after successful submission
    if (document.getElementById('reviewTitle')) document.getElementById('reviewTitle').value = '';
    document.getElementById('reviewText').value = '';
    updateCharCounts();

    setTimeout(async () => {
      const reviewModal = document.getElementById('reviewModalOverlay');
      if (reviewModal) reviewModal.style.display = 'none';
      const oldWrap = document.getElementById('reviewFormWrap');
      if (oldWrap) oldWrap.classList.remove('visible');
      
      btn.disabled = false;
      btn.textContent = 'Submit Review';
      await loadReviews();
      clearFormMsg();
    }, 2500);
  } else if (e.target && e.target.id === 'cancelReviewBtn') {
    const reviewModal = document.getElementById('reviewModalOverlay');
    if (reviewModal) reviewModal.style.display = 'none';
    const oldWrap = document.getElementById('reviewFormWrap');
    if (oldWrap) oldWrap.classList.remove('visible');
    clearFormMsg();
  }
});

function startEdit(id, rating, fullText) {
  isEditing = true;
  setStarPicker(rating);
  
  let titleVal = '';
  let textVal = fullText;
  const match = fullText ? fullText.match(/^\*\*(.*?)\*\*(?:\n\n([\s\S]*))?$/) : null;
  if (match) {
    titleVal = match[1];
    textVal = match[2] || '';
  }
  
  if (document.getElementById('reviewTitle')) document.getElementById('reviewTitle').value = titleVal;
  document.getElementById('reviewText').value = textVal;
  
  document.getElementById('formTitle').textContent = 'Edit Your Review';
  document.getElementById('submitReviewBtn').textContent = 'Save Changes';
  clearFormMsg();
  
  const modal = document.getElementById('reviewModalOverlay');
  if (modal) {
    modal.style.display = 'flex';
    updateCharCounts();
  }
  const oldWrap = document.getElementById('reviewFormWrap');
  if (oldWrap) {
    oldWrap.classList.add('visible');
    oldWrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function updateCharCounts() {
  const title = document.getElementById('reviewTitle');
  const text = document.getElementById('reviewText');
  const titleCount = document.getElementById('titleCharCount');
  const textCount = document.getElementById('textCharCount');
  
  if (title && titleCount) titleCount.textContent = `${title.value.length} / 45`;
  if (text && textCount) textCount.textContent = `${text.value.length} / 400`;
}

let warningTimer = null;

function showTimedWarning(msg) {
  if (warningTimer) clearTimeout(warningTimer);
  showFormMsg(msg, 'error');
  warningTimer = setTimeout(() => {
    clearFormMsg();
    warningTimer = null;
  }, 2500);
}

function initCharacterCounters() {
  const fields = [
    { id: 'reviewTitle', limit: 45 },
    { id: 'reviewText', limit: 400 }
  ];
  
  fields.forEach(f => {
    const el = document.getElementById(f.id);
    if (!el) return;
    
    el.addEventListener('input', updateCharCounts);
    
    el.addEventListener('keydown', (e) => {
      // If reached limit and not a control key, show warning
      const isControlKey = e.key.length > 1 && e.key !== 'Enter'; // Shift, Backspace, etc.
      if (el.value.length >= f.limit && !isControlKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        showTimedWarning('Max. Characters Exceeded');
      }
    });
  });
}

async function deleteReview(id) {
  if (!confirm('Delete your review? This cannot be undone.')) return;
  await sb.from('reviews').delete().eq('user_id', currentUser.id);
  await loadReviews();
}

// ── Download counter ──────────────────────────────────────────────────────────
async function loadDownloadCount() {
  const el = document.getElementById('downloadCountNum');
  if (!el) return;
  const { data } = await sb.from('download_stats').select('count').eq('id', 1).single();
  if (data) el.textContent = formatCount(data.count);
}

async function incrementDownload() {
  await sb.rpc('increment_downloads');
  const el = document.getElementById('downloadCountNum');
  if (el) {
    const current = parseInt(el.textContent.replace(/,/g, '')) || 0;
    el.textContent = formatCount(current + 1);
  }
}

// Wire download button — safely after DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  const dlBtn = document.getElementById('downloadBtn');
  if (dlBtn) {
    dlBtn.addEventListener('click', incrementDownload);
  }
});

// ── Auth-pending helpers ─────────────────────────────────────────────────────

/** Skeleton pill in #authBar while auth resolves — prevents flash to wrong state. */
function showAuthBarSkeleton() {
  const bar = document.getElementById('authBar');
  if (!bar) return;
  bar.innerHTML = `
    <div class="auth-actions" style="display:flex;justify-content:center;width:100%;padding:4px 0;">
      <div class="skeleton-line" style="width:200px;height:44px;border-radius:9999px;opacity:0.5;"></div>
    </div>`;
}

/** Small spinner in .nav-profile-container while auth is in flight. */
function setNavAuthPending() {
  document.querySelectorAll('.nav-profile-container').forEach(c => {
    c.innerHTML = `
      <div style="width:34px;height:34px;display:flex;align-items:center;justify-content:center;opacity:0.45;">
        <svg class="fb-spinner" width="18" height="18" viewBox="0 0 24 24" fill="none"
             stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
        </svg>
      </div>`;
  });
}

/**
 * Surgically injects the Edit + Delete buttons into the current user's own
 * review card already in the DOM, without touching any other card.
 * Silent-exits if: no user, user has no review, or the card isn't in the DOM yet.
 */
function patchOwnCard() {
  if (!currentUser) return;
  const ownReview = allReviews.find(r => r.user_id === currentUser.id);
  if (!ownReview) return;
  const card = document.getElementById(`card-${ownReview.id}`);
  if (!card) return; // card not rendered (e.g. filtered out or not yet in DOM) — silent exit

  // Only inject if the actions slot doesn't already exist (idempotent).
  if (card.querySelector('.review-own-actions')) return;

  const escapedText = (ownReview.review_text || '').replace(/`/g, '\\`').replace(/\\/g, '\\\\');
  const actionsHTML = `
    <div class="review-own-actions">
      <button class="btn-edit-review" onclick="startEdit('${ownReview.id}', ${ownReview.rating}, \`${escapedText}\`)">Edit</button>
      <button class="btn-delete-review" onclick="deleteReview('${ownReview.id}')">Delete</button>
    </div>`;

  const footer = card.querySelector('.review-footer');
  if (footer) footer.insertAdjacentHTML('beforeend', actionsHTML);
}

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


