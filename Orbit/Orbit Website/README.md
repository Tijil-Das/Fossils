# Orbit Marketing Website

**Professional static website for the Orbit study management app**

## 🌟 Overview

This is the production-ready marketing website for Orbit, an advanced offline-first study manager for Windows. The site is fully optimized for SEO, mobile-responsive, and ready to deploy on Cloudflare Pages free tier.

## 📋 Features

- ✅ **SEO Optimized**: Meta tags, Open Graph, Twitter Cards, JSON-LD structured data
- ✅ **Performance First**: Vanilla JS, optimized CSS, fast load times
- ✅ **Fully Responsive**: Mobile-first design, works on all devices
- ✅ **Dark Mode Only**: Modern, bold aesthetic matching the app
- ✅ **Zero Dependencies**: No frameworks, no build process required
- ✅ **Cloudflare Pages Ready**: Deploy with git push or drag-and-drop

## 🚀 Quick Start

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

## 📁 Project Structure

```
orbit-website/
├── index.html              # Homepage
├── privacy.html            # Privacy policy
├── terms.html              # Terms & conditions
├── contact.html            # Contact page
├── 404.html                # Error page
├── sitemap.xml             # SEO sitemap
├── robots.txt              # Search engine directives
├── Orbit-Setup.exe         # [ADD YOUR INSTALLER HERE]
├── DEPLOYMENT.md           # Detailed deployment guide
├── README.md               # This file
└── assets/
    ├── css/
    │   └── style.css       # All styles (dark mode, animations, responsive)
    ├── js/
    │   └── main.js         # Vanilla JS (scroll reveals, smooth scrolling)
    └── images/             # [ADD YOUR SCREENSHOTS HERE]
        ├── planner-preview.png
        ├── canvas-preview.png
        ├── focus-preview.png
        ├── analytics-preview.png
        ├── refill-preview.png
        ├── pdf-preview.png
        ├── music-preview.png
        ├── og-image.png    # 1200x630px for social sharing
        └── screenshot.png
```

## 🖼️ Image Requirements

Add the following screenshots to `/assets/images/`:

| File | Size | Purpose |
|------|------|---------|
| `planner-preview.png` | ~1200×800px | Feature showcase |
| `canvas-preview.png` | ~1200×800px | Feature showcase |
| `focus-preview.png` | ~1200×800px | Feature showcase |
| `analytics-preview.png` | ~1200×800px | Feature showcase |
| `refill-preview.png` | ~1200×800px | Feature showcase |
| `pdf-preview.png` | ~1200×800px | Feature showcase |
| `music-preview.png` | ~1200×800px | Feature showcase |
| `og-image.png` | 1200×630px | Social media preview |
| `screenshot.png` | ~1200×800px | General preview |

## 🔍 SEO Setup (After Deploy)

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

## 📊 Target Keywords

The site is optimized for:
- study planner app for students
- offline study manager windows
- focus timer with website blocker
- student productivity app
- PDF annotation study app
- study time tracker windows

## 🎨 Customization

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

## ✅ Pre-Launch Checklist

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

## 🛠️ Technical Details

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

## 📖 Documentation

See [DEPLOYMENT.md](DEPLOYMENT.md) for:
- Detailed deployment instructions
- Google Search Console setup
- SEO growth strategy
- Analytics setup (optional)
- Optional enhancements

## 📞 Support

Questions? Contact: support@orbitapp.com

## 📄 License

All rights reserved © 2026 Orbit

---

**Ready to launch!** 🚀 Add screenshots and deploy.
