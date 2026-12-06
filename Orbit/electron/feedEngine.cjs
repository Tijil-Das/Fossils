'use strict';

const { ipcMain, app } = require('electron');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const { createClient } = require('@libsql/client');
const vaultManager = require('./vaultManager.cjs');
const resourceCache = require('./resourceCache.cjs');

const {
    USER_INTERESTS_MAX_TAGS,
    FEED_COOLDOWN_SECONDS,
    FEED_LOCAL_CACHE_CAP,
    FEED_DELTA_LIMIT,
} = require('./values.cjs');

// ============================================
// LOCAL SQLITE: Session Feed Layer
// ============================================
let sessionDb = null;

// Unix epoch of the last successful Turso delta fetch.
// Persisted across sessions via the feed_session_snapshot singleton in resource-cache.db.
let _lastSyncTimestamp = 0;
let _isDeltaFetchInFlight = false;
let _syncCursor = { global_score: null, updated_at: null };

function initLocalSessionDb() {
    try {
        const userDataPath = app.getPath('userData');
        const dataPath = path.join(userDataPath, 'Data');

        if (!fs.existsSync(dataPath)) {
            fs.mkdirSync(dataPath, { recursive: true });
        }

        const dbPath = path.join(dataPath, 'session_feed.db');
        sessionDb = new Database(dbPath);
        sessionDb.pragma('journal_mode = WAL');
        sessionDb.pragma('synchronous = OFF');
        sessionDb.pragma('temp_store = MEMORY');

        // Create table with new schema
        sessionDb.exec(`
            CREATE TABLE IF NOT EXISTS session_feed (
                id           TEXT    PRIMARY KEY,
                publisher_id TEXT,
                drive_id     TEXT,
                category     TEXT,
                description  TEXT,
                title        TEXT,
                tags         TEXT,    -- comma-separated, e.g. "science,math,physics"
                global_score REAL     DEFAULT 0,
                likes        INTEGER  DEFAULT 0,
                dislikes     INTEGER  DEFAULT 0,
                views        INTEGER  DEFAULT 0,
                created_at   DATETIME,
                updated_at   TEXT
            );
        `);

        // Migration guards for existing installs
        try { sessionDb.exec(`ALTER TABLE session_feed ADD COLUMN tags TEXT`); } catch (_) {}
        try { sessionDb.exec(`ALTER TABLE session_feed ADD COLUMN global_score REAL DEFAULT 0`); } catch (_) {}
        try { sessionDb.exec(`ALTER TABLE session_feed ADD COLUMN updated_at TEXT`); } catch (_) {}
        try { sessionDb.exec(`ALTER TABLE session_feed ADD COLUMN drive_id TEXT`); } catch (_) {}
        try { sessionDb.exec(`ALTER TABLE session_feed ADD COLUMN interacted INTEGER NOT NULL DEFAULT 0`); } catch (_) {}
        
        // Drop legacy columns if they exist (SQLite doesn't support DROP COLUMN before 3.35 — zero them out)
        try { sessionDb.exec(`UPDATE session_feed SET final_score = NULL WHERE final_score IS NOT NULL`); } catch (_) {}
        try { sessionDb.exec(`UPDATE session_feed SET stats_fetched_at = 0 WHERE stats_fetched_at > 0`); } catch (_) {}

        // Now create indices safely after columns are guaranteed to exist
        sessionDb.exec(`
            CREATE INDEX IF NOT EXISTS idx_sf_global_score  ON session_feed(global_score DESC);
            CREATE INDEX IF NOT EXISTS idx_sf_created_at    ON session_feed(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_sf_publisher_id  ON session_feed(publisher_id);
        `);

        // Task 2: Persist sync cursor
        try {
            sessionDb.exec(`CREATE TABLE IF NOT EXISTS sync_cursor (id INTEGER PRIMARY KEY CHECK (id = 1), global_score REAL, updated_at TEXT)`);
            const row = sessionDb.prepare(`SELECT global_score, updated_at FROM sync_cursor WHERE id = 1`).get();
            if (row) {
                _syncCursor.global_score = row.global_score;
                _syncCursor.updated_at = row.updated_at;
            }
        } catch (_) {}

        console.log('[FeedEngine] Local session_feed database ready. Cap:', FEED_LOCAL_CACHE_CAP);

        // Restore last sync timestamp from persistent snapshot
        const snap = resourceCache.getFeedSnapshot();
        if (snap && snap.fetchedAt) {
            _lastSyncTimestamp = snap.fetchedAt;
            console.log(`[FeedEngine] Restored last sync timestamp: ${new Date(_lastSyncTimestamp * 1000).toISOString()}`);
        }
    } catch (err) {
        console.error('[FeedEngine] Failed to initialize local session database:', err);
    }
}

