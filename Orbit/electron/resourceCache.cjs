'use strict';
/**
 * resourceCache.cjs — Global (cross-account) resource metadata + thumbnail cache.
 *
 * Stored at: {userData}/resource-cache.db
 * This database is intentionally NOT inside any per-account Data/ folder because
 * resources are public — all accounts benefit from the same cached data.
 *
 * Tables:
 *   resources  — full resource metadata row per UUID
 *
 * The `thumbnail_blob` column stores raw binary image data (BLOB).
 * All reads/writes are synchronous better-sqlite3 calls for maximum throughput.
 */

const path = require('path');
const fs   = require('fs');

let _db   = null;
let _app  = null;

// ── Init ──────────────────────────────────────────────────────────────────────

/**
 * Must be called once from main.cjs after app.whenReady().
 * @param {Electron.App} appInstance
 */
function initResourceCache(appInstance) {
    _app = appInstance;
    getDb(); // eagerly open + migrate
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
    _db.pragma('synchronous = NORMAL'); // safe + fast with WAL

    _db.exec(`
        CREATE TABLE IF NOT EXISTS resources (
            id              TEXT PRIMARY KEY,
            title           TEXT,
            description     TEXT,
            category        TEXT,
            tags            TEXT,           -- JSON array string
            drive_id        TEXT,
            publisher_id    TEXT,
            thumbnail_index INTEGER,
            thumbnail_url   TEXT,           -- raw CDN asset path as stored in D1
            thumbnail_blob  BLOB,           -- raw binary image data (null until fetched)
            cached_at       INTEGER NOT NULL DEFAULT (unixepoch())
        );

        CREATE INDEX IF NOT EXISTS idx_rc_cached_at ON resources(cached_at);
    `);

    console.log('[ResourceCache] Opened:', dbPath);
    return _db;
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Returns a Set of UUIDs from the given array that are already cached locally.
 * The check is presence-only — it does NOT require the thumbnail to be cached.
 * @param {string[]} uuids
 * @returns {Set<string>}
 */
function getCachedIds(uuids) {
    if (!uuids || uuids.length === 0) return new Set();
    const db = getDb();
    // SQLite has a limit of ~999 host parameters; chunk if ever needed.
    const placeholders = uuids.map(() => '?').join(',');
    const rows = db.prepare(`SELECT id FROM resources WHERE id IN (${placeholders})`).all(...uuids);
    return new Set(rows.map(r => r.id));
}

/**
 * Returns full cached resource objects for the given UUIDs, preserving the
 * order of the input array (resources not found locally are omitted).
 * Tags are returned as a parsed JS array.
 * @param {string[]} uuids
 * @returns {object[]}
 */
function getResourcesByIds(uuids) {
    if (!uuids || uuids.length === 0) return [];
    const db = getDb();
    const placeholders = uuids.map(() => '?').join(',');
    const rows = db.prepare(`SELECT * FROM resources WHERE id IN (${placeholders})`).all(...uuids);

    // Build a map for O(1) lookup then restore original order
    const map = new Map(rows.map(r => [r.id, r]));
    return uuids
        .map(id => map.get(id))
        .filter(Boolean)
        .map(r => ({
            ...r,
            tags: r.tags ? (() => { try { return JSON.parse(r.tags); } catch { return []; } })() : [],
            thumbnail_blob: undefined, // never send blob back over IPC — too large
        }));
}

/**
 * Inserts or replaces resource metadata rows. Does NOT overwrite existing
 * thumbnail_blob values (uses a COALESCE pattern to preserve cached thumbnails).
 * @param {object[]} resources — rows as returned by the D1 orbit-resources table
 */
function saveResources(resources) {
    if (!resources || resources.length === 0) return;
    const db = getDb();

    const stmt = db.prepare(`
        INSERT INTO resources
            (id, title, description, category, tags, drive_id, publisher_id,
             thumbnail_index, thumbnail_url, thumbnail_blob, cached_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, unixepoch())
        ON CONFLICT(id) DO UPDATE SET
            title           = excluded.title,
            description     = excluded.description,
            category        = excluded.category,
            tags            = excluded.tags,
            drive_id        = excluded.drive_id,
            publisher_id    = excluded.publisher_id,
            thumbnail_index = excluded.thumbnail_index,
            thumbnail_url   = excluded.thumbnail_url,
            cached_at       = unixepoch()
            -- thumbnail_blob is intentionally excluded: preserve existing blob
    `);

    const insertMany = db.transaction((rows) => {
        for (const r of rows) {
            stmt.run(
                r.id,
                r.title   || null,
                r.description || null,
                r.category    || null,
                Array.isArray(r.tags) ? JSON.stringify(r.tags) : (r.tags || '[]'),
                r.drive_id    || null,
                r.publisher_id || null,
                r.thumbnail_index != null ? r.thumbnail_index : null,
                r.thumbnail_url    || null,
            );
        }
    });

    insertMany(resources);
    console.log(`[ResourceCache] Saved ${resources.length} resource(s).`);
}

/**
 * Persists a raw thumbnail image buffer for a given resource UUID.
 * @param {string} uuid
 * @param {Buffer} blobBuffer — raw binary image bytes (e.g. WebP)
 */
function saveThumbnail(uuid, blobBuffer) {
    if (!uuid || !blobBuffer) return;
    const db = getDb();
    db.prepare(`UPDATE resources SET thumbnail_blob = ? WHERE id = ?`).run(blobBuffer, uuid);
}

/**
 * Returns the raw thumbnail Buffer for the given UUID, or null if not cached.
 * Also returns null for sentinel-marked resources (confirmed no thumbnail).
 * @param {string} uuid
 * @returns {Buffer|null}
 */
function getThumbnailBlob(uuid) {
    if (!uuid) return null;
    const db = getDb();
    const row = db.prepare(`SELECT thumbnail_blob FROM resources WHERE id = ?`).get(uuid);
    if (!row || !row.thumbnail_blob) return null;
    // Sentinel: single 0x00 byte — means "confirmed no thumbnail, do not retry"
    if (row.thumbnail_blob.length === 1 && row.thumbnail_blob[0] === 0x00) return null;
    return row.thumbnail_blob;
}

/**
 * Returns UUIDs from the given list that do NOT have a thumbnail_blob cached,
 * excluding sentinels (resources confirmed to have no thumbnail — blob = 0x00).
 * Used to determine which IDs to include in the batch fetch request.
 * @param {string[]} uuids
 * @returns {string[]}
 */
function getMissingThumbnailIds(uuids) {
    if (!uuids || uuids.length === 0) return [];
    const db = getDb();
    const placeholders = uuids.map(() => '?').join(',');
    // Exclude rows where blob IS NULL (never fetched) but NOT rows where blob = 0x00 (sentinel = confirmed no thumbnail)
    // A sentinel row has thumbnail_blob IS NOT NULL AND length(thumbnail_blob) = 1 AND hex(thumbnail_blob) = '00'
    const rows = db.prepare(
        `SELECT id FROM resources
         WHERE id IN (${placeholders})
           AND thumbnail_blob IS NULL`
    ).all(...uuids);
    return rows.map(r => r.id);
}

/**
 * Removes the given UUIDs from the local cache entirely.
 * Called when D1 validation confirms a resource no longer exists in orbit-resources.
 * @param {string[]} uuids
 */
function evictResources(uuids) {
    if (!uuids || uuids.length === 0) return;
    const db = getDb();
    const placeholders = uuids.map(() => '?').join(',');
    const { changes } = db.prepare(`DELETE FROM resources WHERE id IN (${placeholders})`).run(...uuids);
    console.log(`[ResourceCache] Evicted ${changes} stale resource(s) from local cache.`);
}

/**
 * Closes the database connection cleanly.
 * Should be called from app before-quit.
 */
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
    getCachedIds,
    getResourcesByIds,
    saveResources,
    saveThumbnail,
    getThumbnailBlob,
    getMissingThumbnailIds,
    evictResources,
    closeResourceCache,
};
