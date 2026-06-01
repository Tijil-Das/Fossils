const { ipcMain, app } = require('electron');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const { createClient } = require('@libsql/client');
const vaultManager = require('./vaultManager.cjs');
const resourceCache = require('./resourceCache.cjs');

const {
    SESSION_FEED_MAX_ROWS,
    USER_INTERESTS_MAX_TAGS,
    FEED_INTEREST_SNAPSHOT_TAGS,
    FEED_FRESHNESS_DAYS,
    FEED_COOLDOWN_SECONDS,
    STATS_STALE_SECONDS,
} = require('./values.cjs');

// ============================================
// STATE: Main Process Memory Store
// ============================================
let currentSessionProfile = {
    topTags: [],
    followedPublishers: new Set(),
    categoryScores: new Map()
};

// ============================================
// LOCAL SQLITE: Session Layer
// ============================================
let sessionDb = null;

function initLocalSessionDb() {
    try {
        const userDataPath = app.getPath('userData');
        const dataPath = path.join(userDataPath, 'Data');
        
        if (!fs.existsSync(dataPath)) {
            fs.mkdirSync(dataPath, { recursive: true });
        }

        const dbPath = path.join(dataPath, 'session_feed.db');
        sessionDb = new Database(dbPath);

        // Create table
        sessionDb.exec(`
            CREATE TABLE IF NOT EXISTS session_feed (
                id INTEGER PRIMARY KEY,
                publisher_id TEXT,
                category TEXT,
                description TEXT,
                title TEXT,
                likes INTEGER DEFAULT 0,
                dislikes INTEGER DEFAULT 0,
                views INTEGER DEFAULT 0,
                created_at DATETIME,
                final_score REAL,
                stats_fetched_at INTEGER DEFAULT 0
            );

            CREATE INDEX IF NOT EXISTS idx_sf_final_score  ON session_feed(final_score ASC);
            CREATE INDEX IF NOT EXISTS idx_sf_created_at   ON session_feed(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_sf_publisher_id ON session_feed(publisher_id);
        `);

        // Migration guard for stats_fetched_at on existing session_feed tables
        try { sessionDb.exec(`ALTER TABLE session_feed ADD COLUMN stats_fetched_at INTEGER DEFAULT 0`); } catch (_) {}

        console.log('[FeedEngine] Local SQLite session_feed.db initialized.');
    } catch (err) {
        console.error('[FeedEngine] Failed to initialize local session database:', err);
    }
}

function wipeLocalSessionFeed() {
    if (!sessionDb) return;
    try {
        sessionDb.exec(`DELETE FROM session_feed`);
        console.log('[FeedEngine] Local session_feed table wiped.');
    } catch (err) {
        console.error('[FeedEngine] Failed to wipe local session_feed:', err);
    }
}

// ============================================
// TURSO: Cloud DB Client — no singleton caching;
// fresh client per call, token decrypted in-scope.
// ============================================

async function getTursoClient() {
    const cfg = vaultManager.getTursoConfig('feed');
    if (!cfg?.url) {
        console.error('[FeedEngine] turso_feed config missing from vault — triggering re-login.');
        return null;
    }
    return createClient({ url: cfg.url, authToken: cfg.token || '' });
}

async function getTursoSFClient() {
    const cfg = vaultManager.getTursoConfig('followers');
    if (!cfg?.url) {
        console.error('[FeedEngine] turso_followers config missing from vault — triggering re-login.');
        return null;
    }
    return createClient({ url: cfg.url, authToken: cfg.token || '' });
}

// ============================================
// PRIVATE: Stats Staleness Refresh
// ============================================

/**
 * Re-fetches likes/dislikes/views from Turso for any resource IDs whose
 * stats_fetched_at is older than STATS_STALE_SECONDS. Updates both
 * session_feed and resource-cache.db. Called only when the cooldown is active.
 *
 * @param {number[]} ids      - Resource IDs from the current snapshot
 * @param {object}   turso    - Live Turso client
 */
