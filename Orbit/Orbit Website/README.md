# Orbit Marketing Website

**Professional static website for the Orbit study management app**

## ðŸŒŸ Overview

This is the production-ready marketing website for Orbit, an advanced offline-first study manager for Windows. The site is fully optimized for SEO, mobile-responsive, and ready to deploy on Cloudflare Pages free tier.

## ðŸ“‹ Features

- âœ… **SEO Optimized**: Meta tags, Open Graph, Twitter Cards, JSON-LD structured data
- âœ… **Performance First**: Vanilla JS, optimized CSS, fast load times
- âœ… **Fully Responsive**: Mobile-first design, works on all devices
- âœ… **Dark Mode Only**: Modern, bold aesthetic matching the app
- âœ… **Zero Dependencies**: No frameworks, no build process required
- âœ… **Cloudflare Pages Ready**: Deploy with git push or drag-and-drop

## ðŸš€ Quick Start

### Option 1: Direct Upload to Cloudflare Pages

1. Add your screenshots to `assets/images/`
2. Place `Orbit-Setup.exe` in root directory
3. Drag and drop entire folder to [Cloudflare Pages](https://pages.cloudflare.com/)
4. Your site is live!

### Option 2: GitHub + Cloudflare Pages

```bash
cd orbit-website
git init
git add .
git commit -m "Initial commit"
git remote add origin https://github.com/YOUR_USERNAME/orbit-website.git
git push -u origin main
```

Then connect your GitHub repo in Cloudflare Pages dashboard.

## ðŸ“ Project Structure

```
orbit-website/
â”œâ”€â”€ index.html              # Homepage
â”œâ”€â”€ privacy.html            # Privacy policy
â”œâ”€â”€ terms.html              # Terms & conditions
â”œâ”€â”€ contact.html            # Contact page
â”œâ”€â”€ 404.html                # Error page
â”œâ”€â”€ sitemap.xml             # SEO sitemap
â”œâ”€â”€ robots.txt              # Search engine directives
â”œâ”€â”€ Orbit-Setup.exe         # [ADD YOUR INSTALLER HERE]
â”œâ”€â”€ DEPLOYMENT.md           # Detailed deployment guide
â”œâ”€â”€ README.md               # This file
â””â”€â”€ assets/
    â”œâ”€â”€ css/
    â”‚   â””â”€â”€ style.css       # All styles (dark mode, animations, responsive)
    â”œâ”€â”€ js/
    â”‚   â””â”€â”€ main.js         # Vanilla JS (scroll reveals, smooth scrolling)
    â””â”€â”€ images/             # [ADD YOUR SCREENSHOTS HERE]
        â”œâ”€â”€ planner-preview.png
        â”œâ”€â”€ canvas-preview.png
        â”œâ”€â”€ focus-preview.png
        â”œâ”€â”€ analytics-preview.png
        â”œâ”€â”€ refill-preview.png
        â”œâ”€â”€ pdf-preview.png
        â”œâ”€â”€ music-preview.png
        â”œâ”€â”€ og-image.png    # 1200x630px for social sharing
        â””â”€â”€ screenshot.png
```

## ðŸ-¼ï¸ Image Requirements

Add the following screenshots to `/assets/images/`:

| File | Size | Purpose |
|------|------|---------|
| `planner-preview.png` | ~1200Ã-800px | Feature showcase |
| `canvas-preview.png` | ~1200Ã-800px | Feature showcase |
| `focus-preview.png` | ~1200Ã-800px | Feature showcase |
| `analytics-preview.png` | ~1200Ã-800px | Feature showcase |
| `refill-preview.png` | ~1200Ã-800px | Feature showcase |
| `pdf-preview.png` | ~1200Ã-800px | Feature showcase |
| `music-preview.png` | ~1200Ã-800px | Feature showcase |
| `og-image.png` | 1200Ã-630px | Social media preview |
| `screenshot.png` | ~1200Ã-800px | General preview |

## ðŸ” SEO Setup (After Deploy)

### 1. Submit to Google Search Console
- Verify ownership via HTML file or DNS
- Submit sitemap: `https://yourdomain.com/sitemap.xml`
- Request indexing for key pages

### 2. Submit to Bing Webmaster Tools
- Import from Google Search Console for faster setup
- Submit sitemap

### 3. Social Media Setup
- Update Open Graph image path in `index.html` (line 22)
- Test with [Facebook Debugger](https://developers.facebook.com/tools/debug/)
- Test with [Twitter Card Validator](https://cards-dev.twitter.com/validator)

## ðŸ“Š Target Keywords

The site is optimized for:
- study planner app for students
- offline study manager windows
- focus timer with website blocker
- student productivity app
- PDF annotation study app
- study time tracker windows

## ðŸŽ¨ Customization

### Update Domain References
Find and replace `orbitapp.com` with your actual domain in:
- `index.html` (meta tags, canonical, Open Graph)
- `privacy.html` (canonical)
- `terms.html` (canonical)
- `contact.html` (canonical)
- `sitemap.xml` (all URLs)
- `robots.txt` (sitemap URL)

### Update Email
Replace `support@orbitapp.com` in:
- `contact.html` (line 45)

### Customize Colors (Optional)
Edit CSS variables in `assets/css/style.css` (lines 9-17):
```css
--accent-primary: #3b82f6;  /* Primary blue */
--accent-secondary: #8b5cf6; /* Secondary purple */
```

## âœ… Pre-Launch Checklist

Before deploying to production:

- [ ] Add all screenshot images to `/assets/images/`
- [ ] Place `Orbit-Setup.exe` in root directory (or update download link)
- [ ] Update domain from `orbitapp.com` to your domain
- [ ] Update support email from `support@orbitapp.com`
- [ ] Test all internal links
- [ ] Test download button
- [ ] Run Lighthouse test (target: 90+ scores)
- [ ] Test on mobile devices
- [ ] Verify Open Graph preview
- [ ] Set up email forwarding for support email

## ðŸ› ï¸ Technical Details

**Technologies:**
- Pure HTML5, CSS3, Vanilla JavaScript
- No build process required
- No dependencies
- Semantic HTML for SEO
- Responsive grid layouts
- CSS animations for polish

**Performance:**
- Optimized CSS (~15KB)
- Minimal JavaScript (~2KB)
- No external libraries
- Fast page load (~1s on 3G)

**Browser Support:**
- Chrome/Edge (latest)
- Firefox (latest)
- Safari (latest)
- IE11 not supported (dark mode, CSS Grid)

## ðŸ“- Documentation

See [DEPLOYMENT.md](DEPLOYMENT.md) for:
- Detailed deployment instructions
- Google Search Console setup
- SEO growth strategy
- Analytics setup (optional)
- Optional enhancements

## ðŸ“ž Support

Questions? Contact: support@orbitapp.com

## ðŸ“„ License

All rights reserved Â© 2026 Orbit

---

**Ready to launch!** ðŸš€ Add screenshots and deploy.

