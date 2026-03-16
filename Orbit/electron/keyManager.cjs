'use strict';
/**
 * keyManager.cjs — Per-account secure API key storage.
 *
 * Gemini slot format : SERVICE='OrbitStudyAI'  ACCOUNT='gemini-api-key::{accountId}'
 * Legacy Gemini slot : SERVICE='OrbitStudyAI'  ACCOUNT='gemini-api-key'  (auto-migrated on init)
 * Provider slot format: SERVICE='OrbitStudyAI'  ACCOUNT='ai-key::{provider}::{accountId}'
 *   Used for all non-Gemini providers (and optionally for Gemini in the future).
 *
 * The module is initialised with an `getAccountIdFn` that returns the PERMANENT UUID
 * for the active account (set up in main.cjs → app.whenReady).
 */

const keytar = require('keytar');

const SERVICE_NAME = 'OrbitStudyAI';
const LEGACY_SLOT = 'gemini-api-key';

let _getAccount = () => 'default-id';

/** Called once from main.cjs after app is ready. Receives a fn that returns the active account's PERMANENT ID. */
function init(getAccountIdFn) { _getAccount = getAccountIdFn; }

/** Slot key is the account ID (UUID), not the display name. */
function _slot(id) { return `gemini-api-key::${id}`; }
function _activeSlot() { return _slot(_getAccount()); }

// ── Mutex ─────────────────────────────────────────────────────────────────────
let _busy = false;
async function _lock(fn) {
    const deadline = Date.now() + 5000;
    while (_busy) {
        if (Date.now() > deadline) throw new Error('Key op timed out');
        await new Promise(r => setTimeout(r, 20));
    }
    _busy = true;
    try { return await fn(); } finally { _busy = false; }
}

// ── One-time migration from legacy global slot ────────────────────────────────
async function migrateLegacyKey() {
    try {
        const slot = _activeSlot();
        const hasNew = await _lock(() => keytar.getPassword(SERVICE_NAME, slot));
        if (hasNew) return; // already migrated
        const legacy = await _lock(() => keytar.getPassword(SERVICE_NAME, LEGACY_SLOT));
        if (!legacy) return;
        await _lock(async () => {
            try { await keytar.deletePassword(SERVICE_NAME, slot); } catch (e) {}
            await keytar.setPassword(SERVICE_NAME, slot, legacy);
        });
        await _lock(() => keytar.deletePassword(SERVICE_NAME, LEGACY_SLOT));
        console.log('[KeyManager] Migrated legacy API key to', slot);
    } catch (e) { console.warn('[KeyManager] Migration error:', e.message); }
}

// ── Active-account operations (used by geminiChat.cjs) ───────────────────────
async function saveApiKey(key) {
    if (typeof key !== 'string' || !key.trim()) return { success: false, error: 'Invalid key' };
    try {
        await _lock(async () => {
            try { await keytar.deletePassword(SERVICE_NAME, _activeSlot()); } catch (e) {}
            await keytar.setPassword(SERVICE_NAME, _activeSlot(), key.trim());
        });
        return { success: true };
    } catch { return { success: false, error: 'Failed to save key' }; }
}

async function getApiKey() {
    const key = await _lock(() => keytar.getPassword(SERVICE_NAME, _activeSlot()));
    if (!key) {
        const msg = 'No Gemini API key found. Please add your key in Settings → Orbit AI.';
        const err = new Error(msg);
        err.structured = { friendly: msg, raw: msg };
        throw err;
    }
    return key;
}

async function hasApiKey() {
    try {
        const k = await _lock(() => keytar.getPassword(SERVICE_NAME, _activeSlot()));
        return { hasKey: !!k };
    } catch { return { hasKey: false }; }
}

async function deleteApiKey() {
    try {
        await _lock(async () => {
            let d = true;
            while (d) { try { d = await keytar.deletePassword(SERVICE_NAME, _activeSlot()); } catch (e) { d = false; } }
        });
        return { success: true };
    } catch { return { success: false, error: 'Failed to delete key' }; }
}

// ── Cross-account operations (used by main.cjs IPC handlers) ─────────────────

/**
 * Returns all known accounts that have an API key stored.
 * @param {{ name: string, id: string }[]} accountPairs — list from main.cjs (name + permanent ID)
 * Result: [{ accountName, keySuffix }]  keySuffix = last 4 chars (for matching)
 */
async function listAccountsWithKeys(accountPairs) {
    const results = [];
    for (const pair of (accountPairs || [])) {
        // Accept both legacy string[] and new {name, id}[] format
        const id = (typeof pair === 'object' && pair.id) ? pair.id : pair;
        const name = (typeof pair === 'object' && pair.name) ? pair.name : pair;
        const key = await _lock(() => keytar.getPassword(SERVICE_NAME, _slot(id)));
        if (key) results.push({ accountName: name, keySuffix: key.slice(-4) });
    }
    return results;
}

/**
 * Retrieve the raw key for a SPECIFIC account by its permanent ID.
 * Only used after password verification or for same-key detection.
 */
