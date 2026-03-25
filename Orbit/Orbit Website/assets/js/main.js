// Smooth scroll reveal on scroll
document.addEventListener('DOMContentLoaded', () => {
    // Intersection Observer for fade-up animations
    const observerOptions = {
        threshold: 0.1,
        rootMargin: '0px 0px -100px 0px'
    };

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('visible');
            }
        });
    }, observerOptions);

    // Observe all fade-up elements
    document.querySelectorAll('.fade-up').forEach(el => {
        observer.observe(el);
    });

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
    const openSidebarBtns = document.querySelectorAll('.sidebar-toggle-btn');
    const sidebar = document.getElementById('sidebar');

    if (sidebar) {
        highlightSidebarLink();

        openSidebarBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const isOpen = document.body.classList.toggle('sidebar-open');
                localStorage.setItem('orbitSidebarOpen', isOpen);
            });
        });

        // Tutorial menu toggle
        const tutorialToggle = document.getElementById('tutorial-menu-toggle');
        const tutorialSubmenu = document.getElementById('tutorial-submenu');

        if (tutorialToggle && tutorialSubmenu) {
            tutorialToggle.addEventListener('click', (e) => {
                e.preventDefault();
                const wasCollapsed = document.body.classList.toggle('tutorial-collapsed');
                localStorage.setItem('orbitTutorialCollapsed', wasCollapsed);

                if (!wasCollapsed) {
                    if (typeof navigateTo === 'function') navigateTo('tutorial-overview.html');
                    else window.location.href = 'tutorial-overview.html';
                }
            });
        }
    }
});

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
        'tutorial-overview.html', 'tutorial-notes.html', 'tutorial-ai-chat-bot.html',
        'tutorial-library.html', 'tutorial-music.html', 'tutorial-study.html',
        'tutorial-planner.html', 'tutorial-analytics.html', 'tutorial-syllabus.html',
        'tutorial-settings.html', 'tutorial.html'
    ];
    const isTutorialPage = tutorialPages.includes(currentPage);

    sidebarLinks.forEach(link => {
        const linkHref = link.getAttribute('href');

        // Tutorial parent toggle link
        if (link.id === 'tutorial-menu-toggle') {
            link.classList.toggle('active', isTutorialPage);
            return;
        }

        // Match exact page
        const isActive = (linkHref === currentPage) ||
            (currentPage === 'index.html' && linkHref === 'index.html');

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
        // Bypass SPA for profile page to ensure it loads its unique script properly
        if (href.includes('profile.html') || window.location.pathname.includes('profile.html')) {
            return;
        }
        e.preventDefault();
        navigateTo(href);
        // Auto-close sidebar on mobile
        if (window.innerWidth < 1024) {
            document.body.classList.remove('sidebar-open');
            localStorage.setItem('orbitSidebarOpen', 'false');
        }
    }
});

window.addEventListener('popstate', () => {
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

        if (newContent && currentContent) {
            currentContent.innerHTML = newContent.innerHTML;
            document.title = doc.title;

            if (push) {
                history.pushState({}, '', url);
            }

            // Derive page name and highlight sidebar
            const pageName = url.split('/').pop() || 'index.html';
            highlightSidebarLink(pageName);
            window.scrollTo(0, 0);

            // Re-render the navbar profile on every SPA navigation
            if (typeof renderNavbarProfile === 'function') {
                renderNavbarProfile();
            }

            // Rebind contact form if navigating to contact page
            if (pageName === 'contact.html' && typeof initContactForm === 'function') {
                initContactForm();
            }

            // Re-init reviews if needed
            if (pageName === 'user-opinion.html' && typeof loadReviews === 'function') {
                if (typeof initStarPicker === 'function') initStarPicker();
                if (typeof renderAuthBar === 'function') renderAuthBar();
                if (typeof loadReviews === 'function') loadReviews();
                if (typeof initCharacterCounters === 'function') initCharacterCounters();
            }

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

// Global Page Loader Logic
window.addEventListener("load", () => {
  const fouc = document.getElementById("fouc");
  if (fouc) fouc.remove();
  
  const loader = document.getElementById("page-loader");
  if (loader) {
    loader.classList.add("hide");
    setTimeout(() => loader.remove(), 300);
  }
});
