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
    USER_NAME_RESOLVER_TIMEOUT_MS
} = require('./values.cjs');

// ── In-flight dedup map ───────────────────────────────────────────────────────
// Map<userId, Promise<string|null>>
const _inFlight = new Map();

// ── Supabase URL helper ───────────────────────────────────────────────────────

function _getSupabaseConfig() {
    const { getEnv } = require('./env.cjs');
    const env = getEnv();
    const url  = env?.SUPABASE_URL?.replace(/\/$/, '');
    const key  = vaultManager.getSupabaseAnonKey();
    return { url, key };
}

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

    // 1. Local cache hit (synchronous — zero network)
    const cached = resourceCache.getUserNameRow(userId);
    if (cached !== null && cached !== undefined) {
        return cached.name || null;
    }

    // 2. Dedup: if already fetching, share the promise
    if (_inFlight.has(userId)) {
        return _inFlight.get(userId);
    }

    const promise = _resolveFromSupabase([userId]).then(map => map.get(userId) ?? null);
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
        if (row !== undefined) {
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

    // 3. Single shared batch promise — all newFetch IDs share one Supabase IN() call
    const batchPromise = _resolveFromSupabase(newFetch);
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

// ── Cloud resolution via Supabase public.users ─────────────────────────────

/**
 * Fetches name from Supabase public.users for a batch of userIds.
 * Uses the anon key — users table has public SELECT RLS enabled.
 * Batches in chunks of 20 to stay under URL length limits.
 *
 * Persists every resolved (and null-fallback) result to user_name_cache so
 * subsequent calls are always served from local SQLite.
 *
 * @param {string[]} userIds
 * @returns {Promise<Map<string, string|null>>}
 * @private
 */
async function _resolveFromSupabase(userIds) {
    const resolved = new Map(); // userId → name

    const { url: SUPABASE_URL, key: ANON_KEY } = _getSupabaseConfig();

    if (SUPABASE_URL && ANON_KEY) {
        // Batch in chunks to avoid URL length limits with many UUIDs
        const CHUNK_SIZE = USER_NAME_RESOLVER_CHUNK_SIZE;
        for (let i = 0; i < userIds.length; i += CHUNK_SIZE) {
            const chunk  = userIds.slice(i, i + CHUNK_SIZE);
            const uuids = chunk.filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
            const shortCodes = chunk.filter(id => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
            
            const orConditions = [];
            if (uuids.length > 0) orConditions.push(`id.in.(${uuids.join(',')})`);
            if (shortCodes.length > 0) orConditions.push(`short_code.in.(${shortCodes.join(',')})`);
            
            const url = `${SUPABASE_URL}/rest/v1/users?select=id,short_code,name&or=(${orConditions.join(',')})`;

            try {
                const resp = await fetch(url, {
                    headers: {
                        'apikey':        ANON_KEY,
                        'Authorization': `Bearer ${ANON_KEY}`,
                    },
                    signal: AbortSignal.timeout(USER_NAME_RESOLVER_TIMEOUT_MS),
                });

                if (resp.ok) {
                    const rows = await resp.json();
                    if (Array.isArray(rows)) {
                        for (const row of rows) {
                            if (row.name) {
                                if (row.id) resolved.set(String(row.id), String(row.name));
                                if (row.short_code) resolved.set(String(row.short_code), String(row.name));
                            }
                        }
                    }
                } else {
                    console.warn(`[UserNameFetcher] Supabase users returned HTTP ${resp.status}`);
                }
            } catch (chunkErr) {
                console.warn('[UserNameFetcher] Supabase chunk fetch failed:', chunkErr.message);
            }
        }
    } else {
        console.warn('[UserNameFetcher] Supabase URL or anon key unavailable — names cannot be resolved.');
    }

    // Persist resolved names + null-markers to local cache
    const toSave = userIds.map(uid => ({
        userId: uid,
        name:   resolved.get(uid) || null,
        source: 'supabase',
    }));
    resourceCache.saveUserNames(toSave);

    // Ensure every requested ID has an entry in the result map
    for (const uid of userIds) {
        if (!resolved.has(uid)) resolved.set(uid, null);
    }

    return resolved;
}

module.exports = { fetchUserName, fetchUserNameBatch };