// ============================================
// TURSO: Cloud DB Client
// ============================================

async function getTursoClient() {
    const cfg = vaultManager.getTursoConfig('feed');
    if (!cfg?.url) {
        console.error('[FeedEngine] turso_feed config missing from vault.');
        return null;
    }
    return createClient({ url: cfg.url, authToken: cfg.token || '' });
}

async function getTursoSFClient() {
    const cfg = vaultManager.getTursoConfig('followers');
    if (!cfg?.url) {
        console.error('[FeedEngine] turso_followers config missing from vault.');
        return null;
    }
    return createClient({ url: cfg.url, authToken: cfg.token || '' });
}

// ============================================
// PRIVATE: First-Install Bootstrap
// ============================================

async function _executeWithRetry(turso, queryObj, maxRetries = 3) {
    let attempt = 0;
    while (attempt < maxRetries) {
        try {
            return await turso.execute(queryObj);
        } catch (err) {
            attempt++;
            if (attempt >= maxRetries) throw err;
            const backoff = Math.pow(2, attempt) * 500;
            console.warn(`[FeedEngine] Turso query failed (attempt ${attempt}/${maxRetries}). Retrying in ${backoff}ms...`);
            await new Promise(r => setTimeout(r, backoff));
        }
    }
}

async function _bootstrapInterestsIfEmpty(turso) {
    try {
        if (!sessionDb) return;
        const { c } = sessionDb.prepare('SELECT COUNT(*) as c FROM session_feed').get();
        if (c > 0) return; // Not a first install, table is not empty

        const jwt = vaultManager.getJWT();
        if (!jwt) return;
        const payload = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
        const userId = payload.sub;
        if (!userId) return;

        console.log('[FeedEngine] session_feed is empty on startup. Bootstrapping user interests...');

        const interestRes = await turso.execute({
            sql: `SELECT tag, weight, last_updated FROM user_interests WHERE user_id = ?`,
            args: [userId]
        });
        // category_preferences is deprecated and merged into user_interests with 'cat:' prefix

        const profile = { tag_weights: {}, category_weights: {}, tag_timestamps: {}, pub_affinity: {} };
        for (const row of interestRes.rows) {
            if (row.tag) {
                if (row.tag.startsWith('pub:')) {
                    const pubId = row.tag.slice(4);
                    profile.pub_affinity[pubId] = row.weight;
                } else if (row.tag.startsWith('cat:')) {
                    const catName = row.tag.slice(4);
                    profile.category_weights[catName] = row.weight;
                } else {
                    profile.tag_weights[row.tag] = row.weight;
                    if (row.last_updated) {
                        const parsed = new Date(row.last_updated).getTime();
                        if (!isNaN(parsed)) profile.tag_timestamps[row.tag] = parsed;
                    }
                }
            }
        }

        const script = `
            (function() {
                try {
                    if (localStorage.getItem('orbit_interest_bootstrapped_${userId}')) return;
                    
                    const PROFILE_KEY = 'orbit_user_profile';
                    let _profile = { tag_weights: {}, pub_affinity: {}, category_weights: {}, tag_timestamps: {} };
                    const savedProfile = localStorage.getItem(PROFILE_KEY);
                    if (savedProfile) _profile = { ..._profile, ...JSON.parse(savedProfile) };
                    
                    // Merge in bootstrapped values (local takes precedence if somehow existing)
                    _profile.tag_weights = Object.assign(${JSON.stringify(profile.tag_weights)}, _profile.tag_weights || {});
                    _profile.tag_timestamps = Object.assign(${JSON.stringify(profile.tag_timestamps)}, _profile.tag_timestamps || {});
                    _profile.category_weights = Object.assign(${JSON.stringify(profile.category_weights)}, _profile.category_weights || {});
                    _profile.pub_affinity = Object.assign(${JSON.stringify(profile.pub_affinity)}, _profile.pub_affinity || {});
                    
                    localStorage.setItem(PROFILE_KEY, JSON.stringify(_profile));
                    localStorage.setItem('orbit_interest_bootstrapped_${userId}', 'true');
                    console.log('[InterestDelta] Bootstrapped local permanent profile from Turso.');
                } catch(e) {}
            })();
        `;
        
        const windows = require('electron').BrowserWindow.getAllWindows();
        for (const win of windows) {
            win.webContents.executeJavaScript(script).catch(() => {});
        }
    } catch (err) {
        console.warn('[FeedEngine] Failed to bootstrap interests:', err.message);
    }
}

