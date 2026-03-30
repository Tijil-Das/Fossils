const { google } = require('googleapis');
const http = require('http');
const url = require('url');
const path = require('path');
const { shell, app } = require('electron');
const Store = require('electron-store');
const fs = require('fs');
const { supabase } = require('./supabaseClient.cjs');
const { upsertAccount, setActiveAccount, refreshLastUsed } = require('./accountStore.cjs');
// One oAuth2Client per account (keyed by accountName)
const _clients = {};
let _getAccount = () => 'Account 1';

/** Called from main.cjs → app.whenReady before any auth ops. */
function init(getAccountFn) { _getAccount = getAccountFn; }

/** Per-account electron-store for OAuth tokens. */
function _getStore(accountName) {
    const acct = accountName || _getAccount();
    return new Store({
        name: 'google-auth',
        cwd: path.join(app.getPath('userData'), 'Data', acct),
    });
}

/** Migrate the old global google-auth.json into the current account's folder (once). */
function _migrateLegacyTokens() {
    try {
        const oldStore = new Store({ name: 'google-auth', cwd: app.getPath('userData') });
        const tokens = oldStore.get('tokens');
        if (!tokens) return;
        const acct = _getAccount();
        const newStore = _getStore(acct);
        if (!newStore.get('tokens')) {
            newStore.set('tokens', tokens);
            console.log('[GoogleAuth] Migrated legacy tokens to account:', acct);
        }
        oldStore.delete('tokens');
    } catch { }
}

const CLIENT_ID = '914468334943-g0a3jnsfm82uj8opngo9e0tgucaecdca.apps.googleusercontent.com';
const CLIENT_SECRET = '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';
const REDIRECT_URI = 'http://localhost:10001'; // We will append port dynamically if needed, but Google accepts localhost with any port

