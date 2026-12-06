'use strict';

/**
 * userNameFetcher.cjs — Resolves a display name for any user ID.
 *
 * Resolution order (local-first, then single cloud source):
 *   1. user_name_cache (resource-cache.db) — synchronous, zero network
 *   2. Supabase public.users table: SELECT name WHERE id = ?
 *      Uses the anon key (public read, no admin access needed).
 *
 * After a cloud hit the result is stored in user_name_cache for all future lookups.
 * Null results (user not found) are also cached so we don't retry on every call.
 *
 * Batching:
 *   fetchUserNameBatch(userIds[]) makes a single Supabase IN(…) request
 *   rather than N individual round-trips.
 *
 * Concurrency dedup:
 *   An in-flight Map prevents duplicate parallel network fetches for the same userId.
 *   If two callers request the same userId at the same time, both await the same Promise.
 */

const vaultManager  = require('./vaultManager.cjs');
const resourceCache = require('./resourceCache.cjs');
const {
    USER_NAME_RESOLVER_CHUNK_SIZE,
    USER_NAME_RESOLVER_TIMEOUT_MS,
    USER_NAME_TTL_DAYS
} = require('./values.cjs');

const _NAME_TTL_SECONDS = USER_NAME_TTL_DAYS * 24 * 60 * 60;

function _isStale(fetchedAt) {
    if (!fetchedAt) return true;
    const nowSeconds = Math.floor(Date.now() / 1000);
    return (nowSeconds - fetchedAt) > _NAME_TTL_SECONDS;
}

// ── In-flight dedup map ───────────────────────────────────────────────────────
// Map<userId, Promise<string|null>>
const _inFlight = new Map();

// ── Single user fetch ─────────────────────────────────────────────────────────

/**
 * Fetches the display name for a single userId.
 * Checks local cache first; falls back to Supabase public.users if needed.
 *
 * @param {string} userId
 * @returns {Promise<string|null>} Display name or null if unresolvable.
 */
async function fetchUserName(userId) {
    if (!userId) return null;

    // 1. Local cache check (synchronous — zero network)
    const cached = resourceCache.getUserNameRow(userId);
    if (cached !== null && cached !== undefined) {
        // If it has a name but no short_code, it's a legacy row. Force re-fetch.
        if (!_isStale(cached.fetched_at) && !(cached.name && !cached.short_code)) {
            return cached.name || null;
        }
    }

    // 2. Dedup: if already fetching, share the promise
    if (_inFlight.has(userId)) {
        return _inFlight.get(userId);
    }

    const promise = _resolveFromTurso([userId]).then(map => map.get(userId) ?? null);
    _inFlight.set(userId, promise);
    promise.finally(() => _inFlight.delete(userId));
    return promise;
}

/**
 * Resolves display names for multiple userIds in a single Supabase batch call.
 * Local cache is checked first; only uncached IDs hit the network.
 *
 * @param {string[]} userIds
 * @returns {Promise<Map<string, string|null>>} Map of userId → name (or null).
 */
async function fetchUserNameBatch(userIds) {
    if (!userIds || userIds.length === 0) return new Map();

    const result  = new Map();
    const toFetch = [];

    // 1. Local cache check
    const cachedRows = resourceCache.getUserNameRows(userIds);
    for (const uid of userIds) {
        const row = cachedRows.get(uid);
        // If it has a name but no short_code, it's a legacy row. Force re-fetch.
        if (row !== undefined && !_isStale(row.fetched_at) && !(row.name && !row.short_code)) {
            result.set(uid, row.name || null);
        } else {
            toFetch.push(uid);
        }
    }

    if (toFetch.length === 0) return result;

    // 2. Dedup: split into already-in-flight and truly-new
    const waitFor  = [];
    const newFetch = [];
    for (const uid of toFetch) {
        if (_inFlight.has(uid)) {
            waitFor.push({ uid, promise: _inFlight.get(uid) });
        } else {
            newFetch.push(uid);
        }
    }

    // Collect in-flight results
    for (const { uid, promise } of waitFor) {
        result.set(uid, await promise);
    }

    if (newFetch.length === 0) return result;

    // 3. Single shared batch promise — all newFetch IDs share one Turso IN() call
    const batchPromise = _resolveFromTurso(newFetch);
    for (const uid of newFetch) {
        const p = batchPromise.then(m => m.get(uid) ?? null);
        _inFlight.set(uid, p);
        p.finally(() => _inFlight.delete(uid));
    }

    const cloudMap = await batchPromise;
    for (const [uid, name] of cloudMap) {
        result.set(uid, name);
    }

    return result;
}

