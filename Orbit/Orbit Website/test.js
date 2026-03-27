const puppeteer = require('puppeteer');
const path = require('path');

(async () => {
    const browser = await puppeteer.launch({ headless: 'new' });
    const page = await browser.newPage();
    
    // Capture all console logs
    page.on('console', msg => console.log('BROWSER:', msg.text()));

    const filePath = 'file:///' + path.resolve('contact.html').replace(/\\/g, '/');
    console.log('Loading:', filePath);
    
    await page.goto(filePath, { waitUntil: 'networkidle0' });
    
    // Check elements
    const tabsExist = await page.evaluate(() => document.querySelectorAll('.fb-tab').length);
    console.log('NODE: Tabs present?', tabsExist);
    
    // Wait for the scripts to run
    await new Promise(r => setTimeout(r, 2000));
    
    await browser.close();
})();
