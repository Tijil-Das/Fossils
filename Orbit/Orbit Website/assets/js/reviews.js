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
      <div class="auth-actions" style="margin-left: auto;">
        <button class="btn-write-review" id="writeReviewBtn">✏ Rate & Write a Review</button>
      </div>
    `;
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
        ${!hasReview ? `<button class="btn-write-review" id="writeReviewBtn">✏ Rate & Write a Review</button>` : ''}
        <button class="btn-signout" id="signOutBtn">Sign Out</button>
      </div>
    `;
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
      container.innerHTML = `<button class="nav-login-btn" id="navSignInBtn">Sign In</button>`;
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
            <button class="dropdown-item text-danger navSignOutBtn">Sign Out</button>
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
    let displayTitle = '';
    let displayBody = r.review_text;
    const match = r.review_text ? r.review_text.match(/^\*\*(.*?)\*\*(?:\n\n([\s\S]*))?$/) : null;
    if (match) {
      displayTitle = `<div class="review-title" style="font-weight:700; margin-bottom:8px; color:#ffffff; font-size: 1.05rem;">${match[1]}</div>`;
      displayBody = match[2] || '';
    }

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
        <div class="review-text">${displayTitle}${displayBody}</div>
        ${isOwn ? `
          <div class="review-own-actions">
            <button class="btn-edit-review" onclick="startEdit('${r.id}', ${r.rating}, \`${(r.review_text||'').replace(/`/g, '\\`')}\`)">Edit</button>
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

  // Navbar login/logout and form sign in
  if (e.target.closest('#navSignInBtn') || e.target.closest('#modalSignInBtn') || e.target.closest('#signInBtn')) {
    signIn();
    return;
  }
  if (e.target.closest('.navSignOutBtn') || e.target.closest('#signOutBtn')) {
    signOut();
    return;
  }

  // Write Review Button
  if (e.target.closest('#writeReviewBtn')) {
    if (!currentUser) {
      const modal = document.getElementById('loginModalOverlay');
      if (modal) modal.style.display = 'flex';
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
    // Fallback for older DOMs
    const oldWrap = document.getElementById('reviewFormWrap');
    if (oldWrap) oldWrap.classList.add('visible');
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
        .update({ rating: selectedRating, review_text: combinedText })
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
  initCharacterCounters();
}

init();
