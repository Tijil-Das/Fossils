'use strict';
/**
 * crossAccountChat.cjs — Cross-account chat inclusion system.
 *
 * Allows the current account to view/use chat sessions from other accounts.
 * Password-protected accounts require password verification once; the unlock
 * persists in-memory (keyed by account name) and is compared against the
 * bcrypt hash in the OS vault — so if the target account changes their
 * password, access is automatically revoked on the next access.
 *
 * Cross-account preferences are persisted per account in:
 *   {userData}/Data/{currentAccount}/cross-account-chat-prefs.json
 */

const path = require('path');
const fs = require('fs');
const { app } = require('electron');
const Database = require('better-sqlite3');

// ── Injected getters (set via init) ──────────────────────────────────────────
let _getAccount = () => 'Account 1';
let _getAccountId = (name) => name;
let _accPwd = null;

function init(getAccountFn, getAccountIdFn, accPwdModule) {
    _getAccount = getAccountFn;
    _getAccountId = getAccountIdFn;
    _accPwd = accPwdModule;
}

// ── In-memory unlock store ────────────────────────────────────────────────────
// { [accountName]: { accountId: string, pwdHashSnapshot: string|null } }
// null pwdHashSnapshot means the account had no password when unlocked.
const _unlocked = {};

// ── Preferences ───────────────────────────────────────────────────────────────

function _prefsPath(accountName) {
    return path.join(app.getPath('userData'), 'Data', accountName, 'cross-account-chat-prefs.json');
}

/**
 * Load cross-account chat prefs for the given account.
 * Returns: { includedAccounts: [{ accountName, accountId }] }
 */
function getPrefs(accountName) {
    try {
        const p = _prefsPath(accountName);
        if (!fs.existsSync(p)) return { includedAccounts: [] };
        const raw = fs.readFileSync(p, 'utf8');
        return JSON.parse(raw);
    } catch {
        return { includedAccounts: [] };
    }
}

/**
 * Save cross-account chat prefs for the given account.
 */
function setPrefs(accountName, prefs) {
    try {
        const p = _prefsPath(accountName);
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, JSON.stringify(prefs, null, 2), 'utf8');
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
}

// ── Account discovery ─────────────────────────────────────────────────────────

/**
 * Returns all accounts (excluding current) that have a chat-history.db.
 * Each entry: { accountName, hasPassword }
 */
async function listAccountsWithChats(knownAccounts, currentAccount) {
    const results = [];
    for (const name of knownAccounts) {
        if (name === currentAccount) continue;
        const dbPath = path.join(app.getPath('userData'), 'Data', name, 'chat-history.db');
        if (!fs.existsSync(dbPath)) continue;

        // Check if it actually has sessions
        let hasSessions = false;
        try {
            const tempDb = new Database(dbPath, { readonly: true, fileMustExist: true });
            const row = tempDb.prepare('SELECT COUNT(*) as cnt FROM sessions').get();
            hasSessions = (row?.cnt || 0) > 0;
            tempDb.close();
        } catch { hasSessions = false; }

        if (!hasSessions) continue;

        const id = _getAccountId(name);
        const hasPassword = await _accPwd.hasPassword(id);
        results.push({ accountName: name, hasPassword });
    }
    return results;
}

// ── Unlock / Lock ─────────────────────────────────────────────────────────────

/**
 * Verify password and store in-memory unlock for the target account.
 * For accounts without a password, no password needed.
 * Returns { success, error? }
 */
async function unlockAccount(targetAccountName, password = null) {
    const id = _getAccountId(targetAccountName);
    const hasPwd = await _accPwd.hasPassword(id);

    if (hasPwd) {
        if (!password) return { success: false, error: 'Password required' };
        const ok = await _accPwd.verifyPassword(id, password);
        if (!ok) return { success: false, error: 'Incorrect password' };

        // Store the current hash snapshot so we can detect if password changes later
        const keytar = require('keytar');
        const hash = await keytar.getPassword('OrbitPassword', `password::${id}`);
        _unlocked[targetAccountName] = { accountId: id, pwdHashSnapshot: hash };
    } else {
        // No password — just mark as unlocked with no hash
        _unlocked[targetAccountName] = { accountId: id, pwdHashSnapshot: null };
    }

    return { success: true };
}

