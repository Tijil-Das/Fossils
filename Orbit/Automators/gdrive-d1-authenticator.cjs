const http = require('http');
const crypto = require('crypto');
const readline = require('readline');
const { exec } = require('child_process');

// =========================================================================
// CONFIGURATION (Replace the placeholders below with your actual credentials)
// =========================================================================
const GOOGLE_CLIENT_ID = '752245743237-0r981eiuqhrrtb8nuhq3dsqq4gfndubi.apps.googleusercontent.com';
const GOOGLE_CLIENT_SECRET = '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';

const CF_ACCOUNT_ID = 'e3cf87c06bfcbc4798429e9d7b81d9ec';
const CF_D1_DATABASE_ID = 'd84bc916-7cae-4705-9170-92b9a4c333f1';
const CF_API_TOKEN = 'cfut_2TboV7OdO0nEeCVbt8lcsUa8QIeK3jD4WhnH77aJ7729c650';
// =========================================================================

async function askQuestion(query) {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });
    return new Promise(resolve => rl.question(query, ans => {
        rl.close();
        resolve(ans);
    }));
}

function openBrowser(url) {
    const start = process.platform === 'darwin' ? 'open' :
                  process.platform === 'win32' ? 'start ""' : 'xdg-open';
    exec(`${start} "${url}"`);
}

async function run() {
    console.log('\n=== Google Drive D1 Account Registration (Plain Node.js) ===\n');

    if (GOOGLE_CLIENT_ID.startsWith('YOUR_') || GOOGLE_CLIENT_SECRET.startsWith('YOUR_') ||
        CF_ACCOUNT_ID.startsWith('YOUR_') || CF_D1_DATABASE_ID.startsWith('YOUR_') || CF_API_TOKEN.startsWith('YOUR_')) {
        console.error('[Error] Please edit this file and replace the configuration placeholders with your actual credentials.');
        process.exit(1);
    }

    try {
        const accountIdInput = await askQuestion('Enter Google Account Index (1 to 5): ');
        const accountId = accountIdInput.trim();
        if (!accountId || isNaN(accountId) || parseInt(accountId) < 1 || parseInt(accountId) > 5) {
            console.error('[Error] Invalid account index. Must be between 1 and 5.');
            process.exit(1);
        }

        console.log(`\nStarting OAuth login flow for Account ${accountId}...`);

        let serverPort;
        const tempServer = http.createServer(async (req, res) => {
            const reqUrl = req.url;
            if (!reqUrl) return;

            const address = tempServer.address();
            const port = address ? address.port : serverPort;
            if (!port) return;

            const dynamicRedirectUri = `http://127.0.0.1:${port}`;
            const parsedUrl = new URL(reqUrl, dynamicRedirectUri);
            const code = parsedUrl.searchParams.get('code');
            const error = parsedUrl.searchParams.get('error');

            if (code || error) {
                res.writeHead(200, { 'Content-Type': 'text/html' });
                res.end(`
                    <html>
                      <body style="background:#111;color:#fff;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;">
                        <h2>Authentication ${code ? 'Complete' : 'Failed'}</h2>
                        <p>You can close this tab and return to the terminal.</p>
                      </body>
                    </html>
                `);

                try { tempServer.close(); } catch (e) {}

                if (code) {
                    try {
                        console.log('[Info] Exchanging authorization code for tokens...');
                        const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                            body: new URLSearchParams({
                                client_id: GOOGLE_CLIENT_ID,
                                client_secret: GOOGLE_CLIENT_SECRET,
                                code: code,
                                grant_type: 'authorization_code',
                                redirect_uri: dynamicRedirectUri
                            }).toString()
                        });

                        if (!tokenRes.ok) {
                            const errText = await tokenRes.text();
                            throw new Error(`Token exchange failed: ${errText}`);
                        }

                        const tokenData = await tokenRes.json();
                        const { access_token, refresh_token } = tokenData;

                        if (!refresh_token) {
                            console.warn('[Warning] Google did not return a refresh token. If this account was previously authorized, you may need to revoke access in Google account settings first to force Google to issue a new refresh token.');
                        }

                        console.log('[Info] Uploading credentials to D1...');
                        const d1Res = await fetch(
                            `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/d1/database/${CF_D1_DATABASE_ID}/query`,
                            {
                                method: 'POST',
                                headers: {
                                    'Authorization': `Bearer ${CF_API_TOKEN}`,
                                    'Content-Type': 'application/json'
                                },
                                body: JSON.stringify({
                                    sql: `UPDATE google_credentials SET refresh_token = COALESCE(?, refresh_token), access_token = ?, updated_at = ? WHERE account_id = ?;`,
                                    params: [
                                        refresh_token || null,
                                        access_token,
                                        Date.now(),
                                        String(accountId)
                                    ]
                                })
                            }
                        );

                        const d1Data = await d1Res.json();
                        if (!d1Data.success) {
                            throw new Error(`D1 save failed: ${JSON.stringify(d1Data.errors)}`);
                        }

                        console.log(`\n[Success] Account ${accountId} successfully registered and saved to Cloudflare D1!\n`);
                    } catch (err) {
                        console.error('\n[Error] Failed to complete flow:', err.message);
                    }
                } else {
                    console.error('\n[Error] Authentication denied:', error);
                }
                process.exit(0);
            }
        });

        tempServer.listen(0, '127.0.0.1', () => {
            serverPort = tempServer.address().port;
            const dynamicRedirectUri = `http://127.0.0.1:${serverPort}`;

            const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?` +
                `client_id=${GOOGLE_CLIENT_ID}&` +
                `redirect_uri=${encodeURIComponent(dynamicRedirectUri)}&` +
                `response_type=code&` +
                `scope=${encodeURIComponent('https://www.googleapis.com/auth/drive.file')}&` +
                `access_type=offline&` +
                `prompt=consent`;

            console.log('\nOpening browser for Google login...');
            openBrowser(authUrl);
        });

    } catch (e) {
        console.error('[Error] Run error:', e);
        process.exit(1);
    }
}

run();
