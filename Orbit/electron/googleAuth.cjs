const { google } = require('googleapis');
const http = require('http');
const url = require('url');
const path = require('path');
const { shell, app } = require('electron');
const Store = require('electron-store');
const fs = require('fs');

const { getEnv } = require('./env.cjs');

// One oAuth2Client per account (keyed by accountName)
const _clients = {};
let _getAccount = () => 'Account 1';

/** Called from main.cjs → app.whenReady before any auth ops. */
function init(getAccountFn) { _getAccount = getAccountFn; }

const { loadSecret } = require('./secretVault.cjs');
const { safeStorage } = require('electron');

/** Paths for encrypted and legacy plaintext token files */
function _getTokenPath(accountName) {
    const acct = accountName || _getAccount();
    return path.join(app.getPath('userData'), 'Data', acct, 'google-auth.enc');
}
function _getLegacyTokenPath(accountName) {
    const acct = accountName || _getAccount();
    return path.join(app.getPath('userData'), 'Data', acct, 'google-auth.json');
}

function getTokensSecure(accountName) {
    const encPath = _getTokenPath(accountName);
    const legacyPath = _getLegacyTokenPath(accountName);

    // Silent migration from plaintext to AES-encrypted DPAPI vault
    if (!fs.existsSync(encPath) && fs.existsSync(legacyPath)) {
        try {
            const raw = fs.readFileSync(legacyPath, 'utf8');
            const data = JSON.parse(raw);
            if (data.tokens) {
                setTokensSecure(accountName, data.tokens);
                fs.unlinkSync(legacyPath);
                console.log('[GoogleAuth] Migrated tokens to encrypted vault for', accountName);
                return data.tokens;
            }
        } catch (e) {
            console.warn('[GoogleAuth] Failed to migrate plaintext tokens:', e.message);
        }
    }

    if (!fs.existsSync(encPath)) return null;
    try {
        if (!safeStorage.isEncryptionAvailable()) return null;
        const encrypted = fs.readFileSync(encPath);
        const json = safeStorage.decryptString(encrypted);
        return JSON.parse(json);
    } catch (e) {
        console.error('[GoogleAuth] Failed to decrypt tokens:', e.message);
        return null;
    }
}