// ============================================
// PRIVATE: Delta Fetch from Turso
// ============================================

/**
 * Fetches resources from Turso where updated_at > lastSyncTimestamp,
 * ordered by global_score DESC, limited to FEED_DELTA_LIMIT rows.
 * Upserts results into local session_feed table.
 * Updates _lastSyncTimestamp on success.
 *
 * @param {object} turso - Live Turso client
 * @returns {{ count: number, skipped: boolean }}
 */
async function _executeDeltaFetch(turso) {
    if (_isDeltaFetchInFlight) {
        console.log(`[FeedEngine] Delta fetch already in flight, skipping redundant call.`);
        return { count: 0, skipped: true };
    }
    
    const now = Math.floor(Date.now() / 1000);
    const cooldownActive = (now - _lastSyncTimestamp) < FEED_COOLDOWN_SECONDS;

    if (cooldownActive) {
        const ageMin = Math.round((now - _lastSyncTimestamp) / 60);
        const cooldownMin = Math.round(FEED_COOLDOWN_SECONDS / 60);
        console.log(`[FeedEngine] Delta fetch blocked — cooldown active (${ageMin}m / ${cooldownMin}m limit).`);
        return { count: 0, skipped: true };
    }

    _isDeltaFetchInFlight = true;
    try {

    // Convert last sync unix timestamp to ISO string for Turso query
    const sinceIso = _lastSyncTimestamp > 0
        ? new Date(_lastSyncTimestamp * 1000).toISOString()
        : '1970-01-01T00:00:00.000Z';

    console.log(`[FeedEngine] Firing delta fetch. Since: ${sinceIso}, Limit: ${FEED_DELTA_LIMIT}`);

    let sql = `SELECT id, title, description, category, publisher_id, drive_id,
                      tags, global_score, likes, dislikes, views, created_at, updated_at
               FROM resources
               WHERE updated_at > ?`;
    let args = [sinceIso];

    if (_syncCursor.global_score !== null) {
        sql += ` AND (global_score < ? OR (global_score = ? AND updated_at < ?))`;
        args.push(_syncCursor.global_score, _syncCursor.global_score, _syncCursor.updated_at);
    }
    
    sql += ` ORDER BY global_score DESC, updated_at DESC LIMIT ?`;
    args.push(FEED_DELTA_LIMIT);

    const result = await _executeWithRetry(turso, {
        sql: sql,
        args: args,
    });

    const rows = result.rows;
    console.log(`[FeedEngine] Delta fetch returned ${rows.length} row(s).`);

    if (rows.length === 0) {
        _syncCursor = { global_score: null, updated_at: null };
        try { sessionDb.exec(`DELETE FROM sync_cursor WHERE id = 1`); } catch (_) {}
        _lastSyncTimestamp = now;
        resourceCache.saveFeedSnapshot([], now);
        return { count: 0, skipped: false };
    }

    // Upsert into local session_feed
    if (sessionDb) {
        const upsertStmt = sessionDb.prepare(`
            INSERT INTO session_feed
                (id, publisher_id, category, description, title, tags, global_score,
                 likes, dislikes, views, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                publisher_id = excluded.publisher_id,
                category     = excluded.category,
                description  = excluded.description,
                title        = excluded.title,
                tags         = excluded.tags,
                global_score = excluded.global_score,
                likes        = excluded.likes,
                dislikes     = excluded.dislikes,
                views        = excluded.views,
                created_at   = excluded.created_at,
                updated_at   = excluded.updated_at
        `);

        const upsertMany = sessionDb.transaction(items => {
            for (const r of items) {
                upsertStmt.run(
                    String(r.id),
                    r.publisher_id  || null,
                    r.category      || null,
                    r.description   || null,
                    r.title         || null,
                    r.tags          || null,   // store as-is: comma-separated TEXT
                    r.global_score  || 0,
                    r.likes         || 0,
                    r.dislikes      || 0,
                    r.views         || 0,
                    r.created_at    || null,
                    r.updated_at    || null,
                );
            }
        });

        upsertMany(rows);
        console.log(`[FeedEngine] Upserted ${rows.length} item(s) into local session_feed.`);

        // Evict lowest global_score rows when over cap, excluding interacted
        const { count } = sessionDb.prepare(`SELECT COUNT(*) as count FROM session_feed`).get();
        if (count > FEED_LOCAL_CACHE_CAP) {
            const excess = count - FEED_LOCAL_CACHE_CAP;
            sessionDb.prepare(`
                DELETE FROM session_feed
                WHERE id IN (
                    SELECT id FROM session_feed
                    WHERE interacted = 0
                    ORDER BY global_score ASC
                    LIMIT ?
                )
            `).run(excess);
            console.log(`[FeedEngine] Evicted ${excess} low-score row(s) to cap at ${FEED_LOCAL_CACHE_CAP}.`);
        }

        // Also persist to resource-cache.db for thumbnail orchestrator / search cross-use
        const metaRows = rows.map(r => ({
            id:           r.id,
            title:        r.title,
            description:  r.description,
            category:     r.category,
            publisher_id: r.publisher_id,
            created_at:   r.created_at,
            likes:        r.likes    || 0,
            dislikes:     r.dislikes || 0,
            views:        r.views    || 0,
            global_score: r.global_score || 0,
            updated_at:   r.updated_at || null,
        }));
        resourceCache.saveResourceMetaBatch(metaRows);
    }

    if (rows.length === FEED_DELTA_LIMIT) {
        // More items might exist, save cursor for next prefetch
        const last = rows[rows.length - 1];
        _syncCursor = { global_score: last.global_score, updated_at: last.updated_at };
        try { 
            sessionDb.prepare(`INSERT OR REPLACE INTO sync_cursor (id, global_score, updated_at) VALUES (1, ?, ?)`).run(_syncCursor.global_score, _syncCursor.updated_at);
        } catch (_) {}
    } else {
        // We reached the end of the updates
        _syncCursor = { global_score: null, updated_at: null };
        try { sessionDb.exec(`DELETE FROM sync_cursor WHERE id = 1`); } catch (_) {}
        _lastSyncTimestamp = now;
        resourceCache.saveFeedSnapshot([], now);
    }

    return { count: rows.length, skipped: false };
    } finally {
        _isDeltaFetchInFlight = false;
    }
}