async function _refreshStaleStats(ids, turso) {
    if (!ids || ids.length === 0 || !sessionDb) return;

    const now = Math.floor(Date.now() / 1000);
    const staleThreshold = now - STATS_STALE_SECONDS;

    // Find stale IDs from session_feed
    const ph  = ids.map(() => '?').join(', ');
    const staleRows = sessionDb.prepare(
        `SELECT id FROM session_feed WHERE id IN (${ph}) AND (stats_fetched_at IS NULL OR stats_fetched_at < ?)`
    ).all(...ids, staleThreshold);

    if (staleRows.length === 0) {
        console.log('[FeedEngine] _refreshStaleStats: all stats are fresh, skipping Turso call.');
        return;
    }

    const staleIds = staleRows.map(r => r.id);
    console.log(`[FeedEngine] _refreshStaleStats: refreshing stats for ${staleIds.length} resource(s).`);

    try {
        const phS = staleIds.map(() => '?').join(', ');
        const res = await turso.execute({
            sql:  `SELECT id, likes, dislikes, views FROM resources WHERE id IN (${phS})`,
            args: staleIds,
        });

        if (!res.rows.length) return;

        // Update session_feed (bulk)
        const updateStmt = sessionDb.prepare(
            `UPDATE session_feed SET likes = ?, dislikes = ?, views = ?, stats_fetched_at = ? WHERE id = ?`
        );
        const updateMany = sessionDb.transaction(rows => {
            for (const r of rows) {
                updateStmt.run(r.likes || 0, r.dislikes || 0, r.views || 0, now, r.id);
            }
        });
        updateMany(res.rows);

        // Persist to resource-cache.db as well
        resourceCache.saveResourceStatsBatch(res.rows.map(r => ({
            id:       r.id,
            likes:    r.likes    || 0,
            dislikes: r.dislikes || 0,
            views:    r.views    || 0,
        })));

        console.log(`[FeedEngine] _refreshStaleStats: updated ${res.rows.length} row(s).`);
    } catch (err) {
        console.warn('[FeedEngine] _refreshStaleStats Turso error (non-fatal):', err.message);
    }
}

