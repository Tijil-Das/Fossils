'use strict';
/**
 * resourceCache.cjs — Global resource metadata + thumbnail cache.
 *
 * Stored at: {userData}/resource-cache.db
 * Shared across all accounts — resources are public.
 *
 * Architecture:
 *   Turso Cloud DB:
 *     thumbnails table: id INTEGER (thumbnail_index), data BLOB
 *
 *   Local SQLite (this file):
 *     resources         table: UUID id, metadata, thumbnail_index  (NO blob here)
 *     local_thumbnails  table: id TEXT (UUID), blob BLOB, u INTEGER (usage score)
 *                         — Hard-capped at THUMB_VAULT_CAP rows via LFU Silent Reaper
 *     user_dp_cache     table: user_id TEXT PK, blob BLOB, fetched_at INTEGER, is_null INTEGER
 *                         — Hard-capped at USER_DP_VAULT_CAP rows via LRU eviction
 *     user_name_cache   table: user_id TEXT PK, name TEXT, short_code TEXT, source TEXT, fetched_at INTEGER
 *                         — Hard-capped at USER_NAME_CACHE_MAX rows via LRU eviction
 *     downloads         table: download records
 *
 * NOTE: publisher_account_photo table has been removed. Publisher DPs are now
 * served by userDpFetcher.cjs using the user_dp_cache table above.
 */

