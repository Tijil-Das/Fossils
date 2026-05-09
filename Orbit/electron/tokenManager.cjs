'use strict';

/**
 * tokenManager.cjs
 *
 * Owns the full lifecycle of Turso auth tokens:
 *   1. Call the Cloudflare Worker with the Supabase JWT → receive 5 tokens
 *   2. Encrypt each token with Electron safeStorage (Windows DPAPI)
 *   3. Persist encrypted blobs + 24-hr expiry timestamp to disk
 *   4. On every DB call: decrypt the relevant token in-scope → create client
 *      → query → token goes out of scope immediately
 *   5. On app launch: check expiry → re-hit Worker if expired
 *
 * Token keys (used throughout the codebase):
 *   'devices'    → TURSO_DEVICES_DB  (device registry / P2P discovery)
 *   'feed'       → TURSO_FEED_DB     (resource feed)
 *   'sf'         → TURSO_SF_DB       (social follows)
 *   'thumbnails' → TURSO_THUMBS_DB   (thumbnail blobs)
 *   'main'       → TURSO_MAIN_DB     (publishers / resources)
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

    const resp = await fetch(WORKER_URL, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${jwt}`,
            'Content-Type': 'application/json',
        },
    });

    if (!resp.ok) {
        const text = await resp.text();
        throw new Error(`[TokenManager] Worker responded ${resp.status}: ${text}`);
    }

    // Expected response: { devices, feed, sf, thumbnails, main }
    const body = await resp.json();

    const ss = _safeStorage();
    const encrypted = {};

    for (const key of DB_KEYS) {
        if (!body[key]) {
            throw new Error(`[TokenManager] Worker response is missing token for key: "${key}"`);
        }
        // Encrypt → store as base64 string (safe to put in JSON)
        encrypted[key] = ss.encryptString(body[key]).toString('base64');
    }

    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS).toISOString();
    _writeFile({ expiresAt, tokens: encrypted });

    console.log(`[TokenManager] ✓ All 5 tokens minted and encrypted. Expire at: ${expiresAt}`);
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
 * Returns true if the token file exists and none of the tokens are expired.
 */
function tokensAreValid() {
    const file = _readFile();
    if (!file?.expiresAt || !file?.tokens) return false;
    return Date.now() < new Date(file.expiresAt).getTime();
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

    const expiresAt = new Date(file.expiresAt).getTime();
    const remaining = Math.round((expiresAt - Date.now()) / 1000 / 60);

    if (Date.now() < expiresAt) {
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
    mintAndStoreTokens,
    getDecryptedToken,
    tokensAreValid,
    checkAndRefreshOnLaunch,
};