// ============================================
// PRIVATE: JS-side local personalization scoring
// ============================================

/**
 * Scores an array of session_feed rows against the user's interest profile.
 * All arithmetic happens in JS; no SQLite CTE needed.
 *
 * Scoring formula per row:
 *   personal_score = global_score
 *     + SUM(tagWeight for each matching tag)
 *     + categoryWeight (if category matches)
 *     + pubAffinityWeight (if publisher matches)
 *
 * @param {object[]} rows         - Raw rows from session_feed
 * @param {object}   tagWeights   - { [tag]: number }
 * @param {object}   pubAffinity  - { [publisher_id]: number }
 * @param {object}   categoryWeights - { [category]: number }
 * @returns {object[]} Rows with `personal_score` appended, sorted desc
 */
function _scoreLocally(rows, tagWeights = {}, pubAffinity = {}, categoryWeights = {}) {
    const hasProfile = (
        Object.keys(tagWeights).length > 0 ||
        Object.keys(pubAffinity).length > 0 ||
        Object.keys(categoryWeights).length > 0
    );

    return rows
        .map(row => {
            let personal = row.global_score || 0;

            if (hasProfile) {
                // Tag weight contribution
                if (row.tags && typeof row.tags === 'string') {
                    for (const tag of row.tags.split(',')) {
                        const t = tag.trim();
                        if (t && tagWeights[t]) {
                            personal += tagWeights[t];
                        }
                    }
                }

                // Category weight contribution
                if (row.category && categoryWeights[row.category]) {
                    personal += categoryWeights[row.category];
                }

                // Publisher affinity boost
                if (row.publisher_id && pubAffinity[row.publisher_id]) {
                    personal += pubAffinity[row.publisher_id] * 0.5; // scaled down vs tag signals
                }
            }

            return { ...row, personal_score: personal };
        })
        .sort((a, b) => b.personal_score - a.personal_score || b.global_score - a.global_score);
}

