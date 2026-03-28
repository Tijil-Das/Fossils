/**
 * db.cjs — Per-account SQLite-backed chat history storage.
 *
 * Tables:
 *   sessions  — metadata (id, title, model, timestamps, token_count, context_window)
 *   messages  — one row per turn (role, text, sequence order)
 *   assets    — inline media per turn (mime_type, path on disk)
 *
 * DB and assets live under  {userData}/Data/{accountName}/  so each Orbit
 * account has completely separate chat history.
 */

'use strict';

const path = require('path');
const fs = require('fs');

let _db = null;
let _dbAccountName = null;          // track which account the open DB belongs to
let _getAccount = () => 'Account 1';

/** Called from main.cjs → app.whenReady. */
function init(getAccountFn) { _getAccount = getAccountFn; }

function _accountDataDir(accountName) {
    const { app } = require('electron');
    return path.join(app.getPath('userData'), 'Data', accountName);
}

function getDb() {
    const accountName = _getAccount();
    // Re-open the DB if the account changed (happens after account switch + reload)
    if (_db && _dbAccountName === accountName) return _db;
    if (_db) { try { _db.close(); } catch { } _db = null; }

    const { app } = require('electron');
    const dataDir = _accountDataDir(accountName);
    fs.mkdirSync(dataDir, { recursive: true });

    const dbPath = path.join(dataDir, 'chat-history.db');

    // One-time path migration: copy global DB to the account folder
    const oldPath = path.join(app.getPath('userData'), 'chat-history.db');
    if (!fs.existsSync(dbPath) && fs.existsSync(oldPath)) {
        try { fs.copyFileSync(oldPath, dbPath); console.log('[DB] Migrated global DB for', accountName); } catch { }
    }

    const Database = require('better-sqlite3');
    _db = new Database(dbPath);
    _dbAccountName = accountName;
    _db.pragma('journal_mode = WAL');
    _db.pragma('foreign_keys = ON');
    _initSchema();
    return _db;
}