/**
 * Check if the target account is currently unlocked AND the password hasn't changed.
 * Returns: 'unlocked' | 'locked' | 'password_changed'
 */
async function checkUnlockStatus(targetAccountName) {
    const entry = _unlocked[targetAccountName];
    if (!entry) return 'locked';

    const id = _getAccountId(targetAccountName);
    const hasPwd = await _accPwd.hasPassword(id);

    if (!hasPwd) {
        // No password on target — always accessible
        return 'unlocked';
    }

    // Compare current vault hash against snapshot
    const keytar = require('keytar');
    const currentHash = await keytar.getPassword('OrbitPassword', `password::${id}`);

    if (currentHash !== entry.pwdHashSnapshot) {
        // Password changed — revoke access
        delete _unlocked[targetAccountName];
        return 'password_changed';
    }

    return 'unlocked';
}

/**
 * Explicitly revoke in-memory unlock for an account.
 */
function revokeUnlock(targetAccountName) {
    delete _unlocked[targetAccountName];
}

// ── Per-account DB access ─────────────────────────────────────────────────────

// Cache open read-write DB handles to avoid re-opening repeatedly
const _dbCache = {};

function _getTargetDb(targetAccountName) {
    if (_dbCache[targetAccountName]) return _dbCache[targetAccountName];

    const dbPath = path.join(app.getPath('userData'), 'Data', targetAccountName, 'chat-history.db');
    if (!fs.existsSync(dbPath)) return null;

    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    _dbCache[targetAccountName] = db;
    return db;
}

// Close cached DB handles when account data changes
function closeDbForAccount(accountName) {
    if (_dbCache[accountName]) {
        try { _dbCache[accountName].close(); } catch { }
        delete _dbCache[accountName];
    }
}

/**
 * List sessions for a target account's DB.
 * Returns array of session metadata, or null if DB not found.
 */
function listSessionsForAccount(targetAccountName) {
    const db = _getTargetDb(targetAccountName);
    if (!db) return null;

    return db
        .prepare('SELECT id, title, model, created_at, updated_at, message_count, token_count FROM sessions ORDER BY updated_at DESC LIMIT 200')
        .all()
        .map(s => ({
            id: s.id, title: s.title, model: s.model,
            createdAt: s.created_at, updatedAt: s.updated_at,
            messageCount: s.message_count, tokenCount: s.token_count,
            ownerAccount: targetAccountName,
        }));
}

/**
 * Load a specific session from a target account's DB.
 * Returns { session, history } or null.
 */
function loadSessionForAccount(targetAccountName, sessionId) {
    const db = _getTargetDb(targetAccountName);
    if (!db) return null;

    const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
    if (!session) return null;

    const messages = db.prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY sequence').all(sessionId);
    const allAssets = db.prepare(`
        SELECT a.* FROM assets a
        JOIN messages m ON a.message_id = m.id
        WHERE m.session_id = ?
        ORDER BY m.sequence, a.sequence
    `).all(sessionId);

    const assetsByMsg = {};
    for (const a of allAssets) {
        (assetsByMsg[a.message_id] = assetsByMsg[a.message_id] || []).push(a);
    }

    const history = messages.map(msg => {
        const parts = [];
        if (msg.text) parts.push({ text: msg.text });
        for (const a of (assetsByMsg[msg.id] || [])) {
            // Read asset from target account's folder
            try {
                const fullPath = path.join(app.getPath('userData'), 'Data', targetAccountName, 'chat-assets', a.file_path);
                if (fs.existsSync(fullPath)) {
                    const data = fs.readFileSync(fullPath).toString('base64');
                    parts.push({ inline_data: { mime_type: a.mime_type, data } });
                }
            } catch { /* skip unreadable assets */ }
        }
        let sources = [];
        if (msg.sources) {
            try { sources = JSON.parse(msg.sources); } catch (_) { }
        }
        return { role: msg.role, parts, sources };
    });

    return { session, history };
}