async function getApiKeyForAccount(accountId) {
    try {
        return await _lock(() => keytar.getPassword(SERVICE_NAME, _slot(accountId)));
    } catch { return null; }
}

/**
 * Retrieve the raw provider-specific key for a SPECIFIC account by its permanent ID.
 * Used for cross-account provider key detection (non-Gemini).
 */
async function getProviderKeyForAccount(provider, accountId) {
    try {
        return await _lock(() => keytar.getPassword(SERVICE_NAME, _providerSlot(provider, accountId)));
    } catch { return null; }
}

/** Save a key to a SPECIFIC account's slot by permanent ID. */
async function saveApiKeyForAccount(accountId, key) {
    if (typeof key !== 'string' || !key.trim()) return { success: false };
    try {
        await _lock(async () => {
            try { await keytar.deletePassword(SERVICE_NAME, _slot(accountId)); } catch (e) {}
            await keytar.setPassword(SERVICE_NAME, _slot(accountId), key.trim());
        });
        return { success: true };
    } catch { return { success: false }; }
}

/** Delete the key for a specific account by its permanent ID (called when deleting an account). */
async function deleteApiKeyForAccount(accountId) {
    try {
        await _lock(async () => {
            let d = true;
            while (d) { try { d = await keytar.deletePassword(SERVICE_NAME, _slot(accountId)); } catch (e) { d = false; } }
        });
    } catch { }
}

/**
 * Purge ALL keytar API key entries that don't belong to a known account.
 * @param {string[]} knownIds - list of PERMANENT account IDs that currently exist
 */
async function purgeOrphanedApiKeys(knownIds = []) {
    try {
        const allCreds = await _lock(() => keytar.findCredentials(SERVICE_NAME));
        if (!allCreds || allCreds.length === 0) return;

        const knownSet = new Set(knownIds);

        for (const cred of allCreds) {
            if (cred.account === LEGACY_SLOT) continue; // Let migrateLegacyKey handle this

            if (cred.account.startsWith('gemini-api-key::')) {
                const accountId = cred.account.replace(/^gemini-api-key::/, '');
                if (!knownSet.has(accountId)) {
                    await _lock(async () => {
                        let d = true;
                        while (d) { try { d = await keytar.deletePassword(SERVICE_NAME, cred.account); } catch (e) { d = false; } }
                    });
                    console.log(`[KeyManager] Purged orphaned API key for ID: "${accountId}"`);
                }
            }
        }
    } catch (e) {
        console.warn('[KeyManager] Failed to purge orphaned API keys:', e.message);
    }
}

// ── Provider-aware operations (non-Gemini providers) ─────────────────────────

/** Slot for a specific provider + account. */
function _providerSlot(provider, id) { return `ai-key::${provider}::${id}`; }
function _activeProviderSlot(provider) { return _providerSlot(provider, _getAccount()); }

/**
 * Save an API key for any provider (non-Gemini path).
 * Gemini keys should still use saveApiKey() to preserve existing vault entries.
 */
async function saveProviderKey(provider, key) {
    if (typeof key !== 'string' || !key.trim()) return { success: false, error: 'Invalid key' };
    try {
        await _lock(async () => {
            try { await keytar.deletePassword(SERVICE_NAME, _activeProviderSlot(provider)); } catch (e) {}
            await keytar.setPassword(SERVICE_NAME, _activeProviderSlot(provider), key.trim());
        });
        return { success: true };
    } catch { return { success: false, error: 'Failed to save key' }; }
}

async function getProviderKey(provider) {
    const key = await _lock(() => keytar.getPassword(SERVICE_NAME, _activeProviderSlot(provider)));
    return key || null;
}

async function hasProviderKey(provider) {
    try {
        const k = await _lock(() => keytar.getPassword(SERVICE_NAME, _activeProviderSlot(provider)));
        return { hasKey: !!k };
    } catch { return { hasKey: false }; }
}

async function deleteProviderKey(provider) {
    try {
        await _lock(async () => {
            let d = true;
            while (d) { try { d = await keytar.deletePassword(SERVICE_NAME, _activeProviderSlot(provider)); } catch (e) { d = false; } }
        });
        return { success: true };
    } catch { return { success: false, error: 'Failed to delete key' }; }
}

/** Delete provider key for a specific account by its permanent ID (used when deleting account). */
async function deleteProviderKeyForAccount(provider, accountId) {
    try {
        await _lock(async () => {
            let d = true;
            while (d) { try { d = await keytar.deletePassword(SERVICE_NAME, _providerSlot(provider, accountId)); } catch (e) { d = false; } }
        });
    } catch { }
}

module.exports = {
    SERVICE_NAME, LEGACY_SLOT,
    init, migrateLegacyKey,
    // Gemini-specific (unchanged)
    saveApiKey, getApiKey, hasApiKey, deleteApiKey,
    listAccountsWithKeys, getApiKeyForAccount, getProviderKeyForAccount, saveApiKeyForAccount, deleteApiKeyForAccount,
    purgeOrphanedApiKeys,
    // Provider-agnostic (new)
    saveProviderKey, getProviderKey, hasProviderKey, deleteProviderKey, deleteProviderKeyForAccount,
};
