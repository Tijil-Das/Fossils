'use strict';

/**
 * notificationsDb.cjs — Persistent local SQLite store for received file-share notifications.
 *
 * DB location: {userData}/orbit-notifications.db   (global, not per-account)
 *
 * Schema  — notifications table:
 *   id          TEXT  — Firestore docId (primary key)
 *   sender_id   TEXT  — UUID of the sender
 *   sender_name TEXT  — display name of the sender
 *   file_count  INTEGER
 *   file_names  TEXT  — JSON array string  e.g. '["doc.pdf","photo.png"]'
 *   drive_links TEXT  — JSON array string  e.g. '["https://...","https://..."]'
 *   expires_at  TEXT  — ISO-8601 expiry date (nullable)
 *   received_at TEXT  — ISO-8601 when the notification was first received
 *   dismissed   INTEGER  — 0 = unread/active, 1 = dismissed by user
 *   deleted     INTEGER  — 0 = present, 1 = soft-deleted (Drive file gone/expired)
 */

const path = require('path');
const fs   = require('fs');
const { NOTIFICATIONS_LIST_LIMIT } = require('./values.cjs');

let _db = null;

// ── Initialisation ─────────────────────────────────────────────────────────────

function getDb() {
    if (_db) return _db;

    const { app } = require('electron');
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });

    const dbPath = path.join(dir, 'orbit-notifications.db');
    const Database = require('better-sqlite3');
    _db = new Database(dbPath);
    _db.pragma('journal_mode = WAL');
    _db.pragma('foreign_keys = ON');
    _initSchema();
    return _db;
}

function _initSchema() {
    _db.exec(`
        CREATE TABLE IF NOT EXISTS notifications (
            id          TEXT    PRIMARY KEY,
            sender_id   TEXT,
            sender_name TEXT,
            file_count  INTEGER NOT NULL DEFAULT 1,
            file_names  TEXT    NOT NULL DEFAULT '[]',
            drive_links TEXT    NOT NULL DEFAULT '[]',
            expires_at  TEXT,
            received_at TEXT    NOT NULL,
            dismissed   INTEGER NOT NULL DEFAULT 0,
            pinned      INTEGER NOT NULL DEFAULT 0,
            read        INTEGER NOT NULL DEFAULT 0,
            deleted     INTEGER NOT NULL DEFAULT 0
        );

        CREATE INDEX IF NOT EXISTS idx_notif_dismissed ON notifications(dismissed);
        CREATE INDEX IF NOT EXISTS idx_notif_deleted   ON notifications(deleted);
        CREATE INDEX IF NOT EXISTS idx_notif_received  ON notifications(received_at DESC);
    `);

    // Schema migrations (safe to run on older DBs)
    _migrate();
}