/**
 * Save (upsert) a session to a target account's DB.
 * This is used when the user continues chatting in a cross-account session.
 */
function saveSessionForAccount(targetAccountName, { id, title, model, createdAt, updatedAt, tokenCount, messageCount, contextWindow }, history) {
    const db = _getTargetDb(targetAccountName);
    if (!db) return false;

    db.prepare(`
        INSERT INTO sessions (id, title, model, created_at, updated_at, message_count, token_count, context_window)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            title=excluded.title, model=excluded.model, updated_at=excluded.updated_at,
            message_count=excluded.message_count, token_count=excluded.token_count,
            context_window=excluded.context_window
    `).run(id, title, model, createdAt, updatedAt, messageCount || 0, tokenCount || 0, contextWindow || 1000000);

    db.prepare('DELETE FROM messages WHERE session_id = ?').run(id);

    const insMsg = db.prepare('INSERT INTO messages (id, session_id, sequence, role, text, sources, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const insAsset = db.prepare('INSERT INTO assets   (id, message_id, sequence, mime_type, file_path, size_bytes) VALUES (?, ?, ?, ?, ?, ?)');
    const now = new Date().toISOString();

    function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

    db.transaction(() => {
        (history || []).forEach((msg, seq) => {
            const msgId = uid();
            const text = msg.parts?.find(p => p.text !== undefined)?.text || '';
            const sourcesJson = (msg.sources && msg.sources.length) ? JSON.stringify(msg.sources) : null;
            insMsg.run(msgId, id, seq, msg.role, text, sourcesJson, now);

            let assetSeq = 0;
            for (const part of (msg.parts || [])) {
                if (part.inline_data) {
                    try {
                        const assetDir = path.join(app.getPath('userData'), 'Data', targetAccountName, 'chat-assets', id);
                        fs.mkdirSync(assetDir, { recursive: true });
                        const ext = (part.inline_data.mime_type.split('/')[1] || 'bin').split(';')[0];
                        const filename = `${msgId}_${assetSeq}.${ext}`;
                        const fullPath = path.join(assetDir, filename);
                        fs.writeFileSync(fullPath, Buffer.from(part.inline_data.data, 'base64'));
                        const relPath = path.join(id, filename);
                        const bytes = Buffer.byteLength(part.inline_data.data, 'base64');
                        insAsset.run(uid(), msgId, assetSeq, part.inline_data.mime_type, relPath, bytes);
                        assetSeq++;
                    } catch { /* skip failed asset saves */ }
                }
            }
        });
    })();

    return true;
}

/**
 * Delete a session from a target account's DB.
 */
function deleteSessionForAccount(targetAccountName, sessionId) {
    const db = _getTargetDb(targetAccountName);
    if (!db) return false;
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    // Clean up asset folder
    try {
        const dir = path.join(app.getPath('userData'), 'Data', targetAccountName, 'chat-assets', sessionId);
        if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    } catch { }
    return true;
}

/**
 * Rename a session in a target account's DB.
 */
function renameSessionForAccount(targetAccountName, sessionId, newTitle) {
    const db = _getTargetDb(targetAccountName);
    if (!db) return false;
    db.prepare('UPDATE sessions SET title = ? WHERE id = ?').run(newTitle, sessionId);
    return true;
}

module.exports = {
    init,
    getPrefs,
    setPrefs,
    listAccountsWithChats,
    unlockAccount,
    checkUnlockStatus,
    revokeUnlock,
    listSessionsForAccount,
    loadSessionForAccount,
    saveSessionForAccount,
    deleteSessionForAccount,
    renameSessionForAccount,
    closeDbForAccount,
};
