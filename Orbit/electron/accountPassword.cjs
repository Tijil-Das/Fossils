'use strict';
/**
 * accountPassword.cjs — Optional per-account password system.
 *
 * Passwords are hashed with bcrypt (12 rounds) before being stored in the
 * OS credential vault (keytar, same backend as API keys). The raw password
 * is never persisted anywhere.
 *
 * Slot format: SERVICE='OrbitPassword'  ACCOUNT='password::{accountId}'
 * All callers pass the PERMANENT account UUID (not the display name).
 */

const keytar = require('keytar');
const bcrypt = require('bcryptjs');

const SERVICE = 'OrbitPassword';
const SALT_ROUNDS = 12;

function _slot(name) { return `password::${name}`; }

/**
 * Set (or replace) the password for an account.
 * If the account already has a password, currentPassword must match.
 */
async function setPassword(accountName, newPassword, currentPassword = null) {
    if (!newPassword || newPassword.length < 1)
        return { success: false, error: 'Password cannot be empty' };

    // If there is an existing password, verify currentPassword first
    const existing = await keytar.getPassword(SERVICE, _slot(accountName));
    if (existing) {
        if (!currentPassword) return { success: false, error: 'Current password required' };
        const match = await bcrypt.compare(currentPassword, existing);
        if (!match) return { success: false, error: 'Current password is incorrect' };
    }

    const hash = await bcrypt.hash(newPassword, SALT_ROUNDS);
    try { await keytar.deletePassword(SERVICE, _slot(accountName)); } catch (e) {}
    await keytar.setPassword(SERVICE, _slot(accountName), hash);
    return { success: true };
}

/** Verify a raw password against the stored hash. Returns boolean. */
async function verifyPassword(accountName, rawPassword) {
    try {
        const hash = await keytar.getPassword(SERVICE, _slot(accountName));
        if (!hash) return false;
        return bcrypt.compare(rawPassword, hash);
    } catch { return false; }
}

/** Returns true if the account has a password set. */
async function hasPassword(accountName) {
    try {
        const h = await keytar.getPassword(SERVICE, _slot(accountName));
        return !!h;
    } catch { return false; }
}

/**
 * Remove the password. Requires the current password for confirmation.
 */
async function removePassword(accountName, currentPassword) {
    const ok = await verifyPassword(accountName, currentPassword);
    if (!ok) return { success: false, error: 'Incorrect password' };
    try {
        let d = true;
        while (d) { try { d = await keytar.deletePassword(SERVICE, _slot(accountName)); } catch (e) { d = false; } }
        return { success: true };
    } catch (e) { return { success: false, error: e.message }; }
}

/**
 * Purge ALL keytar password entries that don't belong to a known account.
 * @param {string[]} knownIds - list of PERMANENT account UUIDs that currently exist
 */
async function purgeOrphanedPasswords(knownIds = []) {
    try {
        // keytar.findCredentials returns ALL entries stored under the service
        const allCreds = await keytar.findCredentials(SERVICE);
        if (!allCreds || allCreds.length === 0) return;

        const knownSet = new Set(knownIds);

        for (const cred of allCreds) {
            // cred.account is e.g. "password::{uuid}"
            const accountId = cred.account.replace(/^password::/, '');
            if (!knownSet.has(accountId)) {
                let d = true;
                while (d) { try { d = await keytar.deletePassword(SERVICE, cred.account); } catch (e) { d = false; } }
                console.log(`[AccountPassword] Purged orphaned password for ID: "${accountId}"`);
            }
        }
    } catch (e) {
        console.warn('[AccountPassword] Failed to purge orphaned passwords:', e.message);
    }
}

module.exports = { setPassword, verifyPassword, hasPassword, removePassword, purgeOrphanedPasswords };
