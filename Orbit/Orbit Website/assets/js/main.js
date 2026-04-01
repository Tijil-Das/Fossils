if ('scrollRestoration' in history) {
    history.scrollRestoration = 'manual';
}

// Detect OAuth redirect immediately — before any popstate listeners are attached.
// Supabase calls history.replaceState after token exchange, which can fire popstate
// in some browsers. We must NOT let the SPA router re-navigate in that case.
(function() {
    var h = window.location.hash || '';
    var s = window.location.search || '';
    window._isOAuthRedirect = h.indexOf('access_token') !== -1
        || h.indexOf('error_description') !== -1
        || s.indexOf('code=') !== -1;
    if (window._isOAuthRedirect) {
        // Clear the flag after 5 seconds — by then, Supabase has finished URL cleanup
        // and any real back/forward navigation should work normally again.
        setTimeout(function() { window._isOAuthRedirect = false; }, 5000);
    }
})();


// Global Touch Detection
document.body.classList.toggle('is-touch-device', navigator.maxTouchPoints > 0);

// Smooth scroll reveal on scroll
const scrollObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
        if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            scrollObserver.unobserve(entry.target);
        }
    });
}, {
    threshold: 0.1,
    rootMargin: '0px 0px -100px 0px'
});

/**
 * Re-scans the DOM for any .fade-up elements that aren't yet visible
 * and attaches the IntersectionObserver to them. Useful for SPA navigation.
 */
function refreshScrollObserver() {
    document.querySelectorAll('.fade-up:not(.visible)').forEach(el => {
        scrollObserver.observe(el);
    });
}

(function() {
    // Scroll to top immediately on DOM load to prevent jumping
    window.scrollTo(0, 0);
    
    // Initialize scroll animations
    refreshScrollObserver();

    // Smooth scroll for anchor links
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function (e) {
            e.preventDefault();
            const target = document.querySelector(this.getAttribute('href'));
            if (target) {
                const navHeight = document.querySelector('.navbar').offsetHeight;
                const targetPosition = target.getBoundingClientRect().top + window.pageYOffset - navHeight;
                window.scrollTo({
                    top: targetPosition,
                    behavior: 'smooth'
                });
            }
        });
    });

    // Add active state to nav links based on scroll position
    const sections = document.querySelectorAll('section[id]');
    const navLinks = document.querySelectorAll('.nav-links a[href^="#"]');

    window.addEventListener('scroll', () => {
        let current = '';
        sections.forEach(section => {
            const sectionTop = section.offsetTop;
            if (window.pageYOffset >= sectionTop - 200) {
                current = section.getAttribute('id');
            }
        });

        navLinks.forEach(link => {
            link.classList.remove('active');
            if (link.getAttribute('href').slice(1) === current) {
                link.classList.add('active');
            }
        });
    });

    // Sidebar Toggle Logic
    const sidebar = document.getElementById('sidebar');

    if (sidebar) {
        highlightSidebarLink();

        document.addEventListener('click', (e) => {
            const btn = e.target.closest('.sidebar-toggle-btn');
            if (btn) {
                const isOpen = document.body.classList.toggle('sidebar-open');
                localStorage.setItem('orbitSidebarOpen', isOpen);
            }
        });

        // Tutorial menu toggle
        const tutorialToggle = document.getElementById('tutorial-menu-toggle');
        const tutorialSubmenu = document.getElementById('tutorial-submenu');

        if (tutorialToggle && tutorialSubmenu) {
            tutorialToggle.addEventListener('click', (e) => {
                e.preventDefault();
                
                const currentPage = (window.location.pathname.split('/').pop() || 'index.html').split('#')[0].split('?')[0].replace('.html', '');
                const tutorialPages = [
                    'tutorial-overview', 'tutorial-notes', 'tutorial-ai-chat-bot',
                    'tutorial-library', 'tutorial-music', 'tutorial-study',
                    'tutorial-planner', 'tutorial-analytics', 'tutorial-syllabus',
                    'tutorial-settings', 'tutorial'
                ];
                const isTutorialPage = tutorialPages.includes(currentPage);

                if (isTutorialPage) {
                    // If on tutorial page, clicking does nothing to toggle (stays open)
                    document.body.classList.remove('tutorial-collapsed');
                    localStorage.setItem('orbitTutorialCollapsed', 'false');
                } else {
                    // Just navigate to the overview
                    if (typeof navigateTo === 'function') navigateTo('tutorial-overview.html');
                    else window.location.href = 'tutorial-overview.html';
                }
            });
        }
    }
})();

/**
 * Highlights the correct sidebar link based on the current page URL.
 * Works for both direct page loads and SPA navigation.
 */
function highlightSidebarLink(overridePage) {
    const sidebarLinks = document.querySelectorAll('.sidebar-nav ul li a');
    // Derive current page filename robustly from pathname
    let currentPage = overridePage || window.location.pathname.split('/').pop() || 'index.html';
    if (currentPage === '') currentPage = 'index.html';

    // Strip hash and query params
    currentPage = currentPage.split('#')[0].split('?')[0];

    const tutorialPages = [
        'tutorial-overview', 'tutorial-notes', 'tutorial-ai-chat-bot',
        'tutorial-library', 'tutorial-music', 'tutorial-study',
        'tutorial-planner', 'tutorial-analytics', 'tutorial-syllabus',
        'tutorial-settings', 'tutorial'
    ];
    const isTutorialPage = tutorialPages.includes(currentPage.replace('.html', ''));

    sidebarLinks.forEach(link => {
        const linkHref = link.getAttribute('href');

        // Tutorial parent toggle link
        if (link.id === 'tutorial-menu-toggle') {
            link.classList.toggle('active', isTutorialPage);
            // Force open if it's a tutorial page, else force close
            if (isTutorialPage) {
                document.body.classList.remove('tutorial-collapsed');
                localStorage.setItem('orbitTutorialCollapsed', 'false');
            } else {
                document.body.classList.add('tutorial-collapsed');
                localStorage.setItem('orbitTutorialCollapsed', 'true');
            }
            return;
        }

        if (!linkHref) return;

        // Robustly match extensionless URLs and standard URLs
        const normalizedHref = linkHref.split('#')[0].split('?')[0].replace('.html', '');
        const normalizedCurrent = currentPage.replace('.html', '');

        // Match exact page
        const isActive = (normalizedHref === normalizedCurrent) ||
            (normalizedCurrent === 'index' && normalizedHref === 'index');

        link.classList.toggle('active', isActive);
    });
}

