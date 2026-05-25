/**
 * resourceSearchCache.js — Advanced LRU + TTL cache for resource FTS queries.
 *
 * Features
 * ─────────
 * • LRU eviction  — Map preserves insertion order; the oldest (least recently
 *                   used) entry is dropped when `maxEntries` is reached.
 * • TTL           — Each entry expires after `ttlMs` (default 5 min).  Stale
 *                   entries are evicted lazily on the next `get()` for that key.
 * • Normalization — Queries are trimmed, lowercased, and whitespace-collapsed
 *                   before keying so "React ", "react", and "REACT" all share
 *                   the same cache slot.
 * • In-flight dedup — A second call for a query already being fetched receives
 *                   the same Promise instead of firing a duplicate network request.
 * • Hit counter   — Each entry tracks how many times it was served from cache
 *                   (informational; useful for future frequency-weighted eviction).
 * • Manual invalidation — `invalidate(query)` / `clear()` for post-publish hooks.
 *
 * Usage
 * ─────
 * import { resourceSearchCache } from '../utils/resourceSearchCache';
 *
 * // Check cache before fetching
 * const cached = resourceSearchCache.get(query);
 * if (cached !== null) { use(cached); return; }
 *
 * // Dedup in-flight
 * const existing = resourceSearchCache.getInFlight(query);
 * if (existing) { existing.then(use); return; }
 *
 * // New fetch
 * const p = fetch(query).then(ids => { resourceSearchCache.set(query, ids); return ids; });
 * resourceSearchCache.trackInFlight(query, p);
 */

// ─────────────────────────────────────────────────────────────────────────────
// Cache entry shape
// ─────────────────────────────────────────────────────────────────────────────
// { ids: string[], ts: number, hits: number }

class ResourceSearchCache {
    /**
     * @param {object} opts
     * @param {number} opts.maxEntries  Maximum live entries before LRU eviction (default 60)
     * @param {number} opts.ttlMs       Entry lifetime in ms (default 5 min)
     */
    constructor({ maxEntries = 60, ttlMs = 5 * 60 * 1000 } = {}) {
        this._maxEntries = maxEntries;
        this._ttlMs      = ttlMs;
        /** @type {Map<string, {ids: string[], ts: number, hits: number}>} */
        this._cache      = new Map();
        /** @type {Map<string, Promise<string[]>>} */
        this._inFlight   = new Map();
    }

    // ── Internal ──────────────────────────────────────────────────────────────

    /**
     * Normalize a raw query string to a stable cache key.
     * @param {string} query
     * @returns {string}
     */
    _normalize(query) {
        return query.trim().toLowerCase().replace(/\s+/g, ' ');
    }

    // ── Cache read/write ──────────────────────────────────────────────────────

    /**
     * Return cached IDs for `query`, or `null` if not found / expired.
     * Promotes the entry to most-recently-used on a hit.
     *
     * @param {string} query
     * @returns {string[] | null}
     */
    get(query) {
        const key   = this._normalize(query);
        const entry = this._cache.get(key);
        if (!entry) return null;

        // TTL check — evict lazily
        if (Date.now() - entry.ts > this._ttlMs) {
            this._cache.delete(key);
            return null;
        }

        // LRU promotion: delete then re-insert to move to the end of Map
        this._cache.delete(key);
        entry.hits++;
        this._cache.set(key, entry);
        return entry.ids;
    }

    /**
     * Store `ids` for `query`.
     * Evicts the least-recently-used entry if the cache is at capacity.
     *
     * @param {string}   query
     * @param {string[]} ids
     */
    set(query, ids) {
        const key = this._normalize(query);

        // Evict LRU (first key in Map = oldest) if full and this isn't an update
        if (this._cache.size >= this._maxEntries && !this._cache.has(key)) {
            const lruKey = this._cache.keys().next().value;
            this._cache.delete(lruKey);
        }

        this._cache.set(key, { ids, ts: Date.now(), hits: 0 });
    }

    // ── In-flight deduplication ───────────────────────────────────────────────

    /**
     * Return the in-flight Promise for `query`, or `null` if none.
     *
     * @param {string} query
     * @returns {Promise<string[]> | null}
     */
    getInFlight(query) {
        return this._inFlight.get(this._normalize(query)) ?? null;
    }

    /**
     * Register `promise` as the in-flight fetch for `query`.
     * The entry is automatically removed once the promise settles.
     *
     * @param {string}           query
     * @param {Promise<string[]>} promise
     * @returns {Promise<string[]>} the same promise (for chaining)
     */
    trackInFlight(query, promise) {
        const key = this._normalize(query);
        this._inFlight.set(key, promise);
        promise.finally(() => this._inFlight.delete(key));
        return promise;
    }

    // ── Invalidation ──────────────────────────────────────────────────────────

    /**
     * Remove a single cached entry (e.g. after publishing a new resource so
     * searches that would match it get fresh results).
     *
     * @param {string} query
     */
    invalidate(query) {
        this._cache.delete(this._normalize(query));
    }

    /**
     * Wipe the entire cache and all in-flight trackers (e.g. on sign-out).
     */
    clear() {
        this._cache.clear();
        this._inFlight.clear();
    }

    // ── Diagnostics ───────────────────────────────────────────────────────────

    /** Number of live (possibly stale) cache entries. */
    get size() {
        return this._cache.size;
    }

    /** Snapshot of all entries with remaining TTL in seconds (debug use). */
    debug() {
        const now  = Date.now();
        const rows = [];
        for (const [key, entry] of this._cache) {
            rows.push({
                key,
                hits:         entry.hits,
                resultCount:  entry.ids.length,
                ttlRemaining: Math.max(0, Math.round((this._ttlMs - (now - entry.ts)) / 1000)),
            });
        }
        return rows.sort((a, b) => b.hits - a.hits);
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Singleton — shared across the full app lifetime
// ─────────────────────────────────────────────────────────────────────────────
export const resourceSearchCache = new ResourceSearchCache({
    maxEntries: 60,
    ttlMs:      5 * 60 * 1000, // 5 minutes
});