const { createClient: createTursoClient } = require('@libsql/client');

// ── Cloud resolution via Turso profiles table ─────────────────────────────

/**
 * Fetches name from Turso users DB for a batch of userIds.
 * Batches in chunks to stay under query limits.
 *
 * Persists every resolved (and null-fallback) result to user_name_cache so
 * subsequent calls are always served from local SQLite.
 *
 * @param {string[]} userIds
 * @returns {Promise<Map<string, string|null>>}
 * @private
 */
async function _resolveFromTurso(userIds) {
    const resolved = new Map(); // userId → name
    const resolvedShortCodes = new Map(); // userId → shortCode

    const cfg = vaultManager.getTursoConfig('users');
    if (cfg && cfg.url) {
        let turso;
        try {
            turso = createTursoClient({ url: cfg.url, authToken: cfg.token });
            
            const CHUNK_SIZE = USER_NAME_RESOLVER_CHUNK_SIZE;
            for (let i = 0; i < userIds.length; i += CHUNK_SIZE) {
                const chunk  = userIds.slice(i, i + CHUNK_SIZE);
                const ph     = chunk.map(() => '?').join(', ');
                const args   = [...chunk, ...chunk];
                const sql    = `SELECT id, short_code, name FROM profiles WHERE id IN (${ph}) OR short_code IN (${ph})`;

                try {
                    const res = await turso.execute({ sql, args });
                    for (const row of res.rows) {
                        if (row.name) {
                            if (row.id) {
                                resolved.set(String(row.id), String(row.name));
                                if (row.short_code) resolvedShortCodes.set(String(row.id), String(row.short_code));
                            }
                            if (row.short_code) {
                                resolved.set(String(row.short_code), String(row.name));
                                resolvedShortCodes.set(String(row.short_code), String(row.short_code));
                            }
                        }
                    }
                } catch (chunkErr) {
                    console.warn('[UserNameFetcher] Turso chunk fetch failed:', chunkErr.message);
                }
            }
        } catch (err) {
            console.warn('[UserNameFetcher] Turso connection failed:', err.message);
        } finally {
            try { await turso?.close?.(); } catch (_) {}
        }
    } else {
        console.warn('[UserNameFetcher] Turso users config unavailable — names cannot be resolved.');
    }

    // Persist resolved names + null-markers to local cache
    const toSave = userIds.map(uid => ({
        userId: uid,
        name:   resolved.get(uid) || null,
        shortCode: resolvedShortCodes.get(uid) || null,
        source: 'turso_profiles',
    }));
    resourceCache.saveUserNames(toSave);

    // Ensure every requested ID has an entry in the result map
    for (const uid of userIds) {
        if (!resolved.has(uid)) resolved.set(uid, null);
    }

    return resolved;
}

async function fetchUserShortCodeBatch(userIds) {
    if (!userIds || userIds.length === 0) return new Map();
    const result = new Map();
    const toFetch = [];
    
    // 1. Local cache check
    const cachedRows = resourceCache.getUserNameRows(userIds);
    for (const uid of userIds) {
        const row = cachedRows.get(uid);
        // If it has a name but no short_code, it's a legacy row. Force re-fetch.
        if (row !== undefined && !_isStale(row.fetched_at) && !(row.name && !row.short_code)) {
            result.set(uid, row.short_code || null);
        } else {
            toFetch.push(uid);
        }
    }
    
    if (toFetch.length === 0) return result;
    
    // 2. Fetch missing (this will populate user_name_cache)
    await fetchUserNameBatch(toFetch);
    
    // 3. Read cache again
    const newCachedRows = resourceCache.getUserNameRows(toFetch);
    for (const uid of toFetch) {
        const row = newCachedRows.get(uid);
        result.set(uid, row ? (row.short_code || null) : null);
    }
    
    return result;
}

module.exports = { fetchUserName, fetchUserNameBatch, fetchUserShortCodeBatch };