function _initSchema() {
    _db.exec(`
        CREATE TABLE IF NOT EXISTS sessions (
            id              TEXT PRIMARY KEY,
            title           TEXT NOT NULL DEFAULT 'Untitled',
            model           TEXT NOT NULL DEFAULT '',
            provider        TEXT NOT NULL DEFAULT 'gemini',
            created_at      TEXT NOT NULL,
            updated_at      TEXT NOT NULL,
            message_count   INTEGER NOT NULL DEFAULT 0,
            token_count     INTEGER NOT NULL DEFAULT 0,
            context_window  INTEGER NOT NULL DEFAULT 1000000,
            is_pinned       INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS messages (
            id          TEXT PRIMARY KEY,
            session_id  TEXT NOT NULL,
            sequence    INTEGER NOT NULL,
            role        TEXT NOT NULL,
            text        TEXT NOT NULL DEFAULT '',
            created_at  TEXT NOT NULL,
            FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS assets (
            id          TEXT PRIMARY KEY,
            message_id  TEXT NOT NULL,
            sequence    INTEGER NOT NULL,
            mime_type   TEXT NOT NULL,
            file_path   TEXT NOT NULL,
            size_bytes  INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_msg_session  ON messages(session_id, sequence);
        CREATE INDEX IF NOT EXISTS idx_asset_msg    ON assets(message_id, sequence);
        CREATE INDEX IF NOT EXISTS idx_sess_updated ON sessions(updated_at DESC);
    `);
    
    // One-time schema migrations for columns added after initial release
    try {
        const tableInfo = _db.prepare("PRAGMA table_info(sessions)").all();
        if (!tableInfo.some(col => col.name === 'provider')) {
            _db.exec("ALTER TABLE sessions ADD COLUMN provider TEXT NOT NULL DEFAULT 'gemini'");
            console.log('[DB] Migrated sessions table to include provider column');
        }
        if (!tableInfo.some(col => col.name === 'context_summary')) {
            _db.exec('ALTER TABLE sessions ADD COLUMN context_summary TEXT');
            console.log('[DB] Migrated sessions table to include context_summary column');
        }
        if (!tableInfo.some(col => col.name === 'context_summary_cutoff')) {
            _db.exec('ALTER TABLE sessions ADD COLUMN context_summary_cutoff INTEGER');
            console.log('[DB] Migrated sessions table to include context_summary_cutoff column');
        }
    } catch (e) { console.warn('[DB] Schema migration failed', e.message); }

    try {
        const msgTableInfo = _db.prepare("PRAGMA table_info(messages)").all();
        if (!msgTableInfo.some(col => col.name === 'sources')) {
            _db.exec("ALTER TABLE messages ADD COLUMN sources TEXT");
            console.log('[DB] Migrated messages table to include sources column');
        }
    } catch (e) { console.warn('[DB] Messages schema migration failed', e.message); }

    try {
        const tableInfo = _db.prepare("PRAGMA table_info(sessions)").all();
        if (!tableInfo.some(col => col.name === 'is_pinned')) {
            _db.exec('ALTER TABLE sessions ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0');
            console.log('[DB] Migrated sessions table to include is_pinned column');
        }
    } catch (e) { console.warn('[DB] is_pinned schema migration failed', e.message); }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function _uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function _assetDir(sessionId) {
    const accountName = _getAccount();
    const { app } = require('electron');
    return path.join(app.getPath('userData'), 'Data', accountName, 'chat-assets', sessionId);
}

function _saveAssetFile(sessionId, messageId, seq, mimeType, base64Data) {
    const dir = _assetDir(sessionId);
    fs.mkdirSync(dir, { recursive: true });
    const ext = (mimeType.split('/')[1] || 'bin').split(';')[0];
    const filename = `${messageId}_${seq}.${ext}`;
    const fullPath = path.join(dir, filename);
    const buf = Buffer.from(base64Data, 'base64');
    fs.writeFileSync(fullPath, buf);
    return { relPath: path.join(sessionId, filename), bytes: buf.length };
}

function _readAssetBase64(relPath) {
    try {
        const accountName = _getAccount();
        const { app } = require('electron');
        const full = path.join(app.getPath('userData'), 'Data', accountName, 'chat-assets', relPath);
        if (!fs.existsSync(full)) return null;
        return fs.readFileSync(full).toString('base64');
    } catch { return null; }
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Upsert a session and fully replace its messages+assets.
 * history: Gemini API format  [{ role, parts: [{text}|{inline_data}] }, ...]
 */
function saveSession({ id, title, model, provider, createdAt, updatedAt, tokenCount, messageCount, contextWindow }, history) {
    const d = getDb();

    d.prepare(`
        INSERT INTO sessions (id, title, model, provider, created_at, updated_at, message_count, token_count, context_window)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            title=excluded.title, model=excluded.model, provider=excluded.provider, updated_at=excluded.updated_at,
            message_count=excluded.message_count, token_count=excluded.token_count,
            context_window=excluded.context_window
    `).run(id, title, model, provider || 'gemini', createdAt, updatedAt, messageCount || 0, tokenCount || 0, contextWindow || 1000000);

    // Full replace of messages
    d.prepare('DELETE FROM messages WHERE session_id = ?').run(id);

    const insMsg = d.prepare('INSERT INTO messages (id, session_id, sequence, role, text, sources, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const insAsset = d.prepare('INSERT INTO assets   (id, message_id, sequence, mime_type, file_path, size_bytes) VALUES (?, ?, ?, ?, ?, ?)');
    const now = new Date().toISOString();

    d.transaction(() => {
        (history || []).forEach((msg, seq) => {
            const msgId = _uid();
            const text = msg.parts?.find(p => p.text !== undefined)?.text || '';
            const sourcesJson = (msg.sources && msg.sources.length) ? JSON.stringify(msg.sources) : null;
            insMsg.run(msgId, id, seq, msg.role, text, sourcesJson, now);

            let assetSeq = 0;
            for (const part of (msg.parts || [])) {
                if (part.inline_data) {
                    const { relPath, bytes } = _saveAssetFile(id, msgId, assetSeq, part.inline_data.mime_type, part.inline_data.data);
                    insAsset.run(_uid(), msgId, assetSeq, part.inline_data.mime_type, relPath, bytes);
                    assetSeq++;
                }
            }
        });
    })();
}

/**
 * Load a session. Returns { session, history } or null if not found.
 * history entries: Gemini API format with inline_data populated from disk.
 */
function loadSession(sessionId) {
    const d = getDb();
    const session = d.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
    if (!session) return null;

    const messages = d.prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY sequence').all(sessionId);
    const allAssets = d.prepare(`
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
            const data = _readAssetBase64(a.file_path);
            if (data) parts.push({ inline_data: { mime_type: a.mime_type, data } });
        }
        let sources = [];
        if (msg.sources) {
            try { sources = JSON.parse(msg.sources); } catch (_) { }
        }
        return { role: msg.role, parts, sources };
    });

    return { session, history };
}

/** Returns session metadata (no history/assets) for the sidebar list. */
function listSessions() {
    return getDb()
        .prepare(`
            SELECT s.id, s.title, s.model, s.created_at, s.updated_at, s.message_count, s.token_count, s.is_pinned,
                   (SELECT text FROM messages WHERE session_id = s.id AND role = 'user' ORDER BY sequence DESC LIMIT 1) as last_user_message
            FROM sessions s
            ORDER BY s.is_pinned DESC, s.updated_at DESC LIMIT 200
        `)
        .all();
}

/** Delete a session (cascade removes messages+assets rows) and its asset folder. */
function deleteSession(sessionId) {
    getDb().prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    try {
        const dir = _assetDir(sessionId);
        if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) { console.warn('[DB] Asset folder delete failed:', e.message); }
}

function renameSession(sessionId, title) {
    getDb().prepare("UPDATE sessions SET title = ? WHERE id = ?").run(title.slice(0, 80), sessionId);
}

function updateSessionTokens(sessionId, tokenCount) {
    getDb().prepare('UPDATE sessions SET token_count = ? WHERE id = ?').run(tokenCount, sessionId);
}

function pinSession(sessionId, isPinned) {
    getDb().prepare('UPDATE sessions SET is_pinned = ? WHERE id = ?').run(isPinned ? 1 : 0, sessionId);
}

/** Returns the stored context summary string for a session, or null if none. */
function getSessionSummary(sessionId) {
    const row = getDb().prepare('SELECT context_summary FROM sessions WHERE id = ?').get(sessionId);
    return row?.context_summary || null;
}

/** Persists a generated context summary for a session. */
function saveSessionSummary(sessionId, summary) {
    getDb().prepare('UPDATE sessions SET context_summary = ? WHERE id = ?').run(summary || null, sessionId);
}

/** Returns the message-history index up to which the stored summary covers. */
function getSummaryCutoff(sessionId) {
    const row = getDb().prepare('SELECT context_summary_cutoff FROM sessions WHERE id = ?').get(sessionId);
    return row?.context_summary_cutoff ?? null;
}

/** Persists the history index that the stored summary covers up to. */
function saveSummaryCutoff(sessionId, index) {
    getDb().prepare('UPDATE sessions SET context_summary_cutoff = ? WHERE id = ?').run(
        index === null || index === undefined ? null : index,
        sessionId
    );
}

/**
 * One-time migration from electron-store JSON sessions to SQLite.
 * Returns the number of sessions migrated.
 */
function migrateFromStore(storeSessions) {
    if (!storeSessions?.length) return 0;
    const d = getDb();
    const existing = new Set(d.prepare('SELECT id FROM sessions').all().map(r => r.id));
    let count = 0;
    for (const s of storeSessions) {
        if (existing.has(s.id)) continue;
        try {
            saveSession({
                id: s.id,
                title: s.title || 'Migrated chat',
                model: s.model || 'gemini-2.5-flash',
                provider: s.provider || 'gemini',
                createdAt: s.createdAt || new Date().toISOString(),
                updatedAt: s.updatedAt || new Date().toISOString(),
                tokenCount: s.tokenCount || 0,
                messageCount: s.messageCount || 0,
                contextWindow: 1000000,
            }, s.history || []);
            count++;
        } catch (e) { console.warn('[DB] Migration failed for', s.id, e.message); }
    }
    console.log(`[DB] Migrated ${count} sessions from electron-store.`);
    return count;
}

function closeDb() {
    if (_db) {
        try {
            _db.pragma('wal_checkpoint(TRUNCATE)');
            _db.close();
            console.log('[DB] Closed connection safely for backup/restore');
        } catch (e) {
            console.warn('[DB] Failed to close DB:', e.message);
        }
        _db = null;
    }
}

module.exports = { init, saveSession, loadSession, listSessions, deleteSession, renameSession, updateSessionTokens, getSessionSummary, saveSessionSummary, getSummaryCutoff, saveSummaryCutoff, migrateFromStore, pinSession, closeDb };