const path = require('path');
const {
    THUMB_VAULT_CAP,
    USER_DP_VAULT_CAP,
    USER_NAME_CACHE_MAX,
    RESOURCES_CACHE_CAP,
} = require('./values.cjs');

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

    // Evict resource rows where thumbnail_index is still NULL (can't fetch from Turso).
    const { changes: thumbChanges } = getDb().prepare(
        `DELETE FROM resources WHERE thumbnail_index IS NULL`
    ).run();
    if (thumbChanges) console.log(`[ResourceCache] Evicted ${thumbChanges} stale row(s) with null thumbnail_index.`);

    // Log current local thumbnail vault size.
    const { count: thumbCount } = getDb().prepare(`SELECT COUNT(*) as count FROM local_thumbnails`).get();
    console.log(`[ResourceCache] Local thumbnail vault: ${thumbCount} / ${THUMB_VAULT_CAP} entries.`);

    // Log resources metadata cache size.
    const { count: resCount } = getDb().prepare(`SELECT COUNT(*) as count FROM resources`).get();
    console.log(`[ResourceCache] Resources metadata cache: ${resCount} / ${RESOURCES_CACHE_CAP} entries.`);

    // Log DP cache size.
    const { count: dpCount } = getDb().prepare(`SELECT COUNT(*) as count FROM user_dp_cache`).get();
    console.log(`[ResourceCache] User DP cache: ${dpCount} / ${USER_DP_VAULT_CAP} entries.`);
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
    _db.pragma('journal_mode = WAL');    // concurrent reads + writes
    _db.pragma('foreign_keys = ON');
    _db.pragma('synchronous = OFF');     // faster writes; WAL already protects integrity
    _db.pragma('temp_store = MEMORY');   // keep temp tables in RAM, not disk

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
            created_at      TEXT,                 -- ISO publish date from Turso
            cached_at       INTEGER NOT NULL DEFAULT (unixepoch()),
            likes           INTEGER NOT NULL DEFAULT 0,
            dislikes        INTEGER NOT NULL DEFAULT 0,
            views           INTEGER NOT NULL DEFAULT 0,
            stats_fetched_at INTEGER NOT NULL DEFAULT 0,  -- unix epoch; 0 = never fetched
            global_score    REAL    NOT NULL DEFAULT 0,   -- precomputed by Deno cron
            updated_at      TEXT                          -- ISO; used for delta-fetch cursor
        );
        CREATE INDEX IF NOT EXISTS idx_rc_cached_at       ON resources(cached_at);
        CREATE INDEX IF NOT EXISTS idx_rc_stats_fetched   ON resources(stats_fetched_at);

        -- Dedicated LFU thumbnail vault (max THUMB_VAULT_CAP rows)
        -- id  = resource UUID (TEXT)
        -- blob = raw WebP bytes
        -- u   = usage score (incremented on every serve; lowest evicted first)
        CREATE TABLE IF NOT EXISTS local_thumbnails (
            id   TEXT    PRIMARY KEY,
            blob BLOB    NOT NULL,
            u    INTEGER NOT NULL DEFAULT 1
        );
        -- idx_lt_u lets ORDER BY u ASC for eviction scan run on the B-tree directly
        CREATE INDEX IF NOT EXISTS idx_lt_u ON local_thumbnails(u);

        -- User DP cache: one row per user, 150px circular WebP
        -- LRU-pruned to USER_DP_VAULT_CAP rows.
        -- is_null = 1 means Turso confirmed no image for this user (still tracked with TTL).
        CREATE TABLE IF NOT EXISTS user_dp_cache (
            user_id      TEXT    PRIMARY KEY,
            blob         BLOB,                       -- 150x150 WebP; NULL when is_null=1
            fetched_at   INTEGER NOT NULL,            -- unix epoch of last cloud fetch
            is_null      INTEGER NOT NULL DEFAULT 0  -- 1 = Turso has no image for this user
        );
        CREATE INDEX IF NOT EXISTS idx_udc_fetched_at ON user_dp_cache(fetched_at);

        -- User name cache: display names resolved from turso/supabase
        -- LRU-pruned to USER_NAME_CACHE_MAX rows.
        CREATE TABLE IF NOT EXISTS user_name_cache (
            user_id      TEXT    PRIMARY KEY,
            name         TEXT,                       -- NULL if unresolvable
            short_code   TEXT,
            source       TEXT,                       -- 'turso_publishers' | 'turso_profiles' | 'supabase'
            fetched_at   INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_unc_fetched_at ON user_name_cache(fetched_at ASC);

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

        -- Feed session snapshot: persists the last cloud-fetch result (IDs + timestamp)
        -- so the 45-min cooldown guard can serve locally without re-fetching Turso.
        -- Singleton row: id always = 1.
        CREATE TABLE IF NOT EXISTS feed_session_snapshot (
            id           INTEGER PRIMARY KEY CHECK (id = 1),
            resource_ids TEXT    NOT NULL DEFAULT '[]',
            fetched_at   INTEGER NOT NULL DEFAULT 0
        );

        -- Friend device cache: maps user_id to device_id
        -- TTL managed by friendDeviceManager
        CREATE TABLE IF NOT EXISTS friend_device_cache (
            user_id    TEXT PRIMARY KEY,
            device_id  TEXT,
            fetched_at INTEGER NOT NULL
        );
    `);

    // Migration guards
    try { _db.exec(`ALTER TABLE resources ADD COLUMN tags TEXT`); } catch (_) {}
    try { _db.exec(`ALTER TABLE resources ADD COLUMN thumbnail_index INTEGER`); } catch (_) {}
    try { _db.exec(`ALTER TABLE resources ADD COLUMN created_at TEXT`); } catch (_) {}
    try { _db.exec(`ALTER TABLE resources ADD COLUMN likes INTEGER NOT NULL DEFAULT 0`); } catch (_) {}
    try { _db.exec(`ALTER TABLE resources ADD COLUMN dislikes INTEGER NOT NULL DEFAULT 0`); } catch (_) {}
    try { _db.exec(`ALTER TABLE resources ADD COLUMN views INTEGER NOT NULL DEFAULT 0`); } catch (_) {}
    try { _db.exec(`ALTER TABLE resources ADD COLUMN stats_fetched_at INTEGER NOT NULL DEFAULT 0`); } catch (_) {}
    try { _db.exec(`ALTER TABLE resources ADD COLUMN global_score REAL NOT NULL DEFAULT 0`); } catch (_) {}
    try { _db.exec(`ALTER TABLE resources ADD COLUMN updated_at TEXT`); } catch (_) {}
    try { _db.exec(`CREATE INDEX IF NOT EXISTS idx_rc_stats_fetched ON resources(stats_fetched_at)`); } catch (_) {}
    // Drop old thumbnail_blob column data (column may still exist on old DBs — zero it out to free space)
    try { _db.exec(`UPDATE resources SET thumbnail_blob = NULL WHERE thumbnail_blob IS NOT NULL`); } catch (_) {}
    // Drop legacy publisher_account_photo table if it exists from an older build
    try { _db.exec(`DROP TABLE IF EXISTS publisher_account_photo`); } catch (_) {}
    // Clear out bad cached user names (where name is NULL)
    try { _db.exec(`DELETE FROM user_name_cache WHERE name IS NULL`); } catch (_) {}
    try { _db.exec(`ALTER TABLE user_name_cache ADD COLUMN short_code TEXT`); } catch (_) {}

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
    _pruneResourcesCache();
}

/**
 * LRU eviction for resources table: delete the oldest cached_at rows when over cap.
 * Called automatically after every saveResources() batch to enforce the hard cap.
 * @private
 */
function _pruneResourcesCache() {
    const db = getDb();
    const { count } = db.prepare(`SELECT COUNT(*) as count FROM resources`).get();
    if (count <= RESOURCES_CACHE_CAP) return;
    const toDelete = count - RESOURCES_CACHE_CAP;
    const { changes } = db.prepare(
        `DELETE FROM resources
         WHERE id IN (SELECT id FROM resources ORDER BY cached_at ASC LIMIT ?)`
    ).run(toDelete);
    if (changes) console.log(`[ResourceCache] LRU pruned ${changes} resource row(s). Cap: ${RESOURCES_CACHE_CAP}.`);
}

/**
 * Saves full resource metadata from Turso (search result or fetch-by-ids).
 * Does NOT overwrite existing stats (likes/dislikes/views/stats_fetched_at)
 * so a prior stats fetch is not wiped by a metadata-only upsert.
 * Accepts global_score and updated_at from the new Turso schema.
 *
 * @param {Array<object>} rows  — each: { id, title, description, category, publisher_id, created_at,
 *                                        likes?, dislikes?, views?, thumbnail_index?,
 *                                        global_score?, updated_at? }
 */
function saveResourceMetaBatch(rows) {
    if (!rows || rows.length === 0) return;
    const db  = getDb();
    const now = Math.floor(Date.now() / 1000);

    const stmt = db.prepare(`
        INSERT INTO resources
            (id, title, description, category, publisher_id, created_at, cached_at,
             likes, dislikes, views, stats_fetched_at, global_score, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            title            = COALESCE(excluded.title,        title),
            description      = COALESCE(excluded.description,  description),
            category         = COALESCE(excluded.category,     category),
            publisher_id     = COALESCE(excluded.publisher_id, publisher_id),
            created_at       = COALESCE(excluded.created_at,   created_at),
            cached_at        = excluded.cached_at,
            global_score     = CASE WHEN excluded.global_score > 0
                                    THEN excluded.global_score ELSE global_score END,
            updated_at       = COALESCE(excluded.updated_at, updated_at),
            -- Only update stats if the incoming row actually has stats (stats_fetched_at > 0)
            likes            = CASE WHEN excluded.stats_fetched_at > 0
                                    THEN excluded.likes    ELSE likes    END,
            dislikes         = CASE WHEN excluded.stats_fetched_at > 0
                                    THEN excluded.dislikes ELSE dislikes END,
            views            = CASE WHEN excluded.stats_fetched_at > 0
                                    THEN excluded.views    ELSE views    END,
            stats_fetched_at = CASE WHEN excluded.stats_fetched_at > 0
                                    THEN excluded.stats_fetched_at ELSE stats_fetched_at END
    `);

    const insertMany = db.transaction(list => {
        for (const r of list) {
            const hasStats = (r.likes != null || r.dislikes != null || r.views != null);
            stmt.run(
                String(r.id),
                r.title         || null,
                r.description   || null,
                r.category      || null,
                r.publisher_id  || null,
                r.created_at    || null,
                now,
                hasStats ? (r.likes    || 0) : 0,
                hasStats ? (r.dislikes || 0) : 0,
                hasStats ? (r.views    || 0) : 0,
                hasStats ? now : 0,
                r.global_score  || 0,
                r.updated_at    || null,
            );
        }
    });

    insertMany(rows);
    _pruneResourcesCache();
}

/**
 * Upserts stats for a single resource. Stamps stats_fetched_at = now.
 * @param {string} id
 * @param {number} likes
 * @param {number} dislikes
 * @param {number} views
 */
function saveResourceStats(id, likes, dislikes, views) {
    if (!id) return;
    const now = Math.floor(Date.now() / 1000);
    getDb().prepare(`
        INSERT INTO resources (id, likes, dislikes, views, stats_fetched_at, cached_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            likes            = excluded.likes,
            dislikes         = excluded.dislikes,
            views            = excluded.views,
            stats_fetched_at = excluded.stats_fetched_at
    `).run(String(id), likes || 0, dislikes || 0, views || 0, now, now);
}

/**
 * Batch-upserts stats for multiple resources.
 * @param {Array<{ id: string|number, likes: number, dislikes: number, views: number }>} rows
 */
function saveResourceStatsBatch(rows) {
    if (!rows || rows.length === 0) return;
    const db  = getDb();
    const now = Math.floor(Date.now() / 1000);
    const stmt = db.prepare(`
        INSERT INTO resources (id, likes, dislikes, views, stats_fetched_at, cached_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            likes            = excluded.likes,
            dislikes         = excluded.dislikes,
            views            = excluded.views,
            stats_fetched_at = excluded.stats_fetched_at
    `);
    db.transaction(list => {
        for (const r of list) {
            stmt.run(String(r.id), r.likes || 0, r.dislikes || 0, r.views || 0, now, now);
        }
    })(rows);
    console.log(`[ResourceCache] Stats updated for ${rows.length} resource(s).`);
}

// ── Feed Session Snapshot API ─────────────────────────────────────────────────────

/**
 * Returns the last feed fetch snapshot: an ordered array of resource IDs
 * and the unix timestamp when they were fetched from Turso.
 * Returns { resourceIds: [], fetchedAt: 0 } if no snapshot exists yet.
 * @returns {{ resourceIds: number[], fetchedAt: number }}
 */
function getFeedSnapshot() {
    const row = getDb().prepare(`SELECT resource_ids, fetched_at FROM feed_session_snapshot WHERE id = 1`).get();
    if (!row) return { resourceIds: [], fetchedAt: 0 };
    try {
        return { resourceIds: JSON.parse(row.resource_ids) || [], fetchedAt: row.fetched_at || 0 };
    } catch {
        return { resourceIds: [], fetchedAt: 0 };
    }
}

/**
 * Upserts the feed session snapshot singleton.
 * @param {number[]} resourceIds  — ordered list of resource IDs shown in the last cloud fetch.
 * @param {number}   fetchedAt    — unix epoch of the fetch (usually Math.floor(Date.now()/1000)).
 */
function saveFeedSnapshot(resourceIds, fetchedAt) {
    if (!Array.isArray(resourceIds)) return;
    getDb().prepare(`
        INSERT INTO feed_session_snapshot (id, resource_ids, fetched_at)
        VALUES (1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            resource_ids = excluded.resource_ids,
            fetched_at   = excluded.fetched_at
    `).run(JSON.stringify(resourceIds), fetchedAt || Math.floor(Date.now() / 1000));
    console.log(`[ResourceCache] Feed snapshot saved: ${resourceIds.length} IDs, fetchedAt=${fetchedAt}.`);
}

// ── Local Thumbnail Vault API ─────────────────────────────────────────────────

/**
 * Saves a thumbnail blob to the local LFU vault.
 * Always inserts with usage score 1 (or resets it on re-insert).
 * @param {string} id - Resource UUID
 * @param {Buffer} blobBuffer - Raw WebP bytes
 */
function saveThumbnail(id, blobBuffer) {
    if (!id || !blobBuffer) return;
    getDb().prepare(
        `INSERT OR REPLACE INTO local_thumbnails (id, blob, u) VALUES (?, ?, 1)`
    ).run(id, blobBuffer);
}

/**
 * Returns the raw WebP blob for a resource UUID, or null if not cached.
 * Bumps the usage score by 1 on every hit (LFU tracking).
 * @param {string} id
 * @returns {Buffer|null}
 */
function getThumbnailBlob(id) {
    if (!id) return null;
    const db  = getDb();
    const row = db.prepare(`SELECT blob FROM local_thumbnails WHERE id = ?`).get(id);
    if (!row || !row.blob) return null;
    db.prepare(`UPDATE local_thumbnails SET u = u + 1 WHERE id = ?`).run(id);
    return row.blob;
}

/**
 * Returns the subset of ids NOT present in the local thumbnail vault.
 * Used by the Orchestrator for the Differential Scan.
 * @param {string[]} ids
 * @returns {string[]}
 */
function getMissingThumbnailIds(ids) {
    if (!ids || ids.length === 0) return [];
    const cached = getLocalThumbIds(ids);
    return ids.filter(id => !cached.has(id));
}

/**
 * Returns the Set of ids that ARE present in the local thumbnail vault.
 * O(1) lookup per id via the PRIMARY KEY index.
 * @param {string[]} ids
 * @returns {Set<string>}
 */
function getLocalThumbIds(ids) {
    if (!ids || ids.length === 0) return new Set();
    const db = getDb();
    const ph = ids.map(() => '?').join(',');
    const rows = db.prepare(`SELECT id FROM local_thumbnails WHERE id IN (${ph})`).all(...ids);
    return new Set(rows.map(r => r.id));
}

/**
 * Returns a { uuid: Buffer } map for the given ids from the local vault.
 * Does NOT bump usage scores — call bumpUsageScores() separately.
 * @param {string[]} ids
 * @returns {Object.<string, Buffer>}
 */
function getLocalThumbBlobs(ids) {
    if (!ids || ids.length === 0) return {};
    const db = getDb();
    const ph = ids.map(() => '?').join(',');
    const rows = db.prepare(`SELECT id, blob FROM local_thumbnails WHERE id IN (${ph})`).all(...ids);
    const map = {};
    for (const r of rows) map[r.id] = r.blob;
    return map;
}

/**
 * Batch-increments usage scores for a list of ids in a single statement.
 * Called after serving cached thumbnails to update their LFU heat.
 * @param {string[]} ids
 */
function bumpUsageScores(ids) {
    if (!ids || ids.length === 0) return;
    const db = getDb();
    const ph = ids.map(() => '?').join(',');
    db.prepare(`UPDATE local_thumbnails SET u = u + 1 WHERE id IN (${ph})`).run(...ids);
}

/**
 * Prunes the local thumbnail vault to at most `cap` rows.
 * Deletes the rows with the lowest usage scores (LFU eviction).
 * Called by the Silent Reaper in main.cjs.
 * @param {number} [cap] — defaults to THUMB_VAULT_CAP from values.cjs
 * @returns {number} Number of rows deleted
 */
function pruneLocalThumbs(cap = THUMB_VAULT_CAP) {
    const db = getDb();
    const { count } = db.prepare(`SELECT COUNT(*) as count FROM local_thumbnails`).get();
    if (count <= cap) return 0;
    const toDelete = count - cap;
    const { changes } = db.prepare(
        `DELETE FROM local_thumbnails
         WHERE id IN (SELECT id FROM local_thumbnails ORDER BY u ASC LIMIT ?)`
    ).run(toDelete);
    console.log(`[LocalThumbCache] Pruned ${changes} row(s). Vault was ${count}, now ~${cap}.`);
    return changes;
}

/**
 * No-op — kept for backwards compatibility with old callers.
 * Sentinels are no longer used in the Turso pipeline.
 */
function clearSentinels() {}

function evictResources(ids) {
    if (!ids || ids.length === 0) return;
    const db = getDb();
    const ph = ids.map(() => '?').join(',');
    const { changes } = db.prepare(`DELETE FROM resources WHERE id IN (${ph})`).run(...ids);
    console.log(`[ResourceCache] Evicted ${changes} stale resource(s).`);
}

// ── User DP Cache API ─────────────────────────────────────────────────────────

/**
 * Returns the cached DP row for a user, or null if not in cache.
 * @param {string} userId
 * @returns {{ blob: Buffer|null, fetched_at: number, is_null: number }|null}
 */
function getUserDpRow(userId) {
    if (!userId) return null;
    return getDb().prepare(
        `SELECT blob, fetched_at, is_null FROM user_dp_cache WHERE user_id = ?`
    ).get(userId);
}

/**
 * Batch version of getUserDpRow. Returns a Map<userId, row>.
 * @param {string[]} userIds
 * @returns {Map<string, object>}
 */
function getUserDpRows(userIds) {
    if (!userIds || userIds.length === 0) return new Map();
    const db = getDb();
    const ph = userIds.map(() => '?').join(',');
    const rows = db.prepare(
        `SELECT user_id, blob, fetched_at, is_null FROM user_dp_cache WHERE user_id IN (${ph})`
    ).all(...userIds);
    const map = new Map();
    for (const r of rows) map.set(r.user_id, r);
    return map;
}

/**
 * Upserts a real DP blob for a user. Triggers LRU pruning if over cap.
 * @param {string} userId
 * @param {Buffer} blob - 150x150 WebP
 */
function saveUserDp(userId, blob) {
    if (!userId || !blob) return;
    const now = Math.floor(Date.now() / 1000);
    getDb().prepare(`
        INSERT INTO user_dp_cache (user_id, blob, fetched_at, is_null)
        VALUES (?, ?, ?, 0)
        ON CONFLICT(user_id) DO UPDATE SET
            blob       = excluded.blob,
            fetched_at = excluded.fetched_at,
            is_null    = 0
    `).run(userId, blob, now);
    _pruneUserDpCache();
}

/**
 * Marks a user's DP as null (Turso has no image for this user).
 * Still tracks fetched_at so the TTL applies and retries happen after 5 days.
 * @param {string} userId
 */
function saveUserDpNull(userId) {
    if (!userId) return;
    const now = Math.floor(Date.now() / 1000);
    getDb().prepare(`
        INSERT INTO user_dp_cache (user_id, blob, fetched_at, is_null)
        VALUES (?, NULL, ?, 1)
        ON CONFLICT(user_id) DO UPDATE SET
            blob       = NULL,
            fetched_at = excluded.fetched_at,
            is_null    = 1
    `).run(userId, now);
    _pruneUserDpCache();
}

/**
 * LRU eviction for user_dp_cache: delete oldest fetched_at rows when over cap.
 * @private
 */
function _pruneUserDpCache() {
    const db = getDb();
    const { count } = db.prepare(`SELECT COUNT(*) as count FROM user_dp_cache`).get();
    if (count <= USER_DP_VAULT_CAP) return;
    const toDelete = count - USER_DP_VAULT_CAP;
    const { changes } = db.prepare(
        `DELETE FROM user_dp_cache
         WHERE user_id IN (SELECT user_id FROM user_dp_cache ORDER BY fetched_at ASC LIMIT ?)`
    ).run(toDelete);
    if (changes) console.log(`[UserDpCache] LRU pruned ${changes} row(s). Cap: ${USER_DP_VAULT_CAP}.`);
}

// ── User Name Cache API ───────────────────────────────────────────────────────

/**
 * Returns the cached name for a user, or null if not in cache.
 * @param {string} userId
 * @returns {{ name: string|null, source: string }|null}
 */
function getUserNameRow(userId) {
    if (!userId) return null;
    return getDb().prepare(
        `SELECT user_id, name, short_code, source FROM user_name_cache WHERE user_id = ?`
    ).get(userId);
}

/**
 * Batch version of getUserNameRow. Returns a Map<userId, { name, source }>.
 * @param {string[]} userIds
 * @returns {Map<string, object>}
 */
function getUserNameRows(userIds) {
    if (!userIds || userIds.length === 0) return new Map();
    const db = getDb();
    const ph = userIds.map(() => '?').join(',');
    const rows = db.prepare(
        `SELECT user_id, name, short_code, source FROM user_name_cache WHERE user_id IN (${ph})`
    ).all(...userIds);
    const map = new Map();
    for (const r of rows) map.set(r.user_id, r);
    return map;
}

/**
 * Upserts a resolved name for a user into the name cache.
 * @param {string} userId
 * @param {string|null} name
 * @param {string} source - 'turso_publishers' | 'turso_profiles' | 'supabase'
 */
function saveUserName(userId, name, source, short_code = null) {
    if (!userId) return;
    const now = Math.floor(Date.now() / 1000);
    getDb().prepare(`
        INSERT INTO user_name_cache (user_id, name, short_code, source, fetched_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
            name       = excluded.name,
            short_code = COALESCE(excluded.short_code, short_code),
            source     = excluded.source,
            fetched_at = excluded.fetched_at
    `).run(userId, name || null, short_code, source || null, now);
    _pruneUserNameCache();
}

/**
 * Batch upsert for user names.
 * @param {Array<{ userId: string, name: string|null, source: string }>} entries
 */
function saveUserNames(entries) {
    if (!entries || entries.length === 0) return;
    const now = Math.floor(Date.now() / 1000);
    const db = getDb();
    const stmt = db.prepare(`
        INSERT INTO user_name_cache (user_id, name, short_code, source, fetched_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
            name       = excluded.name,
            short_code = COALESCE(excluded.short_code, short_code),
            source     = excluded.source,
            fetched_at = excluded.fetched_at
    `);
    const insertMany = db.transaction(list => {
        for (const { userId, name, source, shortCode } of list) {
            if (!userId) continue;
            stmt.run(userId, name || null, shortCode || null, source || null, now);
        }
    });
    insertMany(entries);
    _pruneUserNameCache();
}

/**
 * LRU eviction for user_name_cache: delete oldest fetched_at rows when over cap.
 * @private
 */
function _pruneUserNameCache() {
    const db = getDb();
    const { count } = db.prepare(`SELECT COUNT(*) as count FROM user_name_cache`).get();
    if (count <= USER_NAME_CACHE_MAX) return;
    const toDelete = count - USER_NAME_CACHE_MAX;
    const { changes } = db.prepare(
        `DELETE FROM user_name_cache
         WHERE user_id IN (SELECT user_id FROM user_name_cache ORDER BY fetched_at ASC LIMIT ?)`
    ).run(toDelete);
    if (changes) console.log(`[UserNameCache] LRU pruned ${changes} row(s). Cap: ${USER_NAME_CACHE_MAX}.`);
}

// ── Close ─────────────────────────────────────────────────────────────────────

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

// ── Friend Device API ─────────────────────────────────────────────────────────

function getFriendDevice(userId) {
    const db = getDb();
    const row = db.prepare(`SELECT device_id, fetched_at FROM friend_device_cache WHERE user_id = ?`).get(userId);
    return row || null;
}

function setFriendDevice(userId, deviceId, fetchedAtSeconds) {
    const db = getDb();
    db.prepare(`
        INSERT OR REPLACE INTO friend_device_cache (user_id, device_id, fetched_at)
        VALUES (?, ?, ?)
    `).run(userId, deviceId, fetchedAtSeconds);
}

module.exports = {
    initResourceCache,
    getDb,
    getCachedIds,
    getResourcesByIds,
    saveResources,
    saveResourceMetaBatch,
    saveResourceStats,
    saveResourceStatsBatch,
    // Feed snapshot
    getFeedSnapshot,
    saveFeedSnapshot,
    // Local thumbnail vault
    saveThumbnail,
    getThumbnailBlob,
    getMissingThumbnailIds,
    getLocalThumbIds,
    getLocalThumbBlobs,
    bumpUsageScores,
    pruneLocalThumbs,
    clearSentinels,    // no-op, kept for compat
    evictResources,
    closeResourceCache,
    // User DP cache
    getUserDpRow,
    getUserDpRows,
    saveUserDp,
    saveUserDpNull,
    // User name cache
    getUserNameRow,
    getUserNameRows,
    saveUserName,
    saveUserNames,
    // Downloads
    saveDownload,
    getAllDownloads,
    getDownload,
    removeDownload,
    // Friend Device Cache
    getFriendDevice,
    setFriendDevice,
};
