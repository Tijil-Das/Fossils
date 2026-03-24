// ── Supabase client ───────────────────────────────────────────────────────────
const { createClient } = supabase;
const sb = createClient(
  'https://wqpkigvdbxuzpjthnkyv.supabase.co',
  'sb_publishable_yKnFz2NhIk-HwKal1huTBg_5mwcYjg0'
);

// ── State ─────────────────────────────────────────────────────────────────────
let currentUser = null;
let selectedRating = 0;
let isEditing = false;
let allReviews = [];

// ── Helpers ───────────────────────────────────────────────────────────────────
function starsHTML(rating) {
  return '★'.repeat(rating) + '☆'.repeat(5 - rating);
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
  if (!currentUser) {
    bar.innerHTML = `
      <span style="color:#a1a1aa;font-size:0.875rem;">Sign in to leave a review</span>
      <div class="auth-actions">
        <button class="btn-google" id="signInBtn">
          <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05"/>
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
          </svg>
          Sign in with Google
        </button>
      </div>
    `;
    document.getElementById('signInBtn').addEventListener('click', signIn);
  } else {
    const hasReview = allReviews.some(r => r.user_id === currentUser.id);
    bar.innerHTML = `
      <div class="user-info">
        ${currentUser.user_metadata.avatar_url
          ? `<img src="${currentUser.user_metadata.avatar_url}" alt="avatar">`
          : `<div style="width:36px;height:36px;border-radius:50%;background:#1e1e1e;display:flex;align-items:center;justify-content:center;color:#3b82f6;font-weight:600;">${currentUser.user_metadata.full_name?.[0] || '?'}</div>`
        }
        <span>${currentUser.user_metadata.full_name || 'User'}</span>
      </div>
      <div class="auth-actions">
        ${!hasReview ? `<button class="btn-write-review" id="writeReviewBtn">✏ Write a Review</button>` : ''}
        <button class="btn-signout" id="signOutBtn">Sign out</button>
      </div>
    `;
    if (!hasReview) {
      document.getElementById('writeReviewBtn').addEventListener('click', () => {
        isEditing = false;
        setStarPicker(0);
        document.getElementById('reviewText').value = '';
        document.getElementById('formTitle').textContent = 'Write a Review';
        document.getElementById('submitReviewBtn').textContent = 'Submit Review';
        clearFormMsg();
        document.getElementById('reviewFormWrap').classList.add('visible');
        document.getElementById('reviewFormWrap').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
    document.getElementById('signOutBtn').addEventListener('click', signOut);
  }
}

// ── Auth ──────────────────────────────────────────────────────────────────────
async function signIn() {
  await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.href }
  });
}

async function signOut() {
  await sb.auth.signOut();
  currentUser = null;
  const wrap = document.getElementById('reviewFormWrap');
  if (wrap) wrap.classList.remove('visible');
  renderAuthBar();
  renderNavbarProfile();
}

