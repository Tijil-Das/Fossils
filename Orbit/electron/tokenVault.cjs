'use strict';

/**
 * tokenVault.cjs
 *
 * DPAPI-backed encrypted token storage using Electron's safeStorage.
 * Stores all session credentials received from the Cloudflare Worker at login.
 *
 * Stored shape:
 * {
 *   jwt, email, name, supabase_anon_key, supabase_url, nostr_salt,
 *   google_refresh_token,              ← stored to enable silent rehydration
 *   turso_thumbnails: { url, token },
 *   turso_users:      { url, token },
 *   turso_feed:       { url, token },
 *   turso_followers:  { url, token },
 *   turso_devices:    { url, token },
 *   turso_dp:         { url, token },
 * }
 *
 * Exports ONLY: saveTokens, loadTokens, clearTokens
 * Raw token values never leave this module.
 */

const { safeStorage, app } = require('electron');
const fs = require('fs');
const path = require('path');

function _vaultPath() {
    return path.join(app.getPath('userData'), 'tokens.enc');
}

/**
 * saveTokens(tokensObject)
 * Encrypts and writes the tokens object to disk.
 * @param {object} tokensObject — full payload from the CF Worker login response
 */
function saveTokens(tokensObject) {
    if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('[TokenVault] safeStorage encryption is not available on this device.');
    }
    const json      = JSON.stringify(tokensObject);
    const encrypted = safeStorage.encryptString(json);
    fs.writeFileSync(_vaultPath(), encrypted);
    console.log('[TokenVault] Tokens saved securely.');
}

/**
 * loadTokens()
 * Reads and decrypts the stored token file.
 * @returns {object|null} Parsed tokens or null if missing/corrupt.
 */
function loadTokens() {
    const vaultPath = _vaultPath();
    if (!fs.existsSync(vaultPath)) return null;

    try {
        if (!safeStorage.isEncryptionAvailable()) return null;
        const encrypted = fs.readFileSync(vaultPath);
        const json      = safeStorage.decryptString(encrypted);
        return JSON.parse(json);
    } catch (e) {
        console.error('[TokenVault] Failed to decrypt tokens — file may be corrupt:', e.message);
        return null;
    }
}

/**
 * clearTokens()
 * Deletes the encrypted token file. Called on logout.
 */
function clearTokens() {
    const vaultPath = _vaultPath();
    if (fs.existsSync(vaultPath)) {
        fs.unlinkSync(vaultPath);
        console.log('[TokenVault] Tokens cleared.');
    }
}

module.exports = { saveTokens, loadTokens, clearTokens };
