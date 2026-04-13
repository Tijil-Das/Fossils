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
    const { changes: thumbChanges } = getDb().prepare(
        `DELETE FROM resources WHERE thumbnail_index IS NULL`
    ).run();
    if (thumbChanges) console.log(`[ResourceCache] Evicted ${thumbChanges} stale row(s) with null thumbnail_index.`);

    // Evict publisher rows where photo_blob is NULL — these are from failed fetches
    // and should be retried on next app start rather than permanently skipped.
    const { changes: photoChanges } = getDb().prepare(
        `DELETE FROM publisher_account_photo WHERE photo_blob IS NULL`
    ).run();
    if (photoChanges) console.log(`[ResourceCache] Cleared ${photoChanges} pending publisher photo row(s) for retry.`);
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
            id              TEXT    PRIMARY KEY,
            title           TEXT,
            description     TEXT,
            category        TEXT,
            tags            TEXT,
            drive_id        TEXT,
            publisher_id    TEXT,
            thumbnail_index INTEGER,
            thumbnail_blob  BLOB,
            created_at      TEXT,                 -- ISO publish date from D1/Supabase
            cached_at       INTEGER NOT NULL DEFAULT (unixepoch())
        );
        CREATE INDEX IF NOT EXISTS idx_rc_cached_at ON resources(cached_at);

        CREATE TABLE IF NOT EXISTS publisher_account_photo (
            publisher_id    TEXT    PRIMARY KEY,
            publisher_name  TEXT,                 -- display name from Supabase profiles
            photo_blob      BLOB,                 -- 32×32 WebP; NULL=pending
            fetched_at      INTEGER
        );

        CREATE TABLE IF NOT EXISTS downloads (
            id              TEXT    PRIMARY KEY,   -- resource UUID
            title           TEXT,
            drive_id        TEXT,
            publisher_id    TEXT,
            mime_type       TEXT,
            file_path       TEXT NOT NULL,         -- absolute path on disk
            file_size       INTEGER,               -- bytes; NULL until complete
            downloaded_at   INTEGER NOT NULL DEFAULT (unixepoch())
        );
        CREATE INDEX IF NOT EXISTS idx_dl_downloaded_at ON downloads(downloaded_at DESC);
    `);

    // Migration guards
    try { _db.exec(`ALTER TABLE resources ADD COLUMN thumbnail_index INTEGER`); } catch (_) {}
    try { _db.exec(`ALTER TABLE resources ADD COLUMN created_at TEXT`); } catch (_) {}
    try { _db.exec(`ALTER TABLE publisher_account_photo ADD COLUMN publisher_name TEXT`); } catch (_) {}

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
            (id, title, description, category, tags, drive_id, publisher_id, thumbnail_index, created_at, cached_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, unixepoch())
        ON CONFLICT(id) DO UPDATE SET
            title           = excluded.title,
            description     = excluded.description,
            category        = excluded.category,
            tags            = excluded.tags,
            drive_id        = excluded.drive_id,
            publisher_id    = excluded.publisher_id,
            thumbnail_index = excluded.thumbnail_index,
            created_at      = COALESCE(excluded.created_at, created_at),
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
                r.created_at   || null,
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

// ── Publisher Account Photo ───────────────────────────────────────────────────

/**
 * Returns the subset of publisher_ids not yet present in publisher_account_photo.
 * Call this after saveResources() to learn which publishers need a photo fetch.
 * @param {string[]} publisherIds
 * @returns {string[]}
 */
function getNewPublisherIds(publisherIds) {
    if (!publisherIds || publisherIds.length === 0) return [];
    const db = getDb();
    const ph = publisherIds.map(() => '?').join(',');
    const known = new Set(
        db.prepare(`SELECT publisher_id FROM publisher_account_photo WHERE publisher_id IN (${ph})`)
          .all(...publisherIds)
          .map(r => r.publisher_id)
    );
    return publisherIds.filter(id => !known.has(id));
}

/**
 * Fetches a Google profile photo from `photoUrl`, resizes it to 32×32 WebP,
 * and stores it in publisher_account_photo for the given publisherId.
 *
 * @param {string} publisherId
 * @param {string|null} photoUrl   - Direct URL to the Google profile photo (null = no photo)
 * @param {string|null} name       - Publisher display name
 * @returns {Promise<boolean>}
 */
async function savePublisherPhoto(publisherId, photoUrl, name) {
    if (!publisherId) return false;

    // No photo URL — record the publisher with null blob so we don't retry
    if (!photoUrl) {
        getDb().prepare(`
            INSERT OR REPLACE INTO publisher_account_photo (publisher_id, publisher_name, photo_blob, fetched_at)
            VALUES (?, ?, NULL, unixepoch())
        `).run(publisherId, name || null);
        return false;
    }

    try {
        const sharp = require('sharp');
        const response = await fetch(photoUrl, { signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${photoUrl}`);
        const arrayBuffer = await response.arrayBuffer();
        const inputBuffer = Buffer.from(arrayBuffer);

        const webpBuffer = await sharp(inputBuffer)
            .resize(32, 32, { fit: 'cover', position: 'centre' })
            .webp({ quality: 90 })
            .toBuffer();

        getDb().prepare(`
            INSERT INTO publisher_account_photo (publisher_id, publisher_name, photo_blob, fetched_at)
            VALUES (?, ?, ?, unixepoch())
            ON CONFLICT(publisher_id) DO UPDATE SET
                publisher_name = excluded.publisher_name,
                photo_blob     = excluded.photo_blob,
                fetched_at     = unixepoch()
        `).run(publisherId, name || null, webpBuffer);

        console.log(`[PublisherPhoto] Saved ${name || publisherId} (${webpBuffer.length}B).`);
        return true;
    } catch (err) {
        console.warn(`[PublisherPhoto] Failed for ${publisherId}: ${err.message}`);
        getDb().prepare(`
            INSERT OR IGNORE INTO publisher_account_photo (publisher_id, publisher_name, photo_blob, fetched_at)
            VALUES (?, ?, NULL, unixepoch())
        `).run(publisherId, name || null);
        return false;
    }
}

