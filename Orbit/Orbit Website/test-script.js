
    // ── Global state ──────────────────────────────────────────────────────────
    let selectedImages = [];
    const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbzBV1jERYvR2dt4sIb-AXSGr1LDir2iC4rbJezCulCLMt-efRACrPzrnlXp97Jn8PB1/exec";

    // ── Progress bar helpers ──────────────────────────────────────────────────
    let _progressTimer = null;

    function startProgress() {
      const container = document.getElementById('fb-progress-container');
      const bar       = document.getElementById('fb-progress-bar');
      if (!container || !bar) return;
      container.classList.add('visible');
      bar.style.width = '0%';
      let pct = 0;
      _progressTimer = setInterval(() => {
        if (pct < 85) {
          pct += (85 - pct) * 0.07 + 0.5;
          bar.style.width = Math.min(pct, 85) + '%';
        }
      }, 100);
    }

    function finishProgress(success) {
      const container = document.getElementById('fb-progress-container');
      const bar       = document.getElementById('fb-progress-bar');
      if (_progressTimer) { clearInterval(_progressTimer); _progressTimer = null; }
      if (!container || !bar) return;
      bar.style.width = '100%';
      bar.style.background = success
        ? 'linear-gradient(90deg, #16a34a, #22c55e)'
        : 'linear-gradient(90deg, #dc2626, #ef4444)';
      setTimeout(() => {
        container.classList.remove('visible');
        bar.style.width = '0%';
        bar.style.background = '';
      }, 800);
    }

    // ── Success overlay ───────────────────────────────────────────────────────
    function showSuccessOverlay(email) {
      const overlay = document.getElementById('fb-success-overlay');
      const textEl  = document.getElementById('fb-success-text');
      if (!overlay || !textEl) return;
      if (email && email !== 'Not provided') {
        textEl.innerHTML = `Your message has been submitted successfully.<br><br>The developer may reply back to you via email at <strong>${email}</strong>.`;
      } else {
        textEl.innerHTML = `Your message has been submitted successfully. The developer will look into it soon.`;
      }
      overlay.classList.add('visible');
    }

    function hideSuccessOverlay() {
      const overlay = document.getElementById('fb-success-overlay');
      if (overlay) overlay.classList.remove('visible');
    }

    // Dismiss on clicking the blurred backdrop (outside the card)
    document.getElementById('fb-success-overlay').addEventListener('click', function(e) {
      if (e.target === this) hideSuccessOverlay();
    });
    document.getElementById('fb-success-dismiss').addEventListener('click', hideSuccessOverlay);

    // ── Contact login modal ───────────────────────────────────────────────────
    function showContactLoginModal() {
      const overlay = document.getElementById('contact-login-overlay');
      if (overlay) overlay.classList.add('visible');
    }

    function hideContactLoginModal() {
      const overlay = document.getElementById('contact-login-overlay');
      if (overlay) overlay.classList.remove('visible');
    }

    document.getElementById('contact-login-overlay').addEventListener('click', function(e) {
      if (e.target === this) hideContactLoginModal();
    });
    document.getElementById('contact-cancel-login-btn').addEventListener('click', hideContactLoginModal);
    document.getElementById('contact-signin-btn').addEventListener('click', () => {
      if (typeof sb !== 'undefined') {
        sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.href } });
      }
    });

    // ── Main form init (called on load & on SPA nav back to this page) ────────
    function initContactForm() {
      const subjectEl = document.getElementById('fb-subject');
      const descEl    = document.getElementById('fb-description');
      if (!subjectEl || !descEl) return; // DOM not ready yet

      // Reset state
      selectedImages = [];

      // ── Tabs ──────────────────────────────
      console.log('[Orbit contact] initContactForm: found tabs?', document.querySelectorAll('.fb-tab').length);
      document.querySelectorAll('.fb-tab').forEach((tab, index) => {
        console.log('[Orbit contact] binding click to tab', index);
        tab.addEventListener('click', (e) => {
          console.log('[Orbit contact] TAB CLICKED!', e.target);
          document.querySelectorAll('.fb-tab').forEach(t => t.classList.remove('active'));
          tab.classList.add('active');
          const purposeEl = document.getElementById('fb-purpose');
          if (purposeEl) purposeEl.value = tab.dataset.val;
        });
      });

      // ── Handle URL parameter for category ───────────
      const urlParams = new URLSearchParams(window.location.search);
      const categoryParam = urlParams.get('category');
      if (categoryParam) {
        const targetTab = Array.from(document.querySelectorAll('.fb-tab'))
                               .find(t => t.dataset.val.toLowerCase() === categoryParam.toLowerCase());
        if (targetTab) targetTab.click();
      }

      // ── Character counters ─────────────────
      let _charWarnTimer = null;
      function updateCounter(input, counterId, limit) {
        const el = document.getElementById(counterId);
        const status = document.getElementById('fb-status');
        if (!el) return;
        const len = input.value.length;
        el.textContent = `${len}/${limit}`;
        
        if (len >= limit) {
          el.classList.add('warn');
          if (status) {
            status.textContent = '⚠️ Max. Characters Exceeded';
            status.style.color = '#f59e0b';
            if (_charWarnTimer) clearTimeout(_charWarnTimer);
            _charWarnTimer = setTimeout(() => {
              status.textContent = '';
              status.style.color = '';
            }, 2000);
          }
        } else {
          el.classList.toggle('warn', len >= limit * 0.9);
        }
      }

      subjectEl.addEventListener('input', function() { updateCounter(this, 'subject-count', 80); });
      descEl.addEventListener('input',    function() { updateCounter(this, 'desc-count',    600); });

      // ── Image upload ───────────────────────
      const imagesInput = document.getElementById('fb-images');
      if (imagesInput) {
        imagesInput.addEventListener('change', async function() {
          await handleImageFiles(Array.from(this.files));
          this.value = '';
        });
      }

      // ── Drag & drop ────────────────────────
      const dropzone = document.getElementById('fb-dropzone');
      if (dropzone) {
        dropzone.addEventListener('dragover',  e => { e.preventDefault(); dropzone.style.borderColor = '#6d28d9'; });
        dropzone.addEventListener('dragleave', () => { dropzone.style.borderColor = ''; });
        dropzone.addEventListener('drop', async e => {
          e.preventDefault();
          dropzone.style.borderColor = '';
          const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
          await handleImageFiles(files);
        });
      }
    }

    async function handleImageFiles(files) {
      const status = document.getElementById('fb-status');
      for (const file of files) {
        if (selectedImages.length >= 5) {
          if (status) status.textContent = '⚠️ Max 5 images allowed.';
          break;
        }
        if (file.size > 3 * 1024 * 1024) {
          if (status) status.textContent = `⚠️ "${file.name}" exceeds 3MB limit, skipped.`;
          continue;
        }
        const base64 = await toBase64(file);
        selectedImages.push({ file, base64, name: file.name, mimeType: file.type });
      }
      renderPreviews();
    }

    function renderPreviews() {
      const container = document.getElementById('fb-previews');
      if (!container) return;
      container.innerHTML = '';
      selectedImages.forEach((img, i) => {
        const item = document.createElement('div');
        item.className = 'fb-preview-item';
        item.innerHTML = `
          <img src="data:${img.mimeType};base64,${img.base64}"  decoding="async"/>
          <button class="fb-remove" onclick="removeImage(${i})">✕</button>
        `;
        container.appendChild(item);
      });
    }

    function removeImage(index) {
      selectedImages.splice(index, 1);
      renderPreviews();
    }

    async function submitFeedback() {
      const status  = document.getElementById('fb-status');
      const btn     = document.getElementById('fb-submit');
      const subject = document.getElementById('fb-subject')?.value.trim();
      const desc    = document.getElementById('fb-description')?.value.trim();

      // ── Validation ────────────────────────
      if (!subject) {
        if (status) status.textContent = '⚠️ Please enter a subject.';
        document.getElementById('fb-subject')?.focus();
        return;
      }
      if (!desc) {
        if (status) status.textContent = '⚠️ Please enter a description.';
        document.getElementById('fb-description')?.focus();
        return;
      }

      // ── Disable UI & start progress INSTANTLY ────────
      if (btn) btn.disabled = true;
      if (status) status.textContent = '';
      startProgress();

      // ── Auth gate ─────────────────────────
      let user = null;
      try {
        const { data } = await sb.auth.getUser();
        user = data.user;
      } catch (e) {
        console.error("Auth check failed", e);
      }

      if (!user) {
        finishProgress(false); // Hide bar
        if (btn) btn.disabled = false;
        showContactLoginModal();
        return;
      }

      const payload = {
        purpose:      document.getElementById('fb-purpose')?.value,
        subject,
        description:  desc,
        images:       selectedImages.map(({ base64, name, mimeType }) => ({ base64, name, mimeType })),
        visitorEmail,
      };

      try {
        const form = new FormData();
        form.append('data', JSON.stringify(payload));

        const res  = await fetch(SCRIPT_URL, { method: 'POST', body: form });
        const data = await res.json();

        if (data.status === 'success') {
          finishProgress(true);
          // Reset form
          if (document.getElementById('fb-subject'))     document.getElementById('fb-subject').value = '';
          if (document.getElementById('fb-description')) document.getElementById('fb-description').value = '';
          const sc = document.getElementById('subject-count'); if (sc) sc.textContent = '0/80';
          const dc = document.getElementById('desc-count');    if (dc) dc.textContent = '0/600';
          selectedImages = [];
          renderPreviews();
          showSuccessOverlay(visitorEmail);
        } else {
          finishProgress(false);
          if (status) status.textContent = '❌ Error: ' + (data.message || 'unknown error');
        }
      } catch (err) {
        finishProgress(false);
        if (status) status.textContent = '❌ Failed to send. Please try again.';
        console.error(err);
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    function toBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload  = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    }

    // ── Boot on page load ─────────────────────────────────────────────────────────
    // IMPORTANT: this inline script runs synchronously during HTML parsing.
    // supabase.js is defer'd, so window.sbReady does NOT exist yet at this point.
    // We use a polling loop to wait until sbReady is defined, then attach .then().
    let visitorEmail = '';
    (function waitForSbReady() {
        if (window.sbReady) {
            console.log('[Orbit contact] ⑤ sbReady found — awaiting resolution');
            window.sbReady.then(async function() {
                console.log('[Orbit contact] ⑤ sbReady resolved — fetching auth & initing form');
                try {
                    const { data } = await sb.auth.getUser();
                    if (data && data.user) visitorEmail = data.user.email || '';
                    console.log('[Orbit contact] ⑤ auth fetched, visitorEmail=', visitorEmail || '(none)');
                } catch (e) { /* not signed in — visitorEmail stays '' */ }
                initContactForm();
            });
        } else {
            setTimeout(waitForSbReady, 20);
        }
    })();
