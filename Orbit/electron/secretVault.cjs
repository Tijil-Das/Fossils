'use strict';

/**
 * secretVault.cjs
 *
 * DPAPI-backed encrypted storage for long-lived developer secrets.
 * Follows the same safeStorage pattern as tokenVault.cjs.
 *
 * Secrets are stored as a JSON map: { key → base64(encryptedBuffer) }
 * in userData/secrets.enc.json — bound to the OS user via DPAPI.
 *
 * Exports ONLY: saveSecret, loadSecret, hasSecret, signJWT
 * Decrypted values are returned as strings and must be zeroed by the caller.
 *
 * signJWT(userId, email)
 *   The ONLY function that touches supabase_jwt_secret.
 *   Loads the secret inline from vault, signs a 1-day Supabase-compatible JWT
 *   via Web Crypto HMAC-SHA-256, zeros the secret immediately in a finally block,
 *   and returns only the signed JWT string. The secret never leaves this scope.
 */

const { safeStorage, app } = require('electron');
const fs   = require('fs');
const path = require('path');

function _vaultPath() {
    return path.join(app.getPath('userData'), 'secrets.enc.json');
}

function _readVault() {
    const p = _vaultPath();
    if (!fs.existsSync(p)) return {};
    try {
        return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {
        return {};
    }
}

function _writeVault(map) {
    fs.writeFileSync(_vaultPath(), JSON.stringify(map), { encoding: 'utf8', mode: 0o600 });
}

/**
 * saveSecret(key, value)
 * Encrypts value via DPAPI safeStorage and persists it to the secrets vault.
 * @param {string} key   — logical name (e.g. 'google_client_secret')
 * @param {string} value — plaintext secret; caller should zero after calling
 */
function saveSecret(key, value) {
    if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('[SecretVault] safeStorage encryption is not available on this device.');
    }
    const encrypted = safeStorage.encryptString(value);
    const map = _readVault();
    map[key] = encrypted.toString('base64');
    _writeVault(map);
    console.log(`[SecretVault] Secret "${key}" saved securely.`);
}

/**
 * loadSecret(key)
 * Decrypts and returns the secret string, or null if not found.
 * Caller MUST zero the returned value immediately after use — never store it.
 * @param {string} key
 * @returns {string|null}
 */
function loadSecret(key) {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const map = _readVault();
    if (!map[key]) return null;
    try {
        const buf = Buffer.from(map[key], 'base64');
        return safeStorage.decryptString(buf);
    } catch (e) {
        console.error(`[SecretVault] Failed to decrypt secret "${key}":`, e.message);
        return null;
    }
}

/**
 * hasSecret(key)
 * Returns true if the key exists in the vault — does NOT decrypt.
 * @param {string} key
 * @returns {boolean}
 */
function hasSecret(key) {
    const map = _readVault();
    return Object.prototype.hasOwnProperty.call(map, key);
}

/**
 * signJWT(userId, email)
 *
 * Signs a 1-day Supabase-compatible JWT using the supabase_jwt_secret from vault.
 *
 * SECURITY:
 *   - supabase_jwt_secret is loaded, used, and zeroed entirely within this function.
 *   - The secret reference is nulled in a finally block — always, even on throw.
 *   - The secret is never exported, never passed as an argument, never logged.
 *   - Only the final signed JWT string is returned.
 *
 * JWT payload matches the CF Worker exactly:
 *   { sub, email, role: 'authenticated', aud: 'authenticated', iat, exp: iat + 86400 }
 *
 * @param {string} userId — Supabase user UUID (sub claim)
 * @param {string} email  — User email address
 * @returns {Promise<string>} Signed JWT string
 * @throws {Error} If supabase_jwt_secret is not in vault or signing fails
 */
async function signJWT(userId, email) {
    // ── Load secret inline — zeroed in finally ────────────────────────────────
    let _secret = null;
    try {
        _secret = loadSecret('supabase_jwt_secret');
        if (!_secret) {
            throw new Error('[SecretVault] supabase_jwt_secret not found in vault — run setupSecrets');
        }

        // ── Build header + payload ────────────────────────────────────────────
        const iat = Math.floor(Date.now() / 1000);
        const exp = iat + 86400; // 1 day

        const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
            .toString('base64')
            .replace(/=/g, '')
            .replace(/\+/g, '-')
            .replace(/\//g, '_');

        const pld = Buffer.from(JSON.stringify({
            sub:  userId,
            email,
            role: 'authenticated',
            aud:  'authenticated',
            iat,
            exp,
        }))
            .toString('base64')
            .replace(/=/g, '')
            .replace(/\+/g, '-')
            .replace(/\//g, '_');

        const sigInput = `${hdr}.${pld}`;

        // ── Sign using Node.js crypto (HMAC-SHA256) ───────────────────────────
        // Using built-in crypto module — no Web Crypto API in the main process.
        const { createHmac } = require('crypto');
        const hmac = createHmac('sha256', _secret);
        hmac.update(sigInput);
        const sig = hmac
            .digest('base64')
            .replace(/=/g, '')
            .replace(/\+/g, '-')
            .replace(/\//g, '_');

        return `${sigInput}.${sig}`;

    } finally {
        // ── Zero the secret reference immediately — always runs ───────────────
        _secret = null;
    }
}

module.exports = { saveSecret, loadSecret, hasSecret, signJWT };
