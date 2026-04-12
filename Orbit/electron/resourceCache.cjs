'use strict';
/**
 * resourceCache.cjs — Global resource metadata + thumbnail cache.
 *
 * Stored at: {userData}/resource-cache.db
 * Shared across all accounts — resources are public.
 *
 * Architecture:
 *   orbit-resources D1 (separate DB):
 *     id              TEXT  — UUID (resource identity)
 *     thumbnail_index INTEGER — shard key → thumbnails.id in DB1-DB5
 *
 *   DB1, DB2, DB3, DB4, DB5 (vault shards):
 *     thumbnails table:  id INTEGER (shard key), data BLOB, size INTEGER
 *
 *   Local SQLite (this file):
 *     resources table: UUID id, metadata, thumbnail_index, thumbnail_blob
 */

const path = require('path');

let _db  = null;
let _app = null;

// ── Init ──────────────────────────────────────────────────────────────────────

/**
 * Must be called once from main.cjs after app.whenReady().
 * @param {Electron.App} appInstance
 */
function initResourceCache(appInstance) {
    _app = appInstance;
    getDb(); // eagerly open + migrate

    // Wipe any 0x00 sentinels left by previous pipeline bugs.
    clearSentinels();

    // Evict rows where thumbnail_index is still NULL.
    // These are stale entries cached before D1 had thumbnail_index populated.
    // By evicting them, the home feed will re-fetch from D1 and get the correct value.
    const { changes } = getDb().prepare(
        `DELETE FROM resources WHERE thumbnail_index IS NULL`
    ).run();
    if (changes) console.log(`[ResourceCache] Evicted ${changes} stale row(s) with null thumbnail_index.`);
}


function getDbPath() {
    if (!_app) throw new Error('[ResourceCache] initResourceCache() was not called before use.');
    return path.join(_app.getPath('userData'), 'resource-cache.db');
}

function getDb() {
    if (_db) return _db;

    const dbPath = getDbPath();
    const Database = require('better-sqlite3');
    _db = new Database(dbPath);
    _db.pragma('journal_mode = WAL');
    _db.pragma('foreign_keys = ON');
    _db.pragma('synchronous = NORMAL');

    _db.exec(`
        CREATE TABLE IF NOT EXISTS resources (
            id              TEXT    PRIMARY KEY,  -- UUID from orbit-resources D1
            title           TEXT,
            description     TEXT,
            category        TEXT,
            tags            TEXT,                 -- JSON array
            drive_id        TEXT,
            publisher_id    TEXT,
            thumbnail_index INTEGER,              -- → thumbnails.id in DB1-DB5
            thumbnail_blob  BLOB,                 -- raw WebP; NULL=unfetched; 0x00=sentinel
            cached_at       INTEGER NOT NULL DEFAULT (unixepoch())
        );
        CREATE INDEX IF NOT EXISTS idx_rc_cached_at ON resources(cached_at);
    `);

    // Migration guard: add thumbnail_index to DBs that predate this column.
    try { _db.exec(`ALTER TABLE resources ADD COLUMN thumbnail_index INTEGER`); }
    catch (_) { /* already exists */ }

    console.log('[ResourceCache] Opened:', dbPath);
    return _db;
}

// ── Public API ────────────────────────────────────────────────────────────────

function getCachedIds(ids) {
    if (!ids || ids.length === 0) return new Set();
    const db = getDb();
    const ph = ids.map(() => '?').join(',');
    const rows = db.prepare(`SELECT id FROM resources WHERE id IN (${ph})`).all(...ids);
    return new Set(rows.map(r => r.id));
}

function getResourcesByIds(ids) {
    if (!ids || ids.length === 0) return [];
    const db = getDb();
    const ph = ids.map(() => '?').join(',');
    const rows = db.prepare(`SELECT * FROM resources WHERE id IN (${ph})`).all(...ids);
    const map = new Map(rows.map(r => [r.id, r]));
    return ids
        .map(id => map.get(id))
        .filter(Boolean)
        .map(r => ({
            ...r,
            tags: r.tags
                ? (() => { try { return JSON.parse(r.tags); } catch { return []; } })()
                : [],
            thumbnail_blob: undefined, // never send blob over IPC
        }));
}