// ============================================
// IPC HANDLERS
// ============================================
function initFeedEngine() {
    initLocalSessionDb();

    // ── feed:fetch-delta ─────────────────────────────────────────────────────
    // Fires a delta fetch from Turso (updated_at > last_sync) and upserts into
    // local session_feed. Respects the 165-minute cooldown.
    // Returns { success, count, skipped } — does NOT return items directly.
    ipcMain.handle('feed:fetch-delta', async () => {
        try {
            const turso = await getTursoClient();
            if (!turso) return { success: false, error: 'Turso client not configured' };

            // First-install bootstrap check (runs silently before fetch)
            await _bootstrapInterestsIfEmpty(turso);

            const result = await _executeDeltaFetch(turso);
            return { success: true, ...result };
        } catch (err) {
            console.warn('[FeedEngine] Delta fetch completely failed, falling back to local cache. Error:', err.message);
            return { success: true, count: 0, skipped: true };
        }
    });

    // ── feed:get-ranked-page ─────────────────────────────────────────────────
    // Reads from local session_feed, applies JS-side personalization scoring,
    // returns a sorted page of items.
    // Caller passes { limit, offset, tagWeights, pubAffinity, categoryWeights }.
    ipcMain.handle('feed:get-ranked-page', async (event, {
        limit = 50,
        offset = 0,
        tagWeights = {},
        pubAffinity = {},
        categoryWeights = {},
    } = {}) => {
        try {
            if (!sessionDb) return { success: false, error: 'Local DB not initialized' };

            // Fetch a window of rows from local cache, ordered by global_score as base
            // We fetch a broader window (offset + limit * 3) to give the scorer enough
            // material to find the best personal matches from the right page range.
            const fetchLimit = Math.min(offset + limit * 3, FEED_LOCAL_CACHE_CAP);

            const rawRows = sessionDb.prepare(`
                SELECT id, publisher_id, category, description, title,
                       tags, global_score, likes, dislikes, views, created_at
                FROM session_feed
                ORDER BY global_score DESC
                LIMIT ?
            `).all(fetchLimit);

            // Score and re-rank in JS
            const scored = _scoreLocally(rawRows, tagWeights, pubAffinity, categoryWeights);

            // Apply pagination on the scored result
            const page = scored.slice(offset, offset + limit);

            return { success: true, items: page, total: rawRows.length };
        } catch (err) {
            console.error('[FeedEngine] Error in feed:get-ranked-page:', err);
            return { success: false, error: err.message };
        }
    });

    // ── feed:maybe-prefetch ──────────────────────────────────────────────────
    // Called by the renderer when the user scrolls past 80% of the local cache.
    // Silently triggers a delta fetch if the cooldown has expired.
    // Non-blocking: returns immediately with { triggered } and runs fetch in bg.
    ipcMain.handle('feed:maybe-prefetch', async () => {
        try {
            const now = Math.floor(Date.now() / 1000);
            const cooldownActive = (now - _lastSyncTimestamp) < FEED_COOLDOWN_SECONDS;

            if (cooldownActive) {
                return { success: true, triggered: false };
            }

            // Fire in background — do not await
            getTursoClient().then(turso => {
                if (!turso) return;
                _executeDeltaFetch(turso).catch(err =>
                    console.warn('[FeedEngine] Background prefetch error:', err.message)
                );
            }).catch(err => {
                console.warn('[FeedEngine] feed:maybe-prefetch Turso client error:', err.message);
            });

            console.log('[FeedEngine] 80% prefetch triggered.');
            return { success: true, triggered: true };
        } catch (err) {
            console.error('[FeedEngine] Error in feed:maybe-prefetch:', err);
            return { success: false, error: err.message };
        }
    });

    // ── feed:get-snapshot ────────────────────────────────────────────────────
    ipcMain.handle('feed:get-snapshot', () => {
        try {
            const now = Math.floor(Date.now() / 1000);
            const ageSeconds = now - _lastSyncTimestamp;
            const cooldownActive = ageSeconds < FEED_COOLDOWN_SECONDS;

            let localCount = 0;
            if (sessionDb) {
                const row = sessionDb.prepare(`SELECT COUNT(*) as count FROM session_feed`).get();
                localCount = row?.count || 0;
            }

            return {
                success: true,
                cooldownActive,
                ageSeconds,
                localCount,
                lastSyncTimestamp: _lastSyncTimestamp,
            };
        } catch (err) {
            console.warn('[FeedEngine] feed:get-snapshot error:', err.message);
            return { success: false, cooldownActive: false, ageSeconds: 0, localCount: 0, lastSyncTimestamp: 0 };
        }
    });

    // ── resources:fetch-by-ids ───────────────────────────────────────────────
    // Two-phase: local resource-cache.db first, then Turso for any misses.
    ipcMain.handle('resources:fetch-by-ids', async (event, { ids = [] } = {}) => {
        try {
            if (!ids || ids.length === 0) return { success: true, items: [] };

            // Phase 1: local cache
            const cachedRows  = resourceCache.getResourcesByIds(ids.map(id => String(id)));
            const cachedIdSet = new Set(cachedRows.map(r => String(r.id)));
            const missingIds  = ids.filter(id => !cachedIdSet.has(String(id)));

            let tursoRows = [];
            if (missingIds.length > 0) {
                console.log(`[FeedEngine] resources:fetch-by-ids — ${cachedRows.length} from cache, ${missingIds.length} from Turso.`);

                const turso = await getTursoClient();
                if (!turso) {
                    console.warn('[FeedEngine] resources:fetch-by-ids: Turso unavailable, returning cached only.');
                } else {
                    const placeholders = missingIds.map(() => '?').join(', ');
                    const result = await turso.execute({
                        sql:  `SELECT id, title, description, category, publisher_id,
                                      drive_id, tags, global_score, likes, dislikes, views, created_at, updated_at
                               FROM resources WHERE id IN (${placeholders})`,
                        args: missingIds.map(id => Number(id)),
                    });
                    tursoRows = result.rows;

                    if (tursoRows.length > 0) {
                        resourceCache.saveResourceMetaBatch(tursoRows.map(r => ({
                            id:           r.id,
                            title:        r.title,
                            description:  r.description,
                            category:     r.category,
                            publisher_id: r.publisher_id,
                            created_at:   r.created_at,
                            likes:        r.likes    || 0,
                            dislikes:     r.dislikes || 0,
                            views:        r.views    || 0,
                            global_score: r.global_score || 0,
                            updated_at:   r.updated_at || null,
                        })));
                    }
                }
            } else {
                console.log(`[FeedEngine] resources:fetch-by-ids — all ${ids.length} from local cache.`);
            }

            // Merge and preserve caller's order
            const allRows = [...cachedRows, ...tursoRows];
            const rowMap  = new Map(allRows.map(r => [String(r.id), r]));
            const ordered = ids.map(id => rowMap.get(String(id))).filter(Boolean);

            return { success: true, items: ordered };
        } catch (err) {
            console.error('[FeedEngine] Error in resources:fetch-by-ids:', err);
            return { success: false, error: err.message };
        }
    });

    // ── feed:sync-interests ──────────────────────────────────────────────────
    // Upload-only. Upserts user interest deltas to Turso.
    // Called by interestSync.js via IPC every 40 minutes.
    ipcMain.handle('feed:sync-interests', async (event, payload) => {
        try {
            const turso = await getTursoClient();
            if (!turso) return { success: false, error: 'Turso client not configured' };

            const { userId, tagWeights = {}, pubAffinity = {}, categories = {}, resourceUpdates = {} } = payload;
            if (!userId) return { success: false, error: 'Missing userId' };

            const queries = [];

            // 1. Upsert Tags (decay-weighted)
            for (const [tag, weight] of Object.entries(tagWeights)) {
                queries.push({
                    sql: `INSERT INTO user_interests (user_id, tag, weight)
                          VALUES (?, ?, ?)
                          ON CONFLICT(user_id, tag)
                          DO UPDATE SET weight = (user_interests.weight * 0.9) + excluded.weight`,
                    args: [userId, tag, weight]
                });
            }

            // 2. Upsert Publisher Affinity (now inside user_interests as pub:...)
            for (const [pubId, weight] of Object.entries(pubAffinity)) {
                queries.push({
                    sql: `INSERT INTO user_interests (user_id, tag, weight)
                          VALUES (?, ?, ?)
                          ON CONFLICT(user_id, tag)
                          DO UPDATE SET weight = (user_interests.weight * 0.9) + excluded.weight`,
                    args: [userId, `pub:${pubId}`, weight]
                });
            }

            // 3. Upsert Categories (decay-weighted, merged into user_interests as cat:...)
            for (const [cat, score] of Object.entries(categories)) {
                queries.push({
                    sql: `INSERT INTO user_interests (user_id, tag, weight)
                          VALUES (?, ?, ?)
                          ON CONFLICT(user_id, tag)
                          DO UPDATE SET weight = (user_interests.weight * 0.9) + excluded.weight`,
                    args: [userId, `cat:${cat}`, score]
                });
            }

            // 4. Increment Resource Stats
            for (const [resourceId, stats] of Object.entries(resourceUpdates)) {
                if (stats.views > 0 || stats.likes > 0 || stats.dislikes > 0) {
                    queries.push({
                        sql: `UPDATE resources
                              SET views    = COALESCE(views, 0) + ?,
                                  likes    = COALESCE(likes, 0) + ?,
                                  dislikes = COALESCE(dislikes, 0) + ?
                              WHERE id = ?`,
                        args: [stats.views, stats.likes, stats.dislikes, resourceId]
                    });
                }
            }

            if (queries.length > 0) {
                await turso.batch(queries);
            }

            // 5. Enforce tag cap per user (Normal tags)
            await turso.execute({
                sql: `DELETE FROM user_interests
                      WHERE user_id = ?
                      AND tag NOT LIKE 'pub:%'
                      AND tag NOT IN (
                          SELECT tag FROM user_interests
                          WHERE user_id = ?
                          AND tag NOT LIKE 'pub:%'
                          ORDER BY weight DESC
                          LIMIT ${USER_INTERESTS_MAX_TAGS}
                      )`,
                args: [userId, userId]
            });

            // 6. Enforce publisher cap per user (Max 6)
            await turso.execute({
                sql: `DELETE FROM user_interests
                      WHERE user_id = ?
                      AND tag LIKE 'pub:%'
                      AND tag NOT IN (
                          SELECT tag FROM user_interests
                          WHERE user_id = ?
                          AND tag LIKE 'pub:%'
                          ORDER BY weight DESC
                          LIMIT 6
                      )`,
                args: [userId, userId]
            });

            return { success: true };
        } catch (err) {
            console.error('[FeedEngine] Error in feed:sync-interests:', err);
            return { success: false, error: err.message };
        }
    });

    // ── social:sync-batch ────────────────────────────────────────────────────
    // Upload-only. Syncs follow/unfollow actions to Turso followers DB.
    ipcMain.handle('social:sync-batch', async (event, { followerId, actions = {} }) => {
        try {
            const tursoSF = await getTursoSFClient();
            if (!tursoSF) return { success: false, error: 'Turso SF client not configured' };

            const queries = [];
            for (const [publisherId, action] of Object.entries(actions)) {
                if (action === 'follow') {
                    queries.push({
                        sql: `INSERT INTO follows (follower_id, following_id) VALUES (?, ?) ON CONFLICT DO NOTHING`,
                        args: [followerId, publisherId]
                    });
                } else if (action === 'unfollow') {
                    queries.push({
                        sql: `DELETE FROM follows WHERE follower_id = ? AND following_id = ?`,
                        args: [followerId, publisherId]
                    });
                }
            }

            if (queries.length > 0) {
                await tursoSF.batch(queries);
            }

            return { success: true };
        } catch (err) {
            console.error('[FeedEngine] Error in social:sync-batch:', err);
            return { success: false, error: err.message };
        }
    });

    // ── feed:get-raw-profile ─────────────────────────────────────────────────
    // Returns the user's interest profile from local state only (no Turso call).
    // The renderer passes in the current interestDelta snapshot directly.
    // This handler is now a passthrough: it formats the renderer-provided data
    // into the canonical profile shape for any UI that needs it.
    ipcMain.handle('feed:get-raw-profile', async (event, { tagWeights = {}, pubAffinity = {}, categoryWeights = {} } = {}) => {
        try {
            return {
                success: true,
                profile: {
                    tag_weights:      tagWeights,
                    pub_affinity:     pubAffinity,
                    category_weights: categoryWeights,
                    session_type:     'Local',
                    last_synced_at:   _lastSyncTimestamp * 1000,
                    updated_at:       Date.now(),
                }
            };
        } catch (err) {
            console.error('[FeedEngine] Error in feed:get-raw-profile:', err);
            return { success: false, error: err.message };
        }
    });
}

module.exports = {
    initFeedEngine
};