// ============================================
// IPC HANDLERS
// ============================================
function initFeedEngine() {
    initLocalSessionDb();

    // ── feed:get-snapshot — renderer reads this to quickly know if local serve is likely ──
    ipcMain.handle('feed:get-snapshot', () => {
        try {
            return { success: true, ...resourceCache.getFeedSnapshot() };
        } catch (err) {
            console.warn('[FeedEngine] feed:get-snapshot error:', err.message);
            return { success: false, resourceIds: [], fetchedAt: 0 };
        }
    });

    ipcMain.handle('feed:fetch-page', async (event, { userId, page = 1, cursor = null }) => {
        try {
            console.log(`[FeedEngine] feed:fetch-page requested. Page: ${page}, Cursor:`, cursor);
            const turso = await getTursoClient();
            
            if (!turso) {
                return { success: false, error: 'Turso client not configured' };
            }

            // ── 45-min Cooldown Guard (page 1 only) ────────────────────────────
            if (page === 1) {
                const snapshot   = resourceCache.getFeedSnapshot();
                const now        = Math.floor(Date.now() / 1000);
                const ageSeconds = now - snapshot.fetchedAt;

                if (ageSeconds < FEED_COOLDOWN_SECONDS && snapshot.resourceIds.length > 0) {
                    console.log(`[FeedEngine] Cooldown active (${Math.round(ageSeconds / 60)}m old, < ${FEED_COOLDOWN_SECONDS / 60}m limit). Serving from local.`);

                    // Refresh stale stats in the background (non-blocking)
                    _refreshStaleStats(snapshot.resourceIds, turso).catch(e =>
                        console.warn('[FeedEngine] Background stats refresh error:', e.message)
                    );

                    return {
                        success:         true,
                        nextCursor:      null,
                        servedFromCache: true,
                    };
                }
            }

            // Full cloud fetch path — reached only when cooldown is NOT active
            if (page === 1) {
                wipeLocalSessionFeed();
                
                // 1. Fetch Interest Snapshot
                console.log(`[FeedEngine] Fetching Interest Snapshot for user ${userId}`);
                const snapshotResult = await turso.execute({
                    sql: `
                        SELECT * FROM (
                            SELECT 'interest' as type, tag, weight, NULL as category, NULL as publisher_id 
                            FROM user_interests 
                            WHERE user_id = ? 
                            ORDER BY weight DESC LIMIT 50
                        )
                        UNION ALL
                        SELECT * FROM (
                            SELECT 'follow' as type, NULL, NULL, NULL, publisher_id 
                            FROM user_follows 
                            WHERE user_id = ? LIMIT 500
                        )
                        UNION ALL
                        SELECT * FROM (
                            SELECT 'category' as type, NULL, NULL, category, score 
                            FROM category_preferences 
                            WHERE user_id = ? LIMIT 50
                        );
                    `,
                    args: [userId, userId, userId]
                });

                currentSessionProfile.topTags = [];
                currentSessionProfile.followedPublishers.clear();
                currentSessionProfile.categoryScores.clear();

                for (const row of snapshotResult.rows) {
                    if (row.type === 'interest') {
                        currentSessionProfile.topTags.push({ tag: row.tag, weight: row.weight });
                    } else if (row.type === 'follow') {
                        currentSessionProfile.followedPublishers.add(row.publisher_id);
                    } else if (row.type === 'category') {
                        currentSessionProfile.categoryScores.set(row.category, row.score);
                    }
                }
                
                // Keep top FEED_INTEREST_SNAPSHOT_TAGS tags to drive the pre-filter in the next query
                currentSessionProfile.topTags = currentSessionProfile.topTags.slice(0, FEED_INTEREST_SNAPSHOT_TAGS);
            }

            // 2. Format Keyset Cursor
            const lastScore = cursor && cursor.last_score !== undefined ? cursor.last_score : null;
            let lastTimestamp = cursor && cursor.last_timestamp ? cursor.last_timestamp : null;
            
            // Ensure last_timestamp is an ISO 8601 string, not a raw date object
            if (lastTimestamp && typeof lastTimestamp !== 'string') {
                try {
                    lastTimestamp = new Date(lastTimestamp).toISOString();
                } catch(e) {
                    console.warn('[FeedEngine] Invalid cursor timestamp format', lastTimestamp);
                    lastTimestamp = null;
                }
            }

            // 3. Fetch feed items
            let feedQuery = '';
            let feedArgs = [];

            if (currentSessionProfile.topTags.length === 0) {
                // Cold Start Logic: Global Trending
                console.log('[FeedEngine] Cold Start: Fetching general items.');
                feedQuery = `
                    SELECT * FROM (
                        SELECT
                            r.id, r.title, r.description, r.category,
                            r.publisher_id, r.drive_id,
                            (SELECT GROUP_CONCAT(tag) FROM resource_tags WHERE resource_id = r.id) as tags,
                            r.likes, r.dislikes, r.views, r.created_at,
                        (COALESCE(tc.trending_score, 0) * (1.0 + (CAST(COALESCE(r.likes, 0) AS REAL) - COALESCE(r.dislikes, 0)) / (COALESCE(r.likes, 0) + COALESCE(r.dislikes, 0) + 10)) / (LOG10(ABS(JULIANDAY('now') - JULIANDAY(r.created_at)) + 1.1) * 2.3025)) as final_score
                        FROM resources r
                        LEFT JOIN trending_cache tc ON r.id = tc.resource_id
                        WHERE r.created_at >= date('now', '-' || ? || ' days')
                    ) scored_results
                    WHERE (
                        ? IS NULL 
                        OR (final_score < ?) 
                        OR (final_score = ? AND created_at < ?)
                    )
                    ORDER BY final_score DESC, created_at DESC
                    LIMIT 50;
                `;
                feedArgs = [FEED_FRESHNESS_DAYS, lastScore, lastScore, lastScore, lastTimestamp];
            } else {
                // Complex Scoring Query
                console.log('[FeedEngine] Executing Personalized Scoring Query');
                const topTags = currentSessionProfile.topTags;
                const followedPubs = currentSessionProfile.followedPublishers.size > 0 ? Array.from(currentSessionProfile.followedPublishers) : ['__empty__'];
                const catScores = currentSessionProfile.categoryScores.size > 0 ? Array.from(currentSessionProfile.categoryScores.entries()) : [['__empty__', 0]];

                const tagValues = topTags.map(() => '(?, ?)').join(', ');
                const tagArgs = topTags.flatMap(t => [t.tag, t.weight]);

                const pubValues = followedPubs.map(() => '(?)').join(', ');
                const pubArgs = followedPubs;

                const catValues = catScores.map(() => '(?, ?)').join(', ');
                const catArgs = catScores.flatMap(([cat, score]) => [cat, score]);

                feedQuery = `
                    WITH 
                    mem_tags(tag, weight) AS (
                        VALUES ${tagValues}
                    ),
                    mem_follows(pub_id) AS (
                        VALUES ${pubValues}
                    ),
                    mem_categories(cat, score) AS (
                        VALUES ${catValues}
                    )

                    SELECT * FROM (
                        SELECT 
                            r.id, r.title, r.description, r.category,
                            r.publisher_id, r.drive_id,
                            (SELECT GROUP_CONCAT(tag) FROM resource_tags WHERE resource_id = r.id) as tags,
                            r.likes, r.dislikes, r.views, r.created_at,
                            (
                                (
                                    (COALESCE(tag_scores.total_weight, 0) + COALESCE(cat_prefs.score, 0)) 
                                    * CASE WHEN f.pub_id IS NOT NULL THEN 1.5 ELSE 1.0 END
                                ) 
                                * (1.0 + (COALESCE(tc.trending_score, 0) * 0.1)) 
                                * (1.0 + (CAST(COALESCE(r.likes, 0) AS REAL) - COALESCE(r.dislikes, 0)) / (COALESCE(r.likes, 0) + COALESCE(r.dislikes, 0) + 10))
                                / (LOG10(ABS(JULIANDAY('now') - JULIANDAY(r.created_at)) + 1.1) * 2.3025) 
                            ) as final_score
                        FROM resources r
                        INNER JOIN (
                            SELECT resource_id, SUM(weight) as total_weight
                            FROM resource_tags
                            JOIN mem_tags ON resource_tags.tag = mem_tags.tag
                            GROUP BY resource_id
                        ) tag_scores ON r.id = tag_scores.resource_id
                        LEFT JOIN mem_categories cat_prefs ON r.category = cat_prefs.cat
                        LEFT JOIN mem_follows f ON r.publisher_id = f.pub_id
                        LEFT JOIN trending_cache tc ON r.id = tc.resource_id
                        WHERE r.created_at >= date('now', '-' || ? || ' days')
                    ) scored_results
                    WHERE (
                        ? IS NULL 
                        OR (final_score < ?) 
                        OR (final_score = ? AND created_at < ?)
                    )
                    ORDER BY final_score DESC, created_at DESC
                    LIMIT 50;
                `;

                feedArgs = [
                    ...tagArgs,
                    ...pubArgs,
                    ...catArgs,
                    lastScore, lastScore, lastScore, lastTimestamp,
                    FEED_FRESHNESS_DAYS
                ];
            }

            const itemsResult = await turso.execute({
                sql: feedQuery,
                args: feedArgs
            });

            let items = itemsResult.rows;
            
            if (currentSessionProfile.topTags.length > 0) {
                console.log(`[FeedEngine] Fetch A (Relevant) returned ${items.length} items.`);
            }

            // 3.5 Stitched Feed: General Fill (Fetch B)
            if (currentSessionProfile.topTags.length > 0 && items.length < 50) {
                const fillLimit = 50 - items.length;
                console.log(`[FeedEngine] Fetch B (General) required to fill ${fillLimit} items.`);
                const topTags = currentSessionProfile.topTags.map(t => t.tag);
                const tagPlaceholders = topTags.map(() => '?').join(', ');
                
                const fillQuery = `
                    SELECT * FROM (
                        SELECT
                            r.id, r.title, r.description, r.category,
                            r.publisher_id, r.drive_id,
                            (SELECT GROUP_CONCAT(tag) FROM resource_tags WHERE resource_id = r.id) as tags,
                            r.likes, r.dislikes, r.views, r.created_at,
                            (COALESCE(tc.trending_score, 0) / (LOG10(ABS(JULIANDAY('now') - JULIANDAY(r.created_at)) + 1.1) * 2.3025)) as final_score
                        FROM resources r
                        LEFT JOIN trending_cache tc ON r.id = tc.resource_id
                        LEFT JOIN (
                            SELECT DISTINCT resource_id FROM resource_tags WHERE tag IN (${tagPlaceholders})
                        ) already_shown ON r.id = already_shown.resource_id
                        WHERE already_shown.resource_id IS NULL
                        AND r.created_at >= date('now', '-' || ? || ' days')
                    ) scored_results
                    WHERE (
                        ? IS NULL 
                        OR (final_score < ?) 
                        OR (final_score = ? AND created_at < ?)
                    )
                    ORDER BY final_score DESC, created_at DESC
                    LIMIT ?;
                `;
                
                const fillArgs = [
                    ...topTags,
                    FEED_FRESHNESS_DAYS,
                    lastScore, lastScore, lastScore, lastTimestamp,
                    fillLimit
                ];

                const fillResult = await turso.execute({
                    sql: fillQuery,
                    args: fillArgs
                });

                items = items.concat(fillResult.rows);
            }

            // 4. Write to local session_feed table
            if (sessionDb && items.length > 0) {
                const insertStmt = sessionDb.prepare(`
                    INSERT OR REPLACE INTO session_feed 
                    (id, publisher_id, category, description, title, likes, dislikes, views, created_at, final_score, stats_fetched_at) 
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `);
                
                const insertMany = sessionDb.transaction((items) => {
                    for (const item of items) {
                        insertStmt.run(
                            item.id,
                            item.publisher_id,
                            item.category,
                            item.description,
                            item.title,
                            item.likes || 0,
                            item.dislikes || 0,
                            item.views || 0,
                            item.created_at,
                            item.final_score || 0,
                            Math.floor(Date.now() / 1000),  // stats_fetched_at = now (just fetched from Turso)
                        );
                    }
                });
                
                insertMany(items);
                console.log(`[FeedEngine] Inserted ${items.length} items into local session_feed.`);
                
                // Smart Local Janitor
                const countRow = sessionDb.prepare(`SELECT COUNT(*) as count FROM session_feed`).get();
                if (countRow.count > SESSION_FEED_MAX_ROWS) {
                    const excess = countRow.count - SESSION_FEED_MAX_ROWS;
                    sessionDb.prepare(`
                        DELETE FROM session_feed 
                        WHERE id IN (
                            SELECT id FROM session_feed 
                            ORDER BY final_score ASC 
                            LIMIT ?
                        )
                    `).run(excess);
                    console.log(`[FeedEngine] Smart Local Janitor: Evicted ${excess} low-score items to cap at ${SESSION_FEED_MAX_ROWS}.`);
                }
            }

            // Construct next cursor
            let nextCursor = null;
            if (items.length === 50) {
                const lastItem = items[items.length - 1];
                let isoCreated = lastItem.created_at;
                
                // Enforce ISO format for next cursor timestamp
                if (typeof isoCreated !== 'string' || !isoCreated.includes('T')) {
                    try {
                        isoCreated = new Date(isoCreated).toISOString();
                    } catch(e) {}
                }
                
                nextCursor = {
                    last_score: lastItem.final_score,
                    last_timestamp: isoCreated
                };
            }

            // Snapshot: persist ordered IDs + fetch timestamp for the cooldown guard.
            // Only snapshot on page 1 (the initial full cloud fetch).
            if (page === 1 && sessionDb) {
                const snapshotIds = sessionDb.prepare(
                    `SELECT id FROM session_feed ORDER BY final_score DESC`
                ).all().map(r => r.id);
                resourceCache.saveFeedSnapshot(snapshotIds, Math.floor(Date.now() / 1000));

                // Also persist metadata of newly fetched resources to resource-cache.db
                // so fetch-by-ids and search results can find them locally.
                const metaRows = items.map(item => ({
                    id:           item.id,
                    title:        item.title,
                    description:  item.description,
                    category:     item.category,
                    publisher_id: item.publisher_id,
                    created_at:   item.created_at,
                    likes:        item.likes    || 0,
                    dislikes:     item.dislikes || 0,
                    views:        item.views    || 0,
                }));
                resourceCache.saveResourceMetaBatch(metaRows);
            }

            return { success: true, nextCursor: nextCursor, servedFromCache: false };
            
        } catch (err) {
            console.error('[FeedEngine] Error in feed:fetch-page:', err);
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle('feed:get-local-results', async (event, { limit = 50, offset = 0 } = {}) => {
        try {
            if (!sessionDb) return { success: false, error: 'Local DB not initialized' };
            
            const stmt = sessionDb.prepare(`
                SELECT * FROM session_feed 
                ORDER BY final_score DESC 
                LIMIT ? OFFSET ?
            `);
            const items = stmt.all(limit, offset);
            return { success: true, items };
        } catch (err) {
            console.error('[FeedEngine] Error in feed:get-local-results:', err);
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle('resources:fetch-by-ids', async (event, { ids = [] } = {}) => {
        try {
            if (!ids || ids.length === 0) return { success: true, items: [] };

            // ── Phase 1: Local cache check (resource-cache.db) ──────────────────
            const cachedRows    = resourceCache.getResourcesByIds(ids.map(id => String(id)));
            const cachedIdSet   = new Set(cachedRows.map(r => String(r.id)));
            const missingIds    = ids.filter(id => !cachedIdSet.has(String(id)));

            let tursoRows = [];
            if (missingIds.length > 0) {
                console.log(`[FeedEngine] resources:fetch-by-ids — ${cachedRows.length} from cache, ${missingIds.length} from Turso.`);

                // ── Phase 2: Turso for missing rows only ────────────────────────
                const turso = await getTursoClient();
                if (!turso) {
                    console.warn('[FeedEngine] resources:fetch-by-ids: Turso unavailable, returning cached only.');
                } else {
                    const placeholders = missingIds.map(() => '?').join(', ');
                    const result = await turso.execute({
                        sql:  `SELECT id, title, description, category, publisher_id,
                                      drive_id, (SELECT GROUP_CONCAT(tag) FROM resource_tags WHERE resource_id = resources.id) as tags, likes, dislikes, views, created_at
                               FROM resources WHERE id IN (${placeholders})`,
                        args: missingIds.map(id => Number(id)),
                    });
                    tursoRows = result.rows;

                    // ── Phase 3: Persist to resource-cache.db ──────────────────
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
                        })));
                    }
                }
            } else {
                console.log(`[FeedEngine] resources:fetch-by-ids — all ${ids.length} from local cache.`);
            }

            // ── Phase 4: Merge, preserve caller's rank order ────────────────────
            const allRows = [...cachedRows, ...tursoRows];
            const rowMap  = new Map(allRows.map(r => [String(r.id), r]));
            const ordered = ids.map(id => rowMap.get(String(id))).filter(Boolean);

            return { success: true, items: ordered };
        } catch (err) {
            console.error('[FeedEngine] Error in resources:fetch-by-ids:', err);
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle('feed:sync-interests', async (event, payload) => {
        try {
            const turso = await getTursoClient();
            if (!turso) return { success: false, error: 'Turso client not configured' };
            
            const { userId, tagWeights = {}, pubAffinity = {}, categories = {}, resourceUpdates = {} } = payload;
            if (!userId) return { success: false, error: 'Missing userId' };

            const queries = [];
            
            // 1. Upsert Tags
            for (const [tag, weight] of Object.entries(tagWeights)) {
                queries.push({
                    sql: `INSERT INTO user_interests (user_id, tag, weight) 
                          VALUES (?, ?, ?) 
                          ON CONFLICT(user_id, tag) 
                          DO UPDATE SET weight = (user_interests.weight * 0.9) + excluded.weight`,
                    args: [userId, tag, weight]
                });
            }

            // 2. Upsert Publisher Follows (assuming similar weight logic, or simple insert)
            // Wait, the prompt says "user_follows", the previous SQL was:
            // SELECT 'follow' as type, NULL, NULL, NULL, publisher_id FROM user_follows WHERE user_id = ?
            // Typically follows don't have weight, but maybe they do? Or just INSERT OR IGNORE.
            for (const [pubId, weight] of Object.entries(pubAffinity)) {
                queries.push({
                    sql: `INSERT INTO user_follows (user_id, publisher_id) 
                          VALUES (?, ?) 
                          ON CONFLICT(user_id, publisher_id) DO NOTHING`,
                    args: [userId, pubId]
                });
            }

            // 3. Upsert Categories (if provided)
            for (const [cat, score] of Object.entries(categories)) {
                queries.push({
                    sql: `INSERT INTO category_preferences (user_id, category, score) 
                          VALUES (?, ?, ?) 
                          ON CONFLICT(user_id, category) 
                          DO UPDATE SET score = (category_preferences.score * 0.9) + excluded.score`,
                    args: [userId, cat, score]
                });
            }

            // 4. Update Resource Stats
            for (const [resourceId, stats] of Object.entries(resourceUpdates)) {
                if (stats.views > 0 || stats.likes > 0 || stats.dislikes > 0) {
                    queries.push({
                        sql: `UPDATE resources 
                              SET views = COALESCE(views, 0) + ?, 
                                  likes = COALESCE(likes, 0) + ?, 
                                  dislikes = COALESCE(dislikes, 0) + ? 
                              WHERE id = ?`,
                        args: [stats.views, stats.likes, stats.dislikes, resourceId]
                    });
                }
            }

            // Execute all upserts
            if (queries.length > 0) {
                await turso.batch(queries);
            }

            // 5. Cleanup: Enforce USER_INTERESTS_MAX_TAGS-tag limit per user
            await turso.execute({
                sql: `DELETE FROM user_interests 
                      WHERE user_id = ? 
                      AND tag NOT IN (
                          SELECT tag FROM user_interests 
                          WHERE user_id = ? 
                          ORDER BY weight DESC 
                          LIMIT ${USER_INTERESTS_MAX_TAGS}
                      )`,
                args: [userId, userId]
            });

            return { success: true };
        } catch (err) {
            console.error('[FeedEngine] Error in feed:sync-interests:', err);
            return { success: false, error: err.message };
        }
    });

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

    ipcMain.handle('feed:get-raw-profile', async (event, { userId }) => {
        try {
            const turso = await getTursoClient();
            if (!turso) return { success: false, error: 'Turso client not configured' };

            const res = await turso.execute({
                sql: `
                    SELECT 'interest' as type, tag as key, weight as val FROM user_interests WHERE user_id = ?
                    UNION ALL
                    SELECT 'category' as type, category as key, score as val FROM category_preferences WHERE user_id = ?
                    UNION ALL
                    SELECT 'follow' as type, publisher_id as key, 1.0 as val FROM user_follows WHERE user_id = ?
                `,
                args: [userId, userId, userId]
            });

            const profile = {
                tag_weights: {},
                pub_affinity: {},
                category_weights: {},
                pref_quality: 0.8,
                pref_freshness: 0.6,
                engagement_depth: 0.7,
                session_type: 'Turso Hybrid',
                last_synced_at: Date.now(),
                updated_at: Date.now()
            };

            for (const row of res.rows) {
                if (row.type === 'interest') profile.tag_weights[row.key] = row.val;
                if (row.type === 'follow') profile.pub_affinity[row.key] = row.val;
                if (row.type === 'category') profile.category_weights[row.key] = row.val;
            }

            return { success: true, profile };
        } catch (err) {
            console.error('[FeedEngine] Error in feed:get-raw-profile:', err);
            return { success: false, error: err.message };
        }
    });
}

module.exports = {
    initFeedEngine
};