// ── Navbar Profile ────────────────────────────────────────────────────────────
function renderNavbarProfile() {
  const containers = document.querySelectorAll('.nav-profile-container');
  if (containers.length === 0) return;
  
  containers.forEach(container => {
    if (!currentUser) {
      container.innerHTML = `<button class="nav-login-btn" id="navSignInBtn">Log In</button>`;
    } else {
      const avatarHtml = currentUser.user_metadata.avatar_url 
        ? `<img src="${currentUser.user_metadata.avatar_url}" alt="Profile" class="nav-profile-img">`
        : `<div class="nav-profile-placeholder">${currentUser.user_metadata.full_name?.[0] || '?'}</div>`;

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
            <a href="user-opinion.html" class="dropdown-item">Profile</a>
            <button class="dropdown-item text-danger navSignOutBtn">Log Out</button>
          </div>
        </div>
      `;
    }
  });
}

// ── Reviews ───────────────────────────────────────────────────────────────────
async function loadReviews() {
  const grid = document.getElementById('reviewsGrid');
  const skel = document.getElementById('reviewsSkeleton');
  if (!grid || !skel) return;

  const { data, error } = await sb
    .from('reviews')
    .select('*')
    .order('created_at', { ascending: false });

  skel.style.display = 'none';
  grid.style.display = 'grid';

  if (error || !data) {
    document.getElementById('reviewsGrid').innerHTML = `
      <div class="reviews-empty">
        <div class="empty-icon">⚠️</div>
        <p>Could not load reviews. Please try again later.</p>
      </div>`;
    return;
  }

  allReviews = data;
  renderAuthBar();
  renderAvgRating(data);
  renderReviewCards(data);
}

function renderAvgRating(reviews) {
  const badge = document.getElementById('avgRatingBadge');
  if (!badge) return;
  if (!reviews.length) { badge.style.display = 'none'; return; }
  const avg = reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length;
  document.getElementById('avgScore').textContent = avg.toFixed(1);
  document.getElementById('avgStars').textContent = starsHTML(Math.round(avg));
  document.getElementById('avgCount').textContent = `from ${reviews.length} review${reviews.length !== 1 ? 's' : ''}`;
  badge.style.display = 'inline-flex';
}

function renderReviewCards(reviews) {
  const grid = document.getElementById('reviewsGrid');
  if (!reviews.length) {
    grid.innerHTML = `
      <div class="reviews-empty">
        <div class="empty-icon">💬</div>
        <p>No reviews yet. Be the first to share your experience!</p>
      </div>`;
    return;
  }

  grid.innerHTML = reviews.map(r => {
    const isOwn = currentUser && r.user_id === currentUser.id;
    return `
      <div class="review-card" id="card-${r.id}">
        <div class="review-card-header">
          ${r.avatar_url
            ? `<img src="${r.avatar_url}" alt="${r.name}" loading="lazy">`
            : `<div class="reviewer-avatar-placeholder">${r.name?.[0] || '?'}</div>`
          }
          <div class="reviewer-meta">
            <div class="reviewer-name">${r.name}</div>
            <div class="review-date">${formatDate(r.created_at)}</div>
          </div>
        </div>
        <div class="review-stars">${starsHTML(r.rating)}</div>
        <div class="review-text">${r.review_text}</div>
        ${isOwn ? `
          <div class="review-own-actions">
            <button class="btn-edit-review" onclick="startEdit('${r.id}', ${r.rating}, \`${r.review_text.replace(/`/g, '\\`')}\`)">Edit</button>
            <button class="btn-delete-review" onclick="deleteReview('${r.id}')">Delete</button>
          </div>` : ''}
      </div>`;
  }).join('');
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

  // Navbar login/logout
  if (e.target.closest('#navSignInBtn')) {
    signIn();
    return;
  }
  if (e.target.closest('.navSignOutBtn')) {
    signOut();
    return;
  }

  if (e.target && e.target.id === 'submitReviewBtn') {
    const text = document.getElementById('reviewText').value.trim();
    if (!selectedRating) { showFormMsg('Please select a star rating.', 'error'); return; }
    if (!text) { showFormMsg('Please write something before submitting.', 'error'); return; }

    const btn = e.target;
    btn.disabled = true;
    btn.textContent = isEditing ? 'Saving...' : 'Submitting...';
    clearFormMsg();

    if (isEditing) {
      const { error } = await sb
        .from('reviews')
        .update({ rating: selectedRating, review_text: text })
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
        review_text: text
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

    document.getElementById('reviewFormWrap').classList.remove('visible');
    btn.disabled = false;
    await loadReviews();
  } else if (e.target && e.target.id === 'cancelReviewBtn') {
    document.getElementById('reviewFormWrap').classList.remove('visible');
    clearFormMsg();
  }
});

function startEdit(id, rating, text) {
  isEditing = true;
  setStarPicker(rating);
  document.getElementById('reviewText').value = text;
  document.getElementById('formTitle').textContent = 'Edit Your Review';
  document.getElementById('submitReviewBtn').textContent = 'Save Changes';
  clearFormMsg();
  document.getElementById('reviewFormWrap').classList.add('visible');
  document.getElementById('reviewFormWrap').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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

// Wire download button
const dlBtn = document.getElementById('downloadBtn');
if (dlBtn) {
  dlBtn.addEventListener('click', incrementDownload);
}

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
  initStarPicker();

  // Check session (handles OAuth redirect callback automatically)
  const { data: { session } } = await sb.auth.getSession();
  currentUser = session?.user || null;

  // Listen for auth changes
  sb.auth.onAuthStateChange((_event, session) => {
    currentUser = session?.user || null;
    renderAuthBar();
    renderNavbarProfile();
  });

  await loadReviews();
  await loadDownloadCount();
}

init();
