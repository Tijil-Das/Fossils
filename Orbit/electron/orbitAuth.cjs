'use strict';

/**
 * orbitAuth.cjs
 *
 * Handles the full Orbit custom Google OAuth login flow entirely inside
 * the Electron main process (where secrets are safe).
 *
 * SECURITY:
 *   - client_secret never touches the renderer process.
 *   - All CF Worker tokens (DB URLs, Turso tokens, etc.) are saved to the
 *     encrypted vault via tokenVault.cjs and never sent over IPC.
 *   - Only the renderer-safe session subset { jwt, email, name, expiresAt }
 *     is resolved back to the renderer.
 */

const http       = require('http');
const url        = require('url');
const { shell }  = require('electron');
const { getEnv } = require('./env.cjs');
const { saveTokens, loadTokens, clearTokens } = require('./tokenVault.cjs');
const { hasSecret, loadSecret, signJWT }       = require('./secretVault.cjs');

// ── Success HTML shown in system browser after login ──────────────────────────
const SUCCESS_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Orbit – Signed In!</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    height: 100vh;
    background: radial-gradient(circle at 30% 30%, #1b2230 0%, #0f1117 60%);
    color: #fff;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    display: flex; align-items: center; justify-content: center;
  }
  .card {
    background: #151922;
    padding: 48px 56px;
    border-radius: 24px;
    text-align: center;
    box-shadow: 0 40px 100px rgba(0,0,0,0.6);
    border: 1px solid rgba(255,255,255,0.08);
  }
  .icon { font-size: 56px; margin-bottom: 20px; }
  h1 { font-size: 28px; font-weight: 700; margin-bottom: 12px; }
  p { color: #a0a8b8; font-size: 16px; line-height: 1.6; }
</style>
</head>
<body>
  <div class="card">
    <div class="icon">✅</div>
    <h1>You're signed in!</h1>
    <p>You can close this window and return to Orbit.</p>
  </div>
</body>
</html>`;

// ── Error HTML ────────────────────────────────────────────────────────────────
const ERROR_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Orbit – Sign-in Failed</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    height: 100vh;
    background: #0f1117;
    color: #fff;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    display: flex; align-items: center; justify-content: center;
  }
  .card {
    background: #151922;
    padding: 40px 48px;
    border-radius: 20px;
    text-align: center;
    max-width: 400px;
    border: 1px solid rgba(239,68,68,0.3);
  }
  .icon { font-size: 48px; margin-bottom: 16px; color: #ef4444; }
  h1 { font-size: 22px; font-weight: 600; margin-bottom: 10px; }
  p { color: #a0a8b8; font-size: 14px; }
</style>
</head>
<body>
  <div class="card">
    <div class="icon">✖</div>
    <h1>Sign-in Failed</h1>
    <p>Something went wrong. Please close this window and try again in Orbit.</p>
  </div>
</body>
</html>`;

// ── In-flight guard ───────────────────────────────────────────────────────────
let _server = null;
let _rejectCurrent = null;
let _attemptId = 0;

/**
 * Retrieves a secret from the DPAPI vault, or falls back to process.env.
 * If loaded from process.env, it automatically persists it to the DPAPI vault
 * and then immediately deletes it from process.env so the plaintext does not
 * linger in the process environment after the vault write completes.
 */
function _getSecretWithFallback(key, envName) {
    const val = loadSecret(key);
    if (val) return val;

    const envVal = process.env[envName];
    if (envVal) {
        // Take a local copy before deletion so we can still return the value.
        const secretCopy = String(envVal);
        try {
            const { saveSecret } = require('./secretVault.cjs');
            saveSecret(key, secretCopy);
            console.log(`[OrbitAuth] Dynamically saved secret "${key}" from process.env to DPAPI vault.`);
        } catch (e) {
            console.warn(`[OrbitAuth] Failed to automatically save secret "${key}" to DPAPI vault:`, e.message);
        } finally {
            // Zero the env var regardless of save success or failure —
            // the value is either safely in the vault or this session must use
            // the in-memory copy only. Either way it must not stay in process.env.
            delete process.env[envName];
        }
        return secretCopy;
    }
    return null;
}

/**
 * loginWithGoogle()
 *
 * Returns a Promise that resolves with:
 *   { jwt, email, name, expiresAt }
 * or rejects with an Error on any failure.
 */
async function loginWithGoogle() {
    const env = getEnv();
    const CF_WORKER_URL = env.ORBIT_AUTH_CF_WORKER_URL || '';

    if (!env.GOOGLE_CLIENT_ID) {
        throw new Error('[OrbitAuth] Missing GOOGLE_CLIENT_ID in Credentials.env');
    }

    const googleSecret = _getSecretWithFallback('google_client_secret', 'GOOGLE_CLIENT_SECRET');
    const workerSecret = _getSecretWithFallback('orbit_worker_secret', 'ORBIT_WORKER_SECRET');

    if (!googleSecret || !workerSecret) {
        throw new Error(
            '[OrbitAuth] Required secrets not found in DPAPI vault or process.env.\n' +
            'Please run the setup script or set them as environment variables:\n' +
            '  $env:GOOGLE_CLIENT_SECRET=\'your_google_secret\'\n' +
            '  $env:ORBIT_WORKER_SECRET=\'your_worker_secret\'\n' +
            '  npx electron electron/setupSecrets.cjs'
        );
    }

    if (!CF_WORKER_URL) {
        throw new Error('[OrbitAuth] Missing ORBIT_AUTH_CF_WORKER_URL in Credentials.env');
    }

    // Cancel any in-flight attempt
    if (_server) {
        try { _server.close(); } catch (_) {}
        _server = null;
    }
    if (_rejectCurrent) {
        _rejectCurrent(new Error('CANCELLED_PREVIOUS'));
        _rejectCurrent = null;
    }

    const myAttemptId = ++_attemptId;

    return new Promise((resolve, reject) => {
        _rejectCurrent = reject;

        const localServer = http.createServer(async (req, res) => {
            try {
                const port = localServer.address()?.port;
                if (!port) { res.writeHead(503); res.end(); return; }

                const redirectUri = `http://127.0.0.1:${port}`;
                const parsedUrl   = new url.URL(req.url, redirectUri);
                const code        = parsedUrl.searchParams.get('code');
                const oauthError  = parsedUrl.searchParams.get('error');

                // Ignore favicon and other noise
                if (!code && !oauthError) {
                    res.writeHead(404); res.end(); return;
                }

                // ── Close server immediately ──────────────────────────────────
                if (_server) { _server.close(); _server = null; }
                _rejectCurrent = null;

                if (oauthError) {
                    res.writeHead(400, { 'Content-Type': 'text/html' });
                    res.end(ERROR_HTML);
                    reject(new Error(`[OrbitAuth] Google OAuth error: ${oauthError}`));
                    return;
                }

                // ── Step 4: Exchange code for tokens ──────────────────────────
                console.log('[OrbitAuth] Exchanging code for tokens...');
                const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        code,
                        client_id:     getEnv().GOOGLE_CLIENT_ID,
                        client_secret: googleSecret, // Loaded with fallback, decrypted inline
                        redirect_uri:  redirectUri,
                        grant_type:    'authorization_code',
                    }),
                });

                if (!tokenRes.ok) {
                    const errText = await tokenRes.text();
                    res.writeHead(500, { 'Content-Type': 'text/html' });
                    res.end(ERROR_HTML);
                    reject(new Error(`[OrbitAuth] Token exchange failed: ${errText}`));
                    return;
                }

                const { id_token, access_token, refresh_token } = await tokenRes.json();

                if (!id_token) {
                    res.writeHead(500, { 'Content-Type': 'text/html' });
                    res.end(ERROR_HTML);
                    reject(new Error('[OrbitAuth] No id_token in token response'));
                    return;
                }

                // ── Step 5: Send to Cloudflare Worker ─────────────────────────
                console.log('[OrbitAuth] Sending tokens to CF Worker...');
                const workerRes = await fetch(CF_WORKER_URL, {
                    method: 'POST',
                    headers: { 
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${workerSecret}`
                    },
                    body: JSON.stringify({ id_token, access_token, refresh_token }),
                });

                if (!workerRes.ok) {
                    const errText = await workerRes.text();
                    res.writeHead(500, { 'Content-Type': 'text/html' });
                    res.end(ERROR_HTML);
                    reject(new Error(`[OrbitAuth] CF Worker rejected tokens: ${errText}`));
                    return;
                }

                const workerData = await workerRes.json();
                const { jwt, email, name } = workerData;

                if (!jwt || !email) {
                    res.writeHead(500, { 'Content-Type': 'text/html' });
                    res.end(ERROR_HTML);
                    reject(new Error('[OrbitAuth] CF Worker returned incomplete session data'));
                    return;
                }

                // ── Save ALL tokens to encrypted vault (main process only) ─────
                // Turso URLs/tokens, Supabase anon key, Nostr salt, etc. are all
                // encrypted on disk and never cross the IPC boundary to the renderer.
                // google_refresh_token is saved so rehydrateFromWorker() can silently
                // re-fetch all CF Worker credentials later without user interaction.
                saveTokens({
                    ...workerData,
                    google_refresh_token: refresh_token || null,
                    expiresAt: Date.now() + 86400 * 1000, // 1 day
                });

                // ── Success ───────────────────────────────────────────────────
                res.writeHead(200, { 'Content-Type': 'text/html' });
                res.end(SUCCESS_HTML);

                console.log(`[OrbitAuth] Login successful for: ${email}`);

                // Only the renderer-safe subset crosses the IPC boundary.
                resolve({
                    jwt,
                    email,
                    name:      name || email.split('@')[0],
                    expiresAt: Date.now() + 86400 * 1000, // 1 day
                });

            } catch (err) {
                console.error('[OrbitAuth] Unexpected error in OAuth callback:', err.message || err);
                try {
                    res.writeHead(500, { 'Content-Type': 'text/html' });
                    res.end(ERROR_HTML);
                } catch (_) {}
                if (_server) { _server.close(); _server = null; }
                _rejectCurrent = null;
                reject(err);
            }
        });

        _server = localServer;

        localServer.on('error', (err) => {
            console.error('[OrbitAuth] Server error:', err.message || err);
            _rejectCurrent = null;
            reject(err);
        });

        // ── Step 1 & 2: Start server on random port, open browser ────────────
        localServer.listen(0, '127.0.0.1', () => {
            const port        = localServer.address().port;
            const redirectUri = `http://127.0.0.1:${port}`;

            const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
            authUrl.searchParams.set('client_id',     getEnv().GOOGLE_CLIENT_ID);
            authUrl.searchParams.set('redirect_uri',  redirectUri);
            authUrl.searchParams.set('response_type', 'code');
            authUrl.searchParams.set('scope',         'openid email profile');
            authUrl.searchParams.set('access_type',   'offline');
            authUrl.searchParams.set('prompt',        'consent');

            console.log(`[OrbitAuth] Opening browser for OAuth on port ${port}`);
            shell.openExternal(authUrl.toString());
        });

        // ── 2-minute timeout ──────────────────────────────────────────────────
        setTimeout(() => {
            if (_attemptId !== myAttemptId) return;
            if (_server) {
                _server.close();
                _server = null;
                if (_rejectCurrent) {
                    _rejectCurrent(new Error('[OrbitAuth] Login timed out after 2 minutes'));
                    _rejectCurrent = null;
                }
            }
        }, 120_000);
    });
}

/**
 * cancelLogin()
 * Called if the user closes the login dialog in the app.
 */
function cancelLogin() {
    if (_server) { try { _server.close(); } catch (_) {} _server = null; }
    if (_rejectCurrent) { _rejectCurrent(new Error('CANCELLED')); _rejectCurrent = null; }
}

/**
 * getTokens()
 * The ONLY way other main-process files access stored credentials.
 * Returns the full decrypted token object, or null if not logged in.
 */
function getTokens() {
    return loadTokens();
}

/**
 * logout()
 * Wipes the encrypted vault. Called on sign-out.
 */
function logout() {
    clearTokens();
}

// ── Session expiry flag ───────────────────────────────────────────────────────
let _needsRelogin = false;

/**
 * rehydrateFromWorker()
 *
 * Silently refreshes ALL CF Worker credentials (Turso tokens, Supabase URL/key,
 * Nostr, JWT) without requiring user interaction.
 *
 * Flow:
 *   1. Load the stored google_refresh_token from the vault.
 *   2. Exchange it with Google to get a fresh id_token + access_token.
 *   3. POST to CF Worker — receive a complete fresh credential payload.
 *   4. Overwrite the vault with the new payload (preserving google_refresh_token).
 *
 * Called automatically by vaultManager.withCredentialRetry() on first 401.
 * Throws if the refresh token is missing, expired, or the CF Worker rejects.
 *
 * @returns {Promise<void>}
 */
async function rehydrateFromWorker() {
    console.log('[OrbitAuth] rehydrateFromWorker() — silently refreshing CF Worker credentials...');

    const env = getEnv();
    const CF_WORKER_URL = env.ORBIT_AUTH_CF_WORKER_URL || '';
    if (!CF_WORKER_URL) throw new Error('[OrbitAuth] rehydrateFromWorker: missing ORBIT_AUTH_CF_WORKER_URL');

    // ── 1. Load stored Google refresh token ──────────────────────────────────
    const stored = loadTokens();
    const storedRefreshToken = stored?.google_refresh_token || null;
    if (!storedRefreshToken) {
        throw new Error('[OrbitAuth] rehydrateFromWorker: no google_refresh_token in vault — full re-login required');
    }

    // ── 2. Resolve app secrets ────────────────────────────────────────────────
    const googleSecret = _getSecretWithFallback('google_client_secret', 'GOOGLE_CLIENT_SECRET');
    const workerSecret = _getSecretWithFallback('orbit_worker_secret',  'ORBIT_WORKER_SECRET');
    if (!googleSecret || !workerSecret) {
        throw new Error('[OrbitAuth] rehydrateFromWorker: required secrets missing from DPAPI vault');
    }

    // ── 3. Exchange refresh_token → fresh id_token + access_token ────────────
    const googleRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id:     env.GOOGLE_CLIENT_ID,
            client_secret: googleSecret,
            refresh_token: storedRefreshToken,
            grant_type:    'refresh_token',
        }).toString(),
    });

    if (!googleRes.ok) {
        const errText = await googleRes.text();
        throw new Error(`[OrbitAuth] rehydrateFromWorker: Google token refresh failed: ${errText}`);
    }

    const { id_token, access_token } = await googleRes.json();
    if (!id_token) throw new Error('[OrbitAuth] rehydrateFromWorker: Google did not return id_token');

    // ── 4. POST fresh tokens to CF Worker ────────────────────────────────────
    const workerRes = await fetch(CF_WORKER_URL, {
        method: 'POST',
        headers: {
            'Content-Type':  'application/json',
            'Authorization': `Bearer ${workerSecret}`,
        },
        body: JSON.stringify({
            id_token,
            access_token,
            refresh_token: storedRefreshToken, // keep sending so Worker can store it
        }),
    });

    if (!workerRes.ok) {
        const errText = await workerRes.text();
        throw new Error(`[OrbitAuth] rehydrateFromWorker: CF Worker rejected request: ${errText}`);
    }

    const freshData = await workerRes.json();
    if (!freshData.jwt || !freshData.email) {
        throw new Error('[OrbitAuth] rehydrateFromWorker: CF Worker returned incomplete payload');
    }

    // ── 5. Overwrite vault — preserve google_refresh_token ───────────────────
    // A refresh_token grant does not always return a new refresh_token, so we
    // keep the stored one unless the CF Worker explicitly provides a newer one.
    saveTokens({
        ...freshData,
        google_refresh_token: storedRefreshToken,
        expiresAt: Date.now() + 3600 * 1000,
    });

    console.log('[OrbitAuth] rehydrateFromWorker() complete — vault replenished with fresh credentials.');
}