function _migrate() {
    try {
        const cols = _db.prepare("PRAGMA table_info(notifications)").all().map(c => c.name);
        if (!cols.includes('deleted')) {
            _db.exec("ALTER TABLE notifications ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0");
            console.log('[NotificationsDB] Migrated: added `deleted` column.');
        }
        if (!cols.includes('pinned')) {
            _db.exec("ALTER TABLE notifications ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0");
            console.log('[NotificationsDB] Migrated: added `pinned` column.');
        }
        if (!cols.includes('read')) {
            _db.exec("ALTER TABLE notifications ADD COLUMN read INTEGER NOT NULL DEFAULT 0");
            console.log('[NotificationsDB] Migrated: added `read` column.');
        }
    } catch (e) {
        console.warn('[NotificationsDB] Migration warning:', e.message);
    }
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function _toJson(arr) {
    if (!arr) return '[]';
    return JSON.stringify(Array.isArray(arr) ? arr : [arr]);
}

function _fromJson(str) {
    if (!str) return [];
    try { return JSON.parse(str); } catch { return []; }
}

function _row(raw) {
    if (!raw) return null;
    return {
        id:         raw.id,
        senderId:   raw.sender_id,
        senderName: raw.sender_name,
        fileCount:  raw.file_count,
        fileNames:  _fromJson(raw.file_names),
        driveLinks: _fromJson(raw.drive_links),
        expiresAt:  raw.expires_at || null,
        receivedAt: raw.received_at,
        dismissed:  raw.dismissed === 1,
        pinned:     raw.pinned    === 1,
        read:       raw.read      === 1,
        deleted:    raw.deleted   === 1,
    };
}

// ── Public API ─────────────────────────────────────────────────────────────────

/**
 * Insert a new notification.
 * If a notification with the same id already exists, it is silently ignored.
 *
 * @param {object} n
 * @param {string} n.id          — Firestore docId
 * @param {string} [n.senderId]
 * @param {string} [n.senderName]
 * @param {number} [n.fileCount]
 * @param {string[]} [n.fileNames]
 * @param {string[]} [n.driveLinks]
 * @param {string} [n.expiresAt]   — ISO string
 * @returns {boolean} true if inserted, false if already existed
 */
function insertNotification({ id, senderId, senderName, fileCount, fileNames, driveLinks, expiresAt }) {
    const d = getDb();
    const now = new Date().toISOString();
    const result = d.prepare(`
        INSERT OR IGNORE INTO notifications
            (id, sender_id, sender_name, file_count, file_names, drive_links, expires_at, received_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        id,
        senderId   || null,
        senderName || null,
        fileCount  || 1,
        _toJson(fileNames),
        _toJson(driveLinks),
        expiresAt  || null,
        now
    );
    return result.changes > 0;
}

/**
 * Get a single notification by id.
 * @param {string} id
 * @returns {object|null}
 */
function getNotification(id) {
    return _row(getDb().prepare("SELECT * FROM notifications WHERE id = ?").get(id));
}

/**
 * List notifications.
 * @param {object} [opts]
 * @param {boolean} [opts.dismissedOnly]   — if true, return only dismissed
 * @param {boolean} [opts.undismissedOnly] — if true, return only undismissed
 * @param {boolean} [opts.includeDeleted]  — if true, include soft-deleted entries
 * @param {number}  [opts.limit]           — max rows (default 200)
 * @returns {object[]}
 */
function listNotifications({ dismissedOnly = false, undismissedOnly = false, includeDeleted = false, limit = NOTIFICATIONS_LIST_LIMIT } = {}) {
    let where = includeDeleted ? '' : 'WHERE deleted = 0';
    if (dismissedOnly)   where += (where ? ' AND' : 'WHERE') + ' dismissed = 1';
    if (undismissedOnly) where += (where ? ' AND' : 'WHERE') + ' dismissed = 0';

    const rows = getDb()
        .prepare(`SELECT * FROM notifications ${where} ORDER BY pinned DESC, received_at DESC LIMIT ?`)
        .all(limit);
    return rows.map(_row);
}

/**
 * Mark a notification as dismissed (user clicked ✕).
 * @param {string} id
 * @returns {boolean}
 */
function dismissNotification(id) {
    return getDb().prepare("UPDATE notifications SET dismissed = 1 WHERE id = ?").run(id).changes > 0;
}

/**
 * Mark a notification as un-dismissed (restore).
 * @param {string} id
 * @returns {boolean}
 */
function undismissNotification(id) {
    return getDb().prepare("UPDATE notifications SET dismissed = 0 WHERE id = ?").run(id).changes > 0;
}

/**
 * Soft-delete a notification (e.g., when Drive file is confirmed gone).
 * The row stays in the DB so history is preserved.
 * @param {string} id
 * @returns {boolean}
 */
function softDeleteNotification(id) {
    return getDb().prepare("UPDATE notifications SET deleted = 1 WHERE id = ?").run(id).changes > 0;
}

/**
 * Hard-delete a notification row entirely.
 * @param {string} id
 * @returns {boolean}
 */
function deleteNotification(id) {
    return getDb().prepare("DELETE FROM notifications WHERE id = ?").run(id).changes > 0;
}

/**
 * Delete all dismissed notifications (housekeeping), except pinned ones.
 * @returns {number} rows deleted
 */
function deleteAllDismissed() {
    return getDb().prepare("DELETE FROM notifications WHERE dismissed = 1 AND pinned = 0").run().changes;
}

/**
 * Delete all soft-deleted notifications.
 * @returns {number} rows deleted
 */
function deleteAllSoftDeleted() {
    return getDb().prepare("DELETE FROM notifications WHERE deleted = 1").run().changes;
}

/**
 * Count of notifications.
 * @param {object} [opts]
 * @param {boolean} [opts.undismissedOnly]
 * @param {boolean} [opts.unreadOnly]
 * @param {boolean} [opts.includeDeleted]
 * @returns {number}
 */
function countNotifications({ undismissedOnly = false, unreadOnly = false, includeDeleted = false } = {}) {
    let where = includeDeleted ? '' : 'WHERE deleted = 0';
    if (undismissedOnly) where += (where ? ' AND' : 'WHERE') + ' dismissed = 0';
    if (unreadOnly)      where += (where ? ' AND' : 'WHERE') + ' read = 0';
    return getDb().prepare(`SELECT COUNT(*) as c FROM notifications ${where}`).get().c;
}

/**
 * Pin notification
 */
function pinNotification(id) {
    return getDb().prepare("UPDATE notifications SET pinned = 1 WHERE id = ?").run(id).changes > 0;
}

/**
 * Unpin notification
 */
function unpinNotification(id) {
    return getDb().prepare("UPDATE notifications SET pinned = 0 WHERE id = ?").run(id).changes > 0;
}

/**
 * Mark all as read
 */
function markAllRead() {
    return getDb().prepare("UPDATE notifications SET read = 1 WHERE read = 0").run().changes;
}

/**
 * Close the database connection cleanly (call on app quit).
 */
function closeNotificationsDb() {
    if (_db) {
        try {
            _db.pragma('wal_checkpoint(TRUNCATE)');
            _db.close();
            console.log('[NotificationsDB] Closed.');
        } catch (e) {
            console.warn('[NotificationsDB] Close error:', e.message);
        }
        _db = null;
    }
}

module.exports = {
    getDb,
    insertNotification,
    getNotification,
    listNotifications,
    dismissNotification,
    undismissNotification,
    softDeleteNotification,
    deleteNotification,
    deleteAllDismissed,
    deleteAllSoftDeleted,
    countNotifications,
    pinNotification,
    unpinNotification,
    markAllRead,
    closeNotificationsDb,
};
