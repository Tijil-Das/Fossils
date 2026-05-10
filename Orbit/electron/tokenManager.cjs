'use strict';

/**
 * tokenManager.cjs
 *
 * Owns the full lifecycle of Turso auth tokens AND Nostr identity keys:
 *   1. Call the Cloudflare Worker with the Supabase JWT
 *      → receive 5 Turso tokens + { nostr: { privateKeyHex, publicKeyHex } }
 *   2. Encrypt each value with Electron safeStorage (Windows DPAPI)
 *   3. Persist encrypted blobs + 24-hr expiry timestamp to disk
 *   4. On every DB call: decrypt the relevant token in-scope → create client
 *      → query → token goes out of scope immediately
 *   5. Nostr keys: decrypted in-scope only via getDecryptedNostrKeys()
 *   6. On app launch: check expiry → re-hit Worker if expired
 *
 * DB token keys:
 *   'devices' | 'feed' | 'sf' | 'thumbnails' | 'main'
 *
 * No secrets are baked into the binary — all key material is derived
 * server-side by the Worker using a secret salt stored in Cloudflare.
 */

const fs   = require('fs');
const path = require('path');

const WORKER_URL    = 'https://orbit-token-minter.mttd01081992.workers.dev';
const TOKEN_FILE    = 'orbit-tokens.enc.json';
const TOKEN_TTL_MS  = 24 * 60 * 60 * 1000; // 24 hours
const DB_KEYS       = ['devices', 'feed', 'sf', 'thumbnails', 'main'];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function _tokenFilePath() {
    const { app } = require('electron');
    return path.join(app.getPath('userData'), TOKEN_FILE);
}

function _readFile() {
    try {
        const p = _tokenFilePath();
        if (!fs.existsSync(p)) return null;
        return JSON.parse(fs.readFileSync(p, 'utf-8'));
    } catch (e) {
        console.warn('[TokenManager] Failed to read token file:', e.message);
        return null;
    }
}

function _writeFile(data) {
    try {
        fs.writeFileSync(_tokenFilePath(), JSON.stringify(data, null, 2), 'utf-8');
    } catch (e) {
        console.error('[TokenManager] Failed to write token file:', e.message);
        throw e;
    }
}

function _safeStorage() {
    const { safeStorage } = require('electron');
    if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('[TokenManager] safeStorage encryption is not available on this system.');
    }
    return safeStorage;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * POST the Supabase JWT to the Worker, receive 5 Turso tokens,
 * encrypt each with safeStorage, and persist to disk with a 24-hr expiry.
 *
 * @param {string} jwt  The Supabase access_token from the current session.
 * @returns {Promise<void>}
 */
async function mintAndStoreTokens(jwt) {
    console.log('[TokenManager] Calling Worker to mint Turso tokens...');
    console.log('[DEBUG-TokenManager] JWT value is:', jwt);
    
    const headers = {
        'Authorization': `Bearer ${jwt}`,
        'Content-Type': 'application/json',
    };
    console.log('[DEBUG-TokenManager] Request headers:', headers);

    const resp = await fetch(WORKER_URL, {
        method: 'POST',
        headers: headers,
    });

    if (!resp.ok) {
        const text = await resp.text();
        throw new Error(`[TokenManager] Worker responded ${resp.status}: ${text}`);
    }

    // Expected response: { devices, feed, sf, thumbnails, main, nostr: { privateKeyHex, publicKeyHex } }
    const body = await resp.json();

    const ss = _safeStorage();
    const encrypted = {};

    // Encrypt the 5 Turso DB tokens
    for (const key of DB_KEYS) {
        if (!body[key]) {
            throw new Error(`[TokenManager] Worker response is missing token for key: "${key}"`);
        }
        encrypted[key] = ss.encryptString(body[key]).toString('base64');
    }

    // Encrypt the Nostr identity keys (derived server-side — no salt in binary)
    if (!body.nostr?.privateKeyHex || !body.nostr?.publicKeyHex) {
        throw new Error('[TokenManager] Worker response is missing nostr keys.');
    }
    const { getPublicKey } = await import('nostr-tools');
    const encryptedNostr = {
        privateKeyHex: ss.encryptString(body.nostr.privateKeyHex).toString('base64'),
        publicKeyHex:  ss.encryptString(getPublicKey(Buffer.from(body.nostr.privateKeyHex, 'hex'))).toString('base64'),
    };

    let encryptedSalt = null;
    if (body.salt) {
        encryptedSalt = ss.encryptString(body.salt).toString('base64');
    }

    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS).toISOString();
    _writeFile({ expiresAt, tokens: encrypted, nostr: encryptedNostr, salt: encryptedSalt });

    console.log(`[TokenManager] ✓ All 5 Turso tokens + Nostr keys minted and encrypted. Expire at: ${expiresAt}`);
}