function getErrorHtml() {
    let tutorialImgData = '';
    try {
        const imgPath = path.join(__dirname, '../public/Tutorial_1.png');
        const rawData = fs.readFileSync(imgPath);
        tutorialImgData = 'data:image/png;base64,' + rawData.toString('base64');
    } catch (e) {
        console.error('Failed to load Tutorial_1.png', e);
    }

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Orbit – Authentication Required</title>
<style>
:root {
    --bg-primary: #0f1117;
    --bg-secondary: #151922;
    --accent: #5b8cff;
    --text-primary: #ffffff;
    --text-secondary: #a0a8b8;
    --error: #ef4444; 
}

* {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif;
}

body {
    height: 100vh;
    background: radial-gradient(circle at 20% 20%, #1b2230 0%, var(--bg-primary) 60%);
    color: var(--text-primary);
    display: flex;
    align-items: center;
    justify-content: center;
}

.container {
    background: var(--bg-secondary);
    padding: 50px 60px;
    border-radius: 24px;
    width: fit-content;
    max-width: 95vw;
    display: flex;
    align-items: center;
    gap: 50px;
    box-shadow: 0 40px 100px rgba(0,0,0,0.6);
    animation: fadeIn 0.8s cubic-bezier(0.16, 1, 0.3, 1);
}

.text-side {
    flex: 0 1 400px;
    text-align: left;
}

.image-side {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: center;
}

.error-icon {
    font-size: 56px;
    margin-bottom: 28px;
    color: var(--error);
    line-height: 1;
}

h1 {
    font-size: 42px;
    font-weight: 800;
    margin-bottom: 24px;
    letter-spacing: -1px;
}

.subtitle {
    color: var(--text-secondary);
    font-size: 18px;
    margin-bottom: 40px;
    line-height: 1.6;
}

.tutorial-image {
    width: 100%;
    max-width: 650px;
    height: auto;
    display: block;
    border-radius: 16px;
    box-shadow: 0 20px 50px rgba(0,0,0,0.5);
    border: 1px solid rgba(255,255,255,0.1);
}

.button {
    display: inline-block;
    background: var(--accent);
    color: white;
    text-decoration: none;
    padding: 14px 32px;
    border-radius: 10px;
    cursor: pointer;
    font-size: 16px;
    font-weight: 600;
    transition: all 0.2s ease;
}

.button:hover {
    transform: translateY(-2px);
    box-shadow: 0 10px 25px rgba(91,140,255,0.4);
}

@keyframes fadeIn {
    from { opacity: 0; transform: translateY(20px); }
    to { opacity: 1; transform: translateY(0); }
}

@media (max-width: 850px) {
    .container {
        flex-direction: column;
        text-align: center;
        padding: 40px 30px;
    }
    .text-side {
        text-align: center;
    }
    .error-icon {
        margin-left: auto;
        margin-right: auto;
    }
}
</style>
</head>
<body>
<div class="container">
    <div class="text-side">
        <div class="error-icon">✖</div>
        <h1>Access Required</h1>
        <p class="subtitle">
            Access needs to be Provided to Handle Google Drive Backups (See, edit, create and delete only the specific Google Drive files that you use with this app). Please Try Again.
        </p>
        <div>
            <a href="orbit://auth-complete" class="button" id="returnBtn">
                Return to Orbit
            </a>
        </div>
    </div>
    <div class="image-side">
        ${tutorialImgData ? `<img src="${tutorialImgData}" class="tutorial-image" alt="Tutorial">` : ''}
    </div>
</div>
<script>
document.getElementById("returnBtn").addEventListener("click", function(e) {
    setTimeout(() => window.close(), 500);
});
</script>
</body>
</html>`;
}

function getGenericErrorHtml() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Orbit – Authentication Failed</title>
<style>
:root {
    --bg-primary: #0f1117;
    --bg-secondary: #151922;
    --accent: #5b8cff;
    --text-primary: #ffffff;
    --text-secondary: #a0a8b8;
    --error: #ef4444; 
}

* {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif;
}

body {
    height: 100vh;
    background: radial-gradient(circle at 20% 20%, #1b2230 0%, var(--bg-primary) 60%);
    color: var(--text-primary);
    display: flex;
    align-items: center;
    justify-content: center;
}

.container {
    background: var(--bg-secondary);
    padding: 40px 30px;
    border-radius: 16px;
    width: 90%;
    max-width: 500px;
    text-align: center;
    box-shadow: 0 20px 60px rgba(0,0,0,0.4);
    animation: fadeIn 0.6s ease-out;
}

.error-icon {
    font-size: 42px;
    margin-bottom: 16px;
    color: var(--error);
    line-height: 1;
}

h1 {
    font-size: 22px;
    font-weight: 600;
    margin-bottom: 12px;
}

.subtitle {
    color: var(--text-secondary);
    font-size: 14px;
    margin-bottom: 25px;
    line-height: 1.5;
}

.button {
    display: inline-block;
    background: var(--accent);
    color: white;
    text-decoration: none;
    padding: 12px 28px;
    border-radius: 8px;
    cursor: pointer;
    font-size: 15px;
    font-weight: 500;
    transition: all 0.2s ease;
}

.button:hover {
    transform: translateY(-2px);
    box-shadow: 0 8px 20px rgba(91,140,255,0.3);
}

@keyframes fadeIn {
    from { opacity: 0; transform: translateY(15px); }
    to { opacity: 1; transform: translateY(0); }
}
</style>
</head>
<body>
<div class="container">
    <div class="error-icon">✖</div>
    <h1>Authentication Failed</h1>
    <p class="subtitle">
        The Process couldn't be Completed. Your Google Account wasn't Connected. Please Try Again
    </p>
    <div>
        <a href="orbit://auth-complete" class="button" id="returnBtn">
            Return to Orbit
        </a>
    </div>
</div>
<script>
document.getElementById("returnBtn").addEventListener("click", function(e) {
    setTimeout(() => window.close(), 500);
});
</script>
</body>
</html>`;
}

function getOAuthClient(accountName) {
    const acct = accountName || _getAccount();
    if (_clients[acct]) return _clients[acct];
    const client = new google.auth.OAuth2(
        CLIENT_ID, CLIENT_SECRET, REDIRECT_URI
    );
    const savedTokens = _getStore(acct).get('tokens');
    if (savedTokens) client.setCredentials(savedTokens);
    
    // Save tokens any time they refresh to avoid losing the session
    client.on('tokens', (tokens) => {
        const currentParams = _getStore(acct).get('tokens') || {};
        _getStore(acct).set('tokens', { ...currentParams, ...tokens });
    });
    
    _clients[acct] = client;
    return client;
}

function extractEmailFromToken(client) {
    if (client?.credentials?.id_token) {
        try {
            const base64Url = client.credentials.id_token.split('.')[1];
            if (base64Url) {
                const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
                const jsonPayload = Buffer.from(base64, 'base64').toString('utf8');
                const payload = JSON.parse(jsonPayload);
                if (payload && payload.email) return payload.email;
            }
        } catch (e) {
            console.warn('[GoogleAuth] Failed to extract email from id_token', e);
        }
    }
    return null;
}

let server = null;
let currentRejectDialog = null;
let _authAttemptId = 0; // Monotonic counter to scope timeouts to the right attempt

function authenticateUser() {
    const acct = _getAccount();
    return new Promise((resolve, reject) => {
        // Cancel any in-flight auth
        if (server) {
            server.close();
            server = null;
        }
        if (currentRejectDialog) {
            currentRejectDialog(new Error("CANCELLED_PREVIOUS"));
            currentRejectDialog = null;
        }

        currentRejectDialog = reject;
        const client = getOAuthClient(acct);

        // Snapshot the attempt ID so the timeout only acts on THIS attempt
        const myAttemptId = ++_authAttemptId;

        const localServer = http.createServer(async (req, res) => {
            try {
                // Use local reference - the module-level `server` may already be null
                const port = localServer.address()?.port;
                if (!port) { res.writeHead(503); res.end(); return; }

                const dynamicRedirectUri = `http://127.0.0.1:${port}`;
                const parsedUrl = new url.URL(req.url, dynamicRedirectUri);
                const code = parsedUrl.searchParams.get('code');
                const error = parsedUrl.searchParams.get('error');

                if (code) {
                    const { tokens } = await client.getToken({ code, redirect_uri: dynamicRedirectUri });

                    const scopes = tokens.scope || '';
                    if (!scopes.includes('https://www.googleapis.com/auth/drive.file')) {
                        res.writeHead(403, { 'Content-Type': 'text/html' });
                        res.end(getErrorHtml());

                        if (server) { server.close(); server = null; }
                        currentRejectDialog = null;
                        reject(new Error(`Google OAuth Error: Drive scope not granted`));
                        return;
                    }

                    client.setCredentials(tokens);
                    _getStore(acct).set('tokens', tokens);

                    // Decode ID token to extract display profile info
                    let googleProfile = { sub: null, email: null, name: null, picture: null };
                    if (tokens.id_token) {
                        try {
                            const base64Url = tokens.id_token.split('.')[1];
                            const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
                            const jsonPayload = Buffer.from(base64, 'base64').toString('utf8');
                            googleProfile = JSON.parse(jsonPayload);
                        } catch (e) {
                            console.warn('Failed to parse google id_token:', e);
                        }
                    }

                    // Sync to Supabase
                    let supabaseId = null;
                    if (tokens.id_token && googleProfile.sub) {
                         const { data, error } = await supabase.auth.signInWithIdToken({
                             provider: 'google',
                             token: tokens.id_token
                         });
                         if (error) {
                             console.error('Supabase sync failed:', error.message);
                         } else if (data && data.session) {
                             supabaseId = data.session.user.id;
                         }
                         
                         // Update local account store for the bridge
                         upsertAccount({
                             googleUserId: googleProfile.sub,
                             email: googleProfile.email || '',
                             name: googleProfile.name || googleProfile.email || 'Orbit User',
                             avatar: googleProfile.picture || '',
                             supabaseUserId: supabaseId
                         });
                         setActiveAccount(googleProfile.sub);
                         refreshLastUsed(googleProfile.sub);
                    }

                    res.writeHead(200, { 'Content-Type': 'text/html' });
                    res.end(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Orbit – Authentication Complete</title>

<style>
:root {
    --bg-primary: #0f1117;
    --bg-secondary: #151922;
    --accent: #5b8cff;
    --text-primary: #ffffff;
    --text-secondary: #a0a8b8;
    --success: #22c55e;
}

* {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif;
}

body {
    height: 100vh;
    background: radial-gradient(circle at 20% 20%, #1b2230 0%, var(--bg-primary) 60%);
    color: var(--text-primary);
    display: flex;
    align-items: center;
    justify-content: center;
}

.container {
    background: var(--bg-secondary);
    padding: 60px 50px;
    border-radius: 16px;
    width: 90%;
    max-width: 520px;
    text-align: center;
    box-shadow: 0 20px 60px rgba(0,0,0,0.4);
    animation: fadeIn 0.6s ease-out;
}

.success-icon {
    font-size: 48px;
    margin-bottom: 20px;
    color: var(--success);
}

h1 {
    font-size: 28px;
    font-weight: 600;
    margin-bottom: 15px;
}

.subtitle {
    color: var(--text-secondary);
    font-size: 15px;
    margin-bottom: 35px;
}

.countdown {
    font-size: 14px;
    color: var(--text-secondary);
    margin-bottom: 30px;
}

.countdown span {
    color: var(--accent);
    font-weight: 600;
}

.button {
    display: inline-block;
    background: var(--accent);
    color: white;
    text-decoration: none;
    padding: 12px 28px;
    border-radius: 8px;
    cursor: pointer;
    font-size: 15px;
    font-weight: 500;
    transition: all 0.2s ease;
}

.button:hover {
    transform: translateY(-2px);
    box-shadow: 0 8px 20px rgba(91,140,255,0.3);
}

@keyframes fadeIn {
    from { opacity: 0; transform: translateY(15px); }
    to { opacity: 1; transform: translateY(0); }
}
</style>
</head>

<body>

<div class="container">
    <div class="success-icon">✔</div>
    <h1>You're Successfully Connected</h1>
    <p class="subtitle">
        Your Google account has been securely linked to Orbit.
    </p>

    <p class="instructions" style="color: var(--text-secondary); font-size: 15px; margin-bottom: 35px;">
        You may close this window and return to the app.
    </p>

    <a href="orbit://auth-complete" class="button" id="returnBtn">
        Return to Orbit
    </a>
</div>

<script>
document.getElementById("returnBtn").addEventListener("click", function(e) {
    // Navigate via href, then attempt to close
    setTimeout(() => window.close(), 500);
});
</script>

</body>
</html>`);

                    if (server) { server.close(); server = null; }
                    currentRejectDialog = null;
                    resolve(tokens);
                } else if (error) {
                    res.writeHead(400, { 'Content-Type': 'text/html' });
                    res.end(getGenericErrorHtml());

                    if (server) { server.close(); server = null; }
                    currentRejectDialog = null;
                    reject(new Error(`Google OAuth Error: ${error}`));
                } else {
                    // Ignore other requests (like /favicon.ico) without closing server
                    res.writeHead(404);
                    res.end();
                }
            } catch (e) {
                try {
                    res.writeHead(500, { 'Content-Type': 'text/html' });
                    res.end(getGenericErrorHtml());
                } catch (resErr) {
                    // Ignore if headers already sent
                }

                if (server) { server.close(); server = null; }
                currentRejectDialog = null;
                reject(e);
            }
        });

        server = localServer;

        localServer.on('error', (e) => {
            currentRejectDialog = null;
            reject(e);
        });

        localServer.listen(0, '127.0.0.1', () => {
            const port = localServer.address().port;
            const dynamicRedirectUri = `http://127.0.0.1:${port}`;

            const authUrl = client.generateAuthUrl({
                access_type: 'offline',
                prompt: 'consent', // Force consent screen to fix permission loops
                scope: [
                    'https://www.googleapis.com/auth/drive.file',
                    'https://www.googleapis.com/auth/userinfo.email',
                ],
                redirect_uri: dynamicRedirectUri
            });
            shell.openExternal(authUrl);
        });

        // Timeout backup (2 minutes) — scoped to THIS attempt only via myAttemptId
        setTimeout(() => {
            // Only act if no new attempt has started since this one
            if (_authAttemptId !== myAttemptId) return;
            if (server) {
                server.close();
                server = null;
                if (currentRejectDialog) {
                    currentRejectDialog(new Error("Timeout waiting for Google Auth"));
                    currentRejectDialog = null;
                }
            }
        }, 120000);
    });
}

function cancelAuthentication() {
    if (server) {
        server.close();
        server = null;
    }
    if (currentRejectDialog) {
        currentRejectDialog(new Error("CANCELLED"));
        currentRejectDialog = null;
    }
}

async function getUserProfile(accountName) {
    const client = getOAuthClient(accountName);
    const hasToken = !!(client.credentials && (client.credentials.access_token || client.credentials.refresh_token));
    
    if (!hasToken) return { connected: false, profile: null };

    // 1. Try to extract email from id_token first (No Network Call needed)
    const cachedEmail = extractEmailFromToken(client);
    if (cachedEmail) {
        return { connected: true, profile: { email: cachedEmail } };
    }

    // 2. Fallback to network request
    try {
        const oauth2 = google.oauth2({ version: 'v2', auth: client });
        const { data } = await oauth2.userinfo.get();
        return { connected: true, profile: data };
    } catch { 
        return { connected: true, profile: null }; // Network failed but tokens exist
    }
}

async function logout(accountName) {
    const acct = accountName || _getAccount();
    const client = _clients[acct];
    if (client) client.setCredentials({});
    delete _clients[acct];
    _getStore(acct).delete('tokens');
    return true;
}

/**
 * Returns accounts (from knownAccounts) that have Google tokens stored,
 * with their email for cross-account detection UI.
 * knownAccounts: string[]
 */
async function listLinkedAccounts(knownAccounts) {
    const results = [];
    for (const name of (knownAccounts || [])) {
        const tokens = _getStore(name).get('tokens');
        if (!tokens) continue;
        // Try to get cached email without a network call
        let email = null;
        try {
            const c = getOAuthClient(name);
            if (c.credentials?.access_token || c.credentials?.refresh_token) {
                // Try from id_token
                email = extractEmailFromToken(c);
                
                // Fallback to network
                if (!email) {
                    const oauth2 = google.oauth2({ version: 'v2', auth: c });
                    const { data } = await oauth2.userinfo.get();
                    email = data?.email || null;
                }
            }
        } catch { }
        results.push({ accountName: name, email });
    }
    return results;
}

/**
 * Copy Google tokens from fromAccount to the active (current) account.
 * No password check here — caller must verify password before calling.
 */
function copyTokensToCurrentAccount(fromAccount) {
    const tokens = _getStore(fromAccount).get('tokens');
    if (!tokens) return false;
    const acct = _getAccount();
    _getStore(acct).set('tokens', tokens);
    // Invalidate cached client so it reloads with new tokens
    delete _clients[acct];
    return true;
}

async function getSupabaseSession() {
    const { data: { session } } = await supabase.auth.getSession();
    return session;
}

module.exports = {
    init, migrateLegacyTokens: _migrateLegacyTokens,
    getOAuthClient,
    authenticateUser, cancelAuthentication,
    getUserProfile, logout,
    listLinkedAccounts, copyTokensToCurrentAccount,
    getSupabaseSession
};