/**
 * silentRefresh()
 *
 * Silently re-signs the Supabase JWT locally — zero CF Worker calls.
 *
 * Flow:
 *   1. Read userId + email from the existing vault tokens.
 *   2. Call signJWT(userId, email) from secretVault — the supabase_jwt_secret
 *      is loaded, used, and zeroed entirely inside signJWT; it never touches
 *      this function scope.
 *   3. Patch only the jwt + expiresAt fields in tokens.enc (all other fields
 *      such as Turso tokens, Nostr keys, etc. remain unchanged).
 *   4. Invalidate vaultManager cache so next read picks up the fresh JWT.
 *   5. Fire orbit:session-refreshed IPC to the renderer so CustomAuth.js
 *      updates its local session without showing a login screen.
 *
 * Throws if:
 *   - No vault exists (no user logged in) — caller should sign in normally.
 *   - userId or email missing from vault — vault is corrupt, needs re-login.
 *   - signJWT fails — supabase_jwt_secret not in DPAPI vault (needs setupSecrets).
 *
 * @returns {Promise<void>}
 */
async function silentRefresh() {
    console.log('[OrbitAuth] silentRefresh() — locally re-signing JWT...');

    // ── 1. Read identity from existing vault ────────────────────────────────
    let stored = null;
    let userId = null;
    let email  = null;
    try {
        stored = loadTokens();
        if (!stored) throw new Error('No vault found — user not logged in');
        // JWT payload sub = userId; also stored as user.id at login
        // Decode the existing JWT payload to recover userId without touching the secret
        if (stored.jwt) {
            try {
                const parts = stored.jwt.split('.');
                if (parts.length === 3) {
                    const payloadJson = Buffer.from(
                        parts[1].replace(/-/g, '+').replace(/_/g, '/'),
                        'base64'
                    ).toString('utf8');
                    const payload = JSON.parse(payloadJson);
                    userId = payload.sub  || null;
                    email  = payload.email || null;
                }
            } catch (_) {}
        }
        // Fallback: some vault shapes store email at top level
        if (!email && stored.email) email = stored.email;

        if (!userId || !email) {
            throw new Error('[OrbitAuth] silentRefresh: cannot extract userId/email from vault — re-login required');
        }
    } finally {
        stored = null; // zero vault reference
    }

    // ── 2. Sign a fresh 1-day JWT ──────────────────────────────────────────
    // signJWT handles the secret entirely — it never surfaces here.
    const freshJwt = await signJWT(userId, email);
    userId = email = null; // zero identity references

    // ── 3. Patch only jwt + expiresAt in vault ────────────────────────────
    let patchTarget = null;
    try {
        patchTarget = loadTokens();
        if (!patchTarget) throw new Error('[OrbitAuth] silentRefresh: vault disappeared during refresh');
        patchTarget.jwt       = freshJwt;
        patchTarget.expiresAt = Date.now() + 86400 * 1000; // 1 day
        saveTokens(patchTarget);
    } finally {
        patchTarget = null; // zero vault reference
    }

    // ── 4. Invalidate vaultManager cache ─────────────────────────────────
    try {
        const { invalidateCache } = require('./vaultManager.cjs');
        invalidateCache();
    } catch (_) {}

    // ── 5. Notify renderer — send new JWT + new expiresAt for session update ──
    const newExpiresAt = Date.now() + 86400 * 1000;
    let notifyJwt = freshJwt; // short-lived reference for IPC only
    try {
        const { BrowserWindow } = require('electron');
        for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) {
                win.webContents.send('orbit:session-refreshed', {
                    access_token: notifyJwt,
                    expiresAt:    newExpiresAt,
                });
            }
        }
    } catch (e) {
        console.error('[OrbitAuth] silentRefresh: failed to notify renderer:', e.message);
    } finally {
        notifyJwt = null;
    }

    console.log('[OrbitAuth] silentRefresh() complete — JWT renewed for 1 day, renderer notified.');
}