/**
 * Upserts resource rows from D1 orbit-resources.
 * r.thumbnail_index is the integer key into the thumbnails table in DB1-DB5.
 * Does NOT overwrite existing thumbnail_blob.
 */
function saveResources(resources) {
    if (!resources || resources.length === 0) return;
    const db = getDb();

    const stmt = db.prepare(`
        INSERT INTO resources
            (id, title, description, category, tags, drive_id, publisher_id, thumbnail_index, cached_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, unixepoch())
        ON CONFLICT(id) DO UPDATE SET
            title           = excluded.title,
            description     = excluded.description,
            category        = excluded.category,
            tags            = excluded.tags,
            drive_id        = excluded.drive_id,
            publisher_id    = excluded.publisher_id,
            thumbnail_index = excluded.thumbnail_index,
            cached_at       = unixepoch()
            -- thumbnail_blob intentionally excluded: preserve cached blob
    `);

    const insertMany = db.transaction(rows => {
        for (const r of rows) {
            stmt.run(
                r.id,
                r.title        || null,
                r.description  || null,
                r.category     || null,
                Array.isArray(r.tags) ? JSON.stringify(r.tags) : (r.tags || '[]'),
                r.drive_id     || null,
                r.publisher_id || null,
                r.thumbnail_index != null ? r.thumbnail_index : null,
            );
        }
    });

    insertMany(resources);
    console.log(`[ResourceCache] Saved ${resources.length} resource(s).`);
}

function saveThumbnail(id, blobBuffer) {
    if (!id || !blobBuffer) return;
    getDb().prepare(`UPDATE resources SET thumbnail_blob = ? WHERE id = ?`).run(blobBuffer, id);
}

function getThumbnailBlob(id) {
    if (!id) return null;
    const row = getDb().prepare(`SELECT thumbnail_blob FROM resources WHERE id = ?`).get(id);
    if (!row || !row.thumbnail_blob) return null;
    if (row.thumbnail_blob.length === 1 && row.thumbnail_blob[0] === 0x00) return null; // sentinel
    return row.thumbnail_blob;
}

function getMissingThumbnailIds(ids) {
    if (!ids || ids.length === 0) return [];
    const db = getDb();
    const ph = ids.map(() => '?').join(',');
    return db.prepare(
        `SELECT id FROM resources WHERE id IN (${ph}) AND thumbnail_blob IS NULL`
    ).all(...ids).map(r => r.id);
}

function clearSentinels(ids) {
    const db = getDb();
    if (ids && ids.length > 0) {
        const ph = ids.map(() => '?').join(',');
        const { changes } = db.prepare(
            `UPDATE resources SET thumbnail_blob = NULL
             WHERE id IN (${ph}) AND length(thumbnail_blob) = 1 AND thumbnail_blob = X'00'`
        ).run(...ids);
        if (changes) console.log(`[ResourceCache] Cleared ${changes} sentinel(s).`);
    } else {
        const { changes } = db.prepare(
            `UPDATE resources SET thumbnail_blob = NULL
             WHERE length(thumbnail_blob) = 1 AND thumbnail_blob = X'00'`
        ).run();
        if (changes) console.log(`[ResourceCache] Cleared ${changes} stale sentinel(s).`);
    }
}

function evictResources(ids) {
    if (!ids || ids.length === 0) return;
    const db = getDb();
    const ph = ids.map(() => '?').join(',');
    const { changes } = db.prepare(`DELETE FROM resources WHERE id IN (${ph})`).run(...ids);
    console.log(`[ResourceCache] Evicted ${changes} stale resource(s).`);
}

function closeResourceCache() {
    if (_db) {
        try {
            _db.pragma('wal_checkpoint(TRUNCATE)');
            _db.close();
            console.log('[ResourceCache] Closed cleanly.');
        } catch (e) {
            console.warn('[ResourceCache] Error closing:', e.message);
        }
        _db = null;
    }
}

module.exports = {
    initResourceCache,
    getDb,
    getCachedIds,
    getResourcesByIds,
    saveResources,
    saveThumbnail,
    getThumbnailBlob,
    getMissingThumbnailIds,
    clearSentinels,
    evictResources,
    closeResourceCache,
};
