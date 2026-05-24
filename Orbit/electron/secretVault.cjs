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
 * Exports ONLY: saveSecret, loadSecret, hasSecret
 * Decrypted values are returned as strings and must be zeroed by the caller.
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

module.exports = { saveSecret, loadSecret, hasSecret };