/**
 * refreshTokens()
 *
 * Called when any DB/API call returns a 401 or getTokens() returns null
 * AND rehydrateFromWorker() has already been tried and failed.
 *
 * Recovery path:
 *   1. Wipe the vault (clearTokens)
 *   2. Set the needsRelogin flag
 *   3. Fire orbit:session-expired to the renderer so the login screen shows
 */
function refreshTokens() {
    if (_needsRelogin) return; // already triggered — avoid duplicate signals
    console.warn('[OrbitAuth] Session expired or unauthorized — clearing vault and requesting re-login.');
    clearTokens();
    _needsRelogin = true;

    // Broadcast to all renderer windows
    try {
        const { BrowserWindow } = require('electron');
        for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) {
                win.webContents.send('orbit:session-expired');
            }
        }
    } catch (e) {
        console.error('[OrbitAuth] Failed to send orbit:session-expired to renderer:', e.message);
    }
}

/**
 * resetReloginFlag()
 * Called after a successful re-login so refreshTokens() can fire again if needed.
 * Also invalidates the vaultManager cache so next read picks up fresh tokens.
 */
function resetReloginFlag() {
    _needsRelogin = false;
    try {
        const { invalidateCache } = require('./vaultManager.cjs');
        invalidateCache();
    } catch (_) {}
}

module.exports = { loginWithGoogle, cancelLogin, getTokens, logout, refreshTokens, resetReloginFlag, rehydrateFromWorker, silentRefresh };
