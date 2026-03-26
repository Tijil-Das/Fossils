// Force scroll to top on hard reload
if ('scrollRestoration' in history) {
    history.scrollRestoration = 'manual';
}

// Smooth scroll reveal on scroll
document.addEventListener('DOMContentLoaded', () => {
    // Scroll to top immediately on DOM load to prevent jumping
    window.scrollTo(0, 0);
    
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
                
                const currentPage = (window.location.pathname.split('/').pop() || 'index.html').split('#')[0].split('?')[0];
                const tutorialPages = [
                    'tutorial-overview.html', 'tutorial-notes.html', 'tutorial-ai-chat-bot.html',
                    'tutorial-library.html', 'tutorial-music.html', 'tutorial-study.html',
                    'tutorial-planner.html', 'tutorial-analytics.html', 'tutorial-syllabus.html',
                    'tutorial-settings.html', 'tutorial.html'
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
    // Don't fire navigateTo on a hard reload — only on back/forward browser navigation.
    const navType = performance.getEntriesByType('navigation')[0]?.type;
    if (navType === 'reload') return;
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
            if (typeof renderNavbarProfile === 'function') {
                renderNavbarProfile();
            }

            // Rebind contact form if navigating to contact page
            if (pageName === 'contact.html' && typeof initContactForm === 'function') {
                initContactForm();
            }

            // Re-init reviews if navigating to the reviews page via SPA.
            // reviews.js already has auth state from the current session, so we
            // can safely call these directly without waiting for auth events.
            if (pageName === 'user-opinion.html') {
                if (typeof initStarPicker === 'function') initStarPicker();
                if (typeof initCharacterCounters === 'function') initCharacterCounters();
                if (typeof renderAuthBar === 'function') renderAuthBar();
                if (typeof loadReviews === 'function') loadReviews();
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