/**
 * Returns the raw 32x32 WebP blob for a publisher, or null if not yet fetched.
 * @param {string} publisherId
 * @returns {Buffer|null}
 */
function getPublisherPhoto(publisherId) {
    if (!publisherId) return null;
    const row = getDb().prepare(
        `SELECT photo_blob FROM publisher_account_photo WHERE publisher_id = ?`
    ).get(publisherId);
    return row?.photo_blob ?? null;
}

/**
 * Returns { name, dataUrl } for a publisher from local cache, or null if unknown.
 * @param {string} publisherId
 * @returns {{ name: string|null, dataUrl: string|null }|null}
 */
function getPublisherInfo(publisherId) {
    if (!publisherId) return null;
    const row = getDb().prepare(
        `SELECT publisher_name, photo_blob FROM publisher_account_photo WHERE publisher_id = ?`
    ).get(publisherId);
    if (!row) return null;
    return {
        name:    row.publisher_name ?? null,
        dataUrl: row.photo_blob
            ? `data:image/webp;base64,${row.photo_blob.toString('base64')}`
            : null,
    };
}

/**
 * Returns the publisher photo as a data URL suitable for IPC transfer, or null.
 * @param {string} publisherId
 * @returns {string|null}
 */
function getPublisherPhotoAsDataUrl(publisherId) {
    const blob = getPublisherPhoto(publisherId);
    if (!blob) return null;
    return `data:image/webp;base64,${blob.toString('base64')}`;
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

// ── Downloads ─────────────────────────────────────────────────────────────────

/**
 * Upserts a completed download record.
 * @param {{ id, title, drive_id, publisher_id, mime_type, file_path, file_size }} info
 */
function saveDownload(info) {
    getDb().prepare(`
        INSERT INTO downloads (id, title, drive_id, publisher_id, mime_type, file_path, file_size, downloaded_at)
        VALUES (@id, @title, @drive_id, @publisher_id, @mime_type, @file_path, @file_size, unixepoch())
        ON CONFLICT(id) DO UPDATE SET
            title         = excluded.title,
            drive_id      = excluded.drive_id,
            publisher_id  = excluded.publisher_id,
            mime_type     = excluded.mime_type,
            file_path     = excluded.file_path,
            file_size     = excluded.file_size,
            downloaded_at = unixepoch()
    `).run(info);
    console.log(`[Downloads] Saved: ${info.id} → ${info.file_path}`);
}

/**
 * Returns all downloads ordered most-recent first.
 * @returns {Array}
 */
function getAllDownloads() {
    return getDb().prepare(
        `SELECT * FROM downloads ORDER BY downloaded_at DESC`
    ).all();
}

/**
 * Returns the download record for a resource id, or undefined.
 * @param {string} id
 */
function getDownload(id) {
    return getDb().prepare(`SELECT * FROM downloads WHERE id = ?`).get(id);
}

/**
 * Removes a download record (does NOT delete the file from disk).
 * @param {string} id
 */
function removeDownload(id) {
    getDb().prepare(`DELETE FROM downloads WHERE id = ?`).run(id);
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
    // Publisher account photos
    getNewPublisherIds,
    savePublisherPhoto,
    getPublisherPhoto,
    getPublisherInfo,
    getPublisherPhotoAsDataUrl,
    // Downloads
    saveDownload,
    getAllDownloads,
    getDownload,
    removeDownload,
};
