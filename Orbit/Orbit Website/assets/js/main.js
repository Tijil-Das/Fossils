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
            const sectionHeight = section.clientHeight;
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
        // Highlight the active sidebar link
        const sidebarLinks = document.querySelectorAll('.sidebar-nav ul li a');
        // Support file://, served paths, and query-string URLs
        const rawPath = window.location.pathname;
        const currentPagePath = rawPath.split('/').pop() || 'index.html';

        function highlightSidebarLink(pageName) {
            sidebarLinks.forEach(link => {
                const linkHref = link.getAttribute('href');
                const isCurrent = linkHref === pageName
                    || (pageName === '' && linkHref === 'index.html')
                    || (pageName.startsWith('tutorial-') && linkHref === '#' && link.id === 'tutorial-menu-toggle');
                link.classList.toggle('active', isCurrent);
            });
        }

        highlightSidebarLink(currentPagePath);
        window._highlightSidebarLink = highlightSidebarLink; // expose for navigateTo

        // Update Tutorial Submenu State on Load
        const tutorialSubmenu = document.getElementById('tutorial-submenu');
        // (The class is already set on <body> by inline script, this just handles SPA navigation)

        openSidebarBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const isOpen = document.body.classList.toggle('sidebar-open');
                localStorage.setItem('orbitSidebarOpen', isOpen);
            });
        });

        // Tutorial menu toggle
        const tutorialToggle = document.getElementById('tutorial-menu-toggle');
        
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
            
            // Re-highlight sidebar using the shared helper
            const pageName = url.split('/').pop() || 'index.html';
            if (typeof window._highlightSidebarLink === 'function') {
                window._highlightSidebarLink(pageName);
            } else {
                // Fallback
                document.querySelectorAll('.sidebar-nav ul li a').forEach(link => {
                    link.classList.toggle('active', link.getAttribute('href') === pageName);
                });
            }
            window.scrollTo(0, 0);

            // Re-init page-specific scripts after SPA nav
            if (pageName === 'user-opinion.html') {
                if (typeof initStarPicker === 'function')        initStarPicker();
                if (typeof renderAuthBar === 'function')         renderAuthBar();
                if (typeof loadReviews === 'function')           loadReviews();
                if (typeof initCharacterCounters === 'function') initCharacterCounters();
            }
            // Re-render navbar profile using global function
            if (typeof window.renderNavbarProfile === 'function') {
                window.renderNavbarProfile();
            }
        } else {
            window.location.href = url;
        }
    } catch {
        window.location.href = url;
    }
}

