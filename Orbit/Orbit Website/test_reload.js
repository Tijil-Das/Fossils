const express = require('express');
const puppeteer = require('puppeteer');
const path = require('path');

const app = express();
const port = 3000;
app.use(express.static(path.join(__dirname)));

const server = app.listen(port, async () => {
    console.log(`Server running at http://localhost:${port}`);
    console.log('Launching browser to debug user-opinion.html...');

    const browser = await puppeteer.launch({ headless: 'new' });
    const page = await browser.newPage();

    // Catch all console messages
    page.on('console', msg => {
        console.log(`[BROWSER CONSOLE] ${msg.type()}: ${msg.text()}`);
    });

    // Catch page errors
    page.on('pageerror', err => {
        console.error(`[BROWSER ERROR] ${err}`);
    });

    console.log('Navigating to http://localhost:3000/user-opinion.html (simulating direct load/F5)...');
    await page.goto(`http://localhost:${port}/user-opinion.html`, { waitUntil: 'networkidle2' });

    // Wait a couple seconds to see if anything hangs
    await new Promise(r => setTimeout(r, 2000));

    console.log('Closing browser...');
    await browser.close();
    server.close();
    process.exit(0);
});
