# Orbit Website Deployment Guide

## 📁 Project Structure

```
orbit-website/
├── index.html
├── privacy.html
├── terms.html
├── contact.html
├── 404.html
├── sitemap.xml
├── robots.txt
├── Orbit-Setup.exe (place your installer here)
└── assets/
    ├── css/
    │   └── style.css
    ├── js/
    │   └── main.js
    └── images/
        ├── planner-preview.png
        ├── canvas-preview.png
        ├── focus-preview.png
        ├── analytics-preview.png
        ├── refill-preview.png
        ├── pdf-preview.png
        ├── music-preview.png
        ├── og-image.png (1200x630px for social sharing)
        └── screenshot.png
```

## 🚀 Deploying to Cloudflare Pages (Free Plan)

### Option 1: GitHub Integration (Recommended)

1. **Create a GitHub Repository**
   ```bash
   cd orbit-website
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/orbit-website.git
   git push -u origin main
   ```

2. **Connect to Cloudflare Pages**
   - Go to [Cloudflare Dashboard](https://dash.cloudflare.com/)
   - Navigate to **Pages** > **Create a project**
   - Select **Connect to Git**
   - Choose your GitHub repository
   - Configure build settings:
     - **Build command:** Leave empty (static site)
     - **Output directory:** `/`
     - **Root directory:** `/`
   - Click **Save and Deploy**

3. **Configure Custom Domain (Optional)**
   - After deployment, go to **Custom domains**
   - Click **Set up a domain**
   - Add `orbitapp.com` or your domain
   - Follow DNS configuration instructions

### Option 2: Direct Upload

1. **Prepare Your Files**
   - Ensure all files are in the `orbit-website` folder
   - Add your actual screenshots to `assets/images/`
   - Place `Orbit-Setup.exe` in the root directory

2. **Upload to Cloudflare Pages**
   - Go to [Cloudflare Pages](https://pages.cloudflare.com/)
   - Click **Create a project** > **Direct Upload**
   - Drag and drop your `orbit-website` folder
   - Click **Deploy**

3. **Get Your URL**
   - Your site will be live at: `https://orbit-website-xxx.pages.dev`
   - You can add a custom domain in settings

## 🔍 Google Search Console Setup

### 1. Verify Ownership

**Option A: HTML File Verification**
- Download verification file from Google Search Console
- Upload to website root: `orbit-website/google123abc.html`
- Redeploy your site
- Click "Verify" in Search Console

**Option B: DNS Verification** (Recommended if you have a custom domain)
- Add TXT record to your DNS settings
- Record provided by Google Search Console
- Verify in Search Console

### 2. Submit Sitemap

1. Go to Google Search Console
2. Select your property (orbitapp.com)
3. Navigate to **Sitemaps** in left sidebar
4. Enter sitemap URL: `https://orbitapp.com/sitemap.xml`
5. Click **Submit**

### 3. Request Indexing

For faster indexing of important pages:
1. Go to **URL Inspection** tool
2. Enter your homepage URL
3. Click **Request Indexing**
4. Repeat for `/privacy.html`, `/terms.html`, `/contact.html`

## 📈 SEO Growth Strategy

### Week 1-2: Foundation
- ✅ Submit sitemap to Google Search Console
- ✅ Submit to Bing Webmaster Tools
- ✅ Create social media profiles (Twitter, Reddit)
- ✅ Share on relevant subreddits (r/productivity, r/StudyTips)
- ✅ Post on student forums and communities

### Month 1: Content & Backlinks
- 📝 Write blog posts about study techniques (if you add a blog)
- 🔗 Submit to software directories:
  - AlternativeTo.net
  - Product Hunt
  - Slant.co
  - SourceForge (if applicable)
- 📧 Reach out to student bloggers for reviews

### Month 2-3: Community Building
- 💬 Engage in study-related discussions on Reddit/forums
- 🎥 Create YouTube demo video
- 📱 Join Discord communities for students
- ✍️ Answer questions on Quora about study apps

### Ongoing Optimization
- Monitor Google Search Console for ranking keywords
- Update sitemap when adding new pages
- Improve page load speed (already optimized)
- Gather user testimonials for homepage
- Track downloads and adjust messaging

## 🎯 Target Keywords to Track

**Primary Keywords:**
- study planner app for students
- offline study manager windows
- focus timer with website blocker
- student productivity app
- windows study organizer

**Secondary Keywords:**
- infinite canvas note taking
- PDF annotation study app
- study time tracker windows
- student task manager
- free study planner software

**Long-tail Keywords:**
- best offline study planner for windows
- study app that blocks websites
- free study manager no subscription
- windows app for students productivity

## 📊 Analytics Setup (Optional)

Since Orbit is privacy-focused, you may want minimal analytics:

**Cloudflare Web Analytics (Privacy-friendly)**
1. Enable in Cloudflare Pages settings
2. No cookies, GDPR compliant
3. Shows basic traffic metrics

**Alternative: Plausible Analytics**
- Open-source, privacy-focused
- Lightweight script
- Simple metrics dashboard

## ⚙️ Before Launch Checklist

- [ ] Replace all placeholder images in `/assets/images/`
- [ ] Add actual `Orbit-Setup.exe` file
- [ ] Update `support@orbitapp.com` to your real email
- [ ] Test all internal links
- [ ] Test download button functionality
- [ ] Verify mobile responsiveness
- [ ] Run Google Lighthouse test (aim for 90+ scores)
- [ ] Test on different browsers (Chrome, Firefox, Edge)
- [ ] Check Open Graph preview (Facebook Debugger, Twitter Card Validator)
- [ ] Set up email forwarding for support@orbitapp.com

## 🛠️ Optional Enhancements

**Add a Blog Section:**
```
/blog/
  ├── index.html (blog listing)
  └── posts/
      ├── study-techniques-for-students.html
      └── how-to-use-infinite-canvas.html
```

**Add Screenshot Lightbox:**
- Use a lightweight JS library like `lightGallery` or implement custom CSS modal

**Add FAQ Section:**
- Create `/faq.html` with common questions
- Add to sitemap and footer links

**Add Changelog:**
- Create `/changelog.html` to document version updates
- Good for returning users and SEO

## 📞 Support

If you encounter issues during deployment:
- Cloudflare Pages Docs: https://developers.cloudflare.com/pages/
- Google Search Console Help: https://support.google.com/webmasters/

---

**Your website is now production-ready!** 🎉

Just add screenshots, place the installer, and deploy.