/**
 * Decrypt a single Turso token in-scope. The plaintext string is returned
 * to the caller; it should be consumed immediately and not stored.
 *
 * @param {'devices'|'feed'|'sf'|'thumbnails'|'main'} key
 * @returns {string|null}  Plaintext token, or null if unavailable.
 */
function getDecryptedToken(key) {
    const file = _readFile();
    if (!file?.tokens?.[key]) {
        console.warn(`[TokenManager] No encrypted token found for key: "${key}"`);
        return null;
    }
    try {
        const ss = _safeStorage();
        const buf = Buffer.from(file.tokens[key], 'base64');
        return ss.decryptString(buf);
    } catch (e) {
        console.error(`[TokenManager] Failed to decrypt token for key "${key}":`, e.message);
        return null;
    }
}

/**
 * Decrypt the Nostr identity keys for the current user.
 * Returns { privateKeyHex, publicKeyHex } in-scope only — never store the result.
 *
 * @returns {{ privateKeyHex: string, publicKeyHex: string } | null}
 */
function getDecryptedNostrKeys() {
    const file = _readFile();
    if (!file?.nostr?.privateKeyHex || !file?.nostr?.publicKeyHex) {
        console.warn('[TokenManager] No encrypted Nostr keys found in token file.');
        return null;
    }
    try {
        const ss = _safeStorage();
        return {
            privateKeyHex: ss.decryptString(Buffer.from(file.nostr.privateKeyHex, 'base64')),
            publicKeyHex:  ss.decryptString(Buffer.from(file.nostr.publicKeyHex,  'base64')),
        };
    } catch (e) {
        console.error('[TokenManager] Failed to decrypt Nostr keys:', e.message);
        return null;
    }
}

/**
 * Returns the decrypted ORBIT_NOSTR_SALT securely.
 * @returns {string | null}
 */
function getDecryptedNostrSalt() {
    const file = _readFile();
    if (!file?.salt) return null;
    try {
        return _safeStorage().decryptString(Buffer.from(file.salt, 'base64'));
    } catch (e) {
        console.error('[TokenManager] Failed to decrypt Nostr salt:', e.message);
        return null;
    }
}

/**
 * Returns true if the token file exists and none of the tokens are expired.
 */
function tokensAreValid() {
    const file = _readFile();
    if (!file?.expiresAt || !file?.tokens || !file?.nostr) return false;
    return Date.now() < new Date(file.expiresAt).getTime();
}

/**
 * Waits for a token to become available, polling every 200ms.
 * Covers the 1-2 second gap between first sign-in and Worker minting completing,
 * as well as the background refresh on app launch if tokens are expired.
 * Throws a hard error after timeoutMs if valid tokens are still unavailable.
 * Never falls back to Credentials.env or any plain-text source.
 *
 * @param {'devices'|'feed'|'sf'|'thumbnails'|'main'} key
 * @param {number} [timeoutMs=10000]
 * @returns {Promise<string>} Decrypted token string
 */
async function waitForToken(key, timeoutMs = 10000) {
    const interval = 200;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (tokensAreValid()) {
            const token = getDecryptedToken(key);
            if (token) return token;
        }
        await new Promise(r => setTimeout(r, interval));
    }
    throw new Error(
        `[TokenManager] Token for "${key}" unavailable or expired after ${timeoutMs}ms. ` +
        `Sign in first so the Worker can mint tokens.`
    );
}

/**
 * Called once on every app launch.
 *
 * If the token file is missing → do nothing (tokens are minted after sign-in).
 * If the token file is expired → fetch a fresh Supabase session from the
 * main-process Supabase client and re-hit the Worker.
 *
 * @param {import('@supabase/supabase-js').SupabaseClient} supabaseClient
 *   The main-process supabaseMain client (already authenticated via stored session).
 */
async function checkAndRefreshOnLaunch(supabaseClient) {
    const file = _readFile();

    if (!file?.expiresAt) {
        console.log('[TokenManager] No token file on disk — tokens will be minted after next sign-in.');
        return;
    }

    if (tokensAreValid()) {
        const remaining = Math.round((new Date(file.expiresAt).getTime() - Date.now()) / 1000 / 60);
        console.log(`[TokenManager] Tokens valid — ${remaining} min remaining. Skipping refresh.`);
        return;
    }

    console.log('[TokenManager] Tokens expired. Attempting silent refresh via stored Supabase session...');

    try {
        const { data: { session }, error } = await supabaseClient.auth.getSession();
        if (error || !session?.access_token) {
            console.warn('[TokenManager] No active Supabase session. Tokens will refresh after next sign-in.');
            return;
        }
        await mintAndStoreTokens(session.access_token);
    } catch (e) {
        console.error('[TokenManager] Silent token refresh failed:', e.message);
        // Non-fatal: app continues, DB calls will warn about missing tokens.
    }
}

module.exports = {
    WORKER_URL,
    mintAndStoreTokens,
    getDecryptedToken,
    getDecryptedNostrKeys,
    getDecryptedNostrSalt,
    waitForToken,
    tokensAreValid,
    checkAndRefreshOnLaunch,
};