// Single Page Application Router Logic
document.addEventListener('click', async (e) => {
    const a = e.target.closest('a');
    if (!a) return;

    const href = a.getAttribute('href');
    // Only hijack simple local relative .html links
    if (href && !href.startsWith('http') && !href.startsWith('mailto') && !href.startsWith('#') && href.endsWith('.html')) {
        // Bypass SPA for profile page to ensure it loads its unique script properly.
        // Handles both profile.html and extension-less /profile URLs.
        if (href.includes('profile.html') || window.location.pathname.replace('.html', '').endsWith('/profile')) {
            return;
        }
        e.preventDefault();
        navigateTo(href);
        // Auto-close sidebar on mobile
        if (window.innerWidth < 630) {
            document.body.classList.remove('sidebar-open');
            localStorage.setItem('orbitSidebarOpen', 'false');
        }
    }
});

window.addEventListener('popstate', () => {
    // Block navigateTo on hard reload.
    const modernType = performance.getEntriesByType('navigation')[0]?.type;
    const legacyType = performance.navigation?.type; // 0=navigate, 1=reload, 2=back_forward
    if (modernType === 'reload' || legacyType === 1) return;

    // Block SPA re-navigation if this popstate was fired by Supabase cleaning up its
    // OAuth params (?code=, #access_token=) from the URL via history.replaceState.
    // window._isOAuthRedirect is set at page load and cleared after 5 seconds.
    if (window._isOAuthRedirect) return;

    navigateTo(window.location.pathname.split('/').pop() || 'index.html', false);
});


async function navigateTo(url, push = true) {
    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error('Network error');
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');

        const newContent = doc.getElementById('app-content');
        const currentContent = document.getElementById('app-content');

        const newNav = doc.querySelector('.navbar');
        const currentNav = document.querySelector('.navbar');

        if (newContent && currentContent) {
            currentContent.innerHTML = newContent.innerHTML;
            
            // Execute any scripts found in the new content (browser blocks innerHTML scripts by default)
            const scripts = currentContent.querySelectorAll('script');
            scripts.forEach(oldScript => {
                const newScript = document.createElement('script');
                Array.from(oldScript.attributes).forEach(attr => newScript.setAttribute(attr.name, attr.value));
                if (oldScript.innerHTML) {
                    newScript.appendChild(document.createTextNode(oldScript.innerHTML));
                }
                if (oldScript.parentNode) {
                    oldScript.parentNode.replaceChild(newScript, oldScript);
                }
            });

            if (newNav && currentNav) {
                currentNav.innerHTML = newNav.innerHTML;
            }
            document.title = doc.title;

            if (push) {
                history.pushState({}, '', url);
            }

            // Derive page name and highlight sidebar
            const pageName = url.split('/').pop() || 'index.html';
            highlightSidebarLink(pageName);
            
            // Update tutorial submenu state
            if (pageName.startsWith('tutorial-') || pageName === 'tutorial.html') {
                document.body.classList.remove('tutorial-collapsed');
                localStorage.setItem('orbitTutorialCollapsed', 'false');
            } else {
                document.body.classList.add('tutorial-collapsed');
                localStorage.setItem('orbitTutorialCollapsed', 'true');
            }
            
            window.scrollTo(0, 0);

            // Re-render the navbar profile on every SPA navigation
            if (typeof window.renderNavbarProfile === 'function') {
                window.renderNavbarProfile();
            }

            // Rebind contact form if navigating to contact page
            if (pageName === 'contact.html' && typeof initContactForm === 'function') {
                initContactForm();
            }

            // Re-init reviews if navigating to the reviews page via SPA.
            // window.initReviewsPage() handles auth + all UI init in one call.
            if (pageName === 'user-opinion.html') {
                if (typeof window.initReviewsPage === 'function') window.initReviewsPage();
            }

            // After SPA navigation, immediately make all .fade-up elements visible.
            // Using IntersectionObserver after a DOM swap is unreliable because
            // the observer can check intersection before the browser has completed
            // layout, causing it to silently miss elements. A direct class assignment
            // is the only guaranteed fix. The scroll animation is still preserved
            // on hard-loads where the timing is deterministic.
            document.querySelectorAll('.fade-up').forEach(el => {
                el.classList.add('visible');
            });

            // Re-attach smooth scroll for anchor links in new content
            currentContent.querySelectorAll('a[href^="#"]').forEach(anchor => {
                anchor.addEventListener('click', function (e) {
                    e.preventDefault();
                    const target = document.querySelector(this.getAttribute('href'));
                    if (target) {
                        const navHeight = document.querySelector('.navbar').offsetHeight;
                        const targetPosition = target.getBoundingClientRect().top + window.pageYOffset - navHeight;
                        window.scrollTo({ top: targetPosition, behavior: 'smooth' });
                    }
                });
            });
        } else {
            window.location.href = url; // fallback to full reload
        }
    } catch {
        window.location.href = url; // fallback to full reload
    }
}