function setTokensSecure(accountName, tokens) {
    if (!safeStorage.isEncryptionAvailable()) return;
    const encPath = _getTokenPath(accountName);
    const json = JSON.stringify(tokens);
    const encrypted = safeStorage.encryptString(json);
    const dir = path.dirname(encPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(encPath, encrypted);
}

function deleteTokensSecure(accountName) {
    const encPath = _getTokenPath(accountName);
    const legacyPath = _getLegacyTokenPath(accountName);
    if (fs.existsSync(encPath)) fs.unlinkSync(encPath);
    if (fs.existsSync(legacyPath)) fs.unlinkSync(legacyPath);
}

/** Migrate old global tokens from before multi-account support */
function _migrateLegacyTokens() {
    try {
        const oldStore = new Store({ name: 'google-auth', cwd: app.getPath('userData') });
        const tokens = oldStore.get('tokens');
        if (!tokens) return;
        
        const acct = _getAccount();
        if (!getTokensSecure(acct)) {
            setTokensSecure(acct, tokens);
            console.log('[GoogleAuth] Migrated legacy global tokens to secure account vault:', acct);
        }
        oldStore.delete('tokens');
    } catch (e) {
        console.warn('[GoogleAuth] Legacy migration failed:', e.message);
    }
}
const env = getEnv();
const CLIENT_ID = env.SECONDARY_GOOGLE_CLIENT_ID || loadSecret('secondary_google_client_id') || env.PRIMARY_GOOGLE_CLIENT_ID || '';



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
    // No client_secret — PKCE flow doesn't need it for the initial exchange.
    // The OAuth2 client is kept for token refresh (uses refresh_token) and API calls.
    const client = new google.auth.OAuth2(
        CLIENT_ID, undefined, undefined
    );
    const savedTokens = getTokensSecure(acct);
    if (savedTokens) client.setCredentials(savedTokens);

    // Save tokens any time they refresh to avoid losing the session
    client.on('tokens', (tokens) => {
        const currentParams = getTokensSecure(acct) || {};
        setTokensSecure(acct, { ...currentParams, ...tokens });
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

// ── PKCE helpers ─────────────────────────────────────────────────────────────

/**
 * Generates a cryptographically random code_verifier (64 bytes → base64url).
 * Lives in memory only — never stored, zeroed after token exchange.
 */
function _generateCodeVerifier() {
    const crypto = require('crypto');
    return crypto.randomBytes(64).toString('base64url');
}

/**
 * Derives the code_challenge from the verifier using S256 method.
 * SHA-256(verifier) → base64url encoded.
 */
function _deriveCodeChallenge(verifier) {
    const crypto = require('crypto');
    return crypto.createHash('sha256').update(verifier).digest('base64url');
}

let server = null;
let currentRejectDialog = null;
let _authAttemptId = 0;

function authenticateUser() {
    const acct = _getAccount();
    return new Promise((resolve, reject) => {
        // Cancel any in-flight auth
        if (server) { server.close(); server = null; }
        if (currentRejectDialog) {
            currentRejectDialog(new Error('CANCELLED_PREVIOUS'));
            currentRejectDialog = null;
        }

        currentRejectDialog = reject;
        const client = getOAuthClient(acct);
        const myAttemptId = ++_authAttemptId;

        // ── PKCE: generate verifier + challenge (memory-only) ─────────────────
        let codeVerifier = _generateCodeVerifier();
        const codeChallenge = _deriveCodeChallenge(codeVerifier);

        const localServer = http.createServer(async (req, res) => {
            try {
                const port = localServer.address()?.port;
                if (!port) { res.writeHead(503); res.end(); return; }

                const dynamicRedirectUri = `http://127.0.0.1:${port}`;
                const parsedUrl = new url.URL(req.url, dynamicRedirectUri);
                const code = parsedUrl.searchParams.get('code');
                const error = parsedUrl.searchParams.get('error');

                if (code) {
                    // ── PKCE token exchange: code_verifier replaces client_secret ─
                    const tokenParams = {
                        code,
                        client_id:     CLIENT_ID,
                        code_verifier: codeVerifier, // inline — never stored to disk
                        redirect_uri:  dynamicRedirectUri,
                        grant_type:    'authorization_code',
                    };
                    // No client_secret needed due to PKCE verifier

                    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                        body: new URLSearchParams(tokenParams).toString(),
                    });

                    // Zero the verifier immediately after use
                    codeVerifier = null;

                    if (!tokenRes.ok) {
                        const errText = await tokenRes.text();
                        res.writeHead(500, { 'Content-Type': 'text/html' });
                        res.end(getGenericErrorHtml());
                        if (server) { server.close(); server = null; }
                        currentRejectDialog = null;
                        reject(new Error(`[GoogleAuth] Token exchange failed: ${errText}`));
                        return;
                    }

                    const tokens = await tokenRes.json();
                    const scopes = tokens.scope || '';

                    if (!scopes.includes('https://www.googleapis.com/auth/drive.file')) {
                        res.writeHead(403, { 'Content-Type': 'text/html' });
                        res.end(getErrorHtml());
                        if (server) { server.close(); server = null; }
                        currentRejectDialog = null;
                        reject(new Error('Google OAuth Error: Drive scope not granted'));
                        return;
                    }

                    client.setCredentials(tokens);
                    setTokensSecure(acct, tokens);

                    res.writeHead(302, { 'Location': 'https://orbit-software-site.pages.dev/auth-success' });
                    res.end();

                    if (server) { server.close(); server = null; }
                    currentRejectDialog = null;
                    resolve(tokens);

                } else if (error) {
                    codeVerifier = null; // zero on error too
                    res.writeHead(400, { 'Content-Type': 'text/html' });
                    res.end(getGenericErrorHtml());
                    if (server) { server.close(); server = null; }
                    currentRejectDialog = null;
                    reject(new Error(`Google OAuth Error: ${error}`));
                } else {
                    res.writeHead(404); res.end();
                }
            } catch (e) {
                codeVerifier = null; // zero on exception
                try {
                    res.writeHead(500, { 'Content-Type': 'text/html' });
                    res.end(getGenericErrorHtml());
                } catch (_) {}
                if (server) { server.close(); server = null; }
                currentRejectDialog = null;
                reject(e);
            }
        });

        server = localServer;
        localServer.on('error', (e) => {
            codeVerifier = null;
            currentRejectDialog = null;
            reject(e);
        });

        localServer.listen(0, '127.0.0.1', () => {
            const port = localServer.address().port;
            const dynamicRedirectUri = `http://127.0.0.1:${port}`;

            // ── Build auth URL with PKCE challenge ────────────────────────────
            const authParams = new URLSearchParams({
                client_id:             CLIENT_ID,
                redirect_uri:          dynamicRedirectUri,
                response_type:         'code',
                access_type:           'offline',
                prompt:                'consent',
                scope:                 [
                    'https://www.googleapis.com/auth/drive.file',
                    'https://www.googleapis.com/auth/drive.appdata',
                    'https://www.googleapis.com/auth/userinfo.email',
                ].join(' '),
                code_challenge:        codeChallenge,
                code_challenge_method: 'S256',
            });
            shell.openExternal(`https://accounts.google.com/o/oauth2/v2/auth?${authParams.toString()}`);
        });

        // 2-minute timeout — scoped to this attempt only
        setTimeout(() => {
            if (_authAttemptId !== myAttemptId) return;
            if (server) {
                codeVerifier = null;
                server.close();
                server = null;
                if (currentRejectDialog) {
                    currentRejectDialog(new Error('Timeout waiting for Google Auth'));
                    currentRejectDialog = null;
                }
            }
        }, 120_000);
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
    deleteTokensSecure(acct);
    return true;
}

function saveTokens(accountName, tokens) {
    const acct = accountName || _getAccount();
    const client = getOAuthClient(acct);
    client.setCredentials(tokens);
    setTokensSecure(acct, tokens);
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
        const tokens = getTokensSecure(name);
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
    const tokens = getTokensSecure(fromAccount);
    if (!tokens) return false;
    const acct = _getAccount();
    setTokensSecure(acct, tokens);
    // Invalidate cached client so it reloads with new tokens
    delete _clients[acct];
    return true;
}

module.exports = {
    init, migrateLegacyTokens: _migrateLegacyTokens,
    getOAuthClient,
    authenticateUser, cancelAuthentication,
    getUserProfile, logout,
    listLinkedAccounts, copyTokensToCurrentAccount, saveTokens,
};
