'use strict';

/**
 * userDpFetcher.cjs — Fetches and caches circular user profile pictures.
 *
 * DATA FLOW (per request):
 *   1. Check user_dp_cache in resource-cache.db (local SQLite, zero network).
 *      a. Row found, is_null=0, fetched_at < TTL  →  resize blob → return data-URL.
 *      b. Row found, is_null=1, fetched_at < TTL  →  fetch name, return avatar SVG.
 *      c. Row found but stale (> USER_DP_TTL_DAYS days)  →  re-fetch from Turso.
 *      d. Row not found  →  fetch from Turso.
 *   2. Turso fetch (turso_dp DB, profile_pictures table):
 *      a. Image found  →  save 150 px blob to cache, resize, return data-URL.
 *      b. Empty result →  save is_null=1 row, fetch name, return avatar SVG.
 *
 * PARALLELISM / BATCHING:
 *   - In-flight Map<userId, Promise> deduplicates concurrent identical requests.
 *   - fetchUserDpBatch() groups Turso lookups into a single SQL IN(…) call.
 *
 * AVATAR FALLBACK:
 *   When Turso has no image for a user, the module calls userNameFetcher to get
 *   their display name and returns a deterministic SVG avatar (avatarUtils.js).
 *   The SVG is returned as a base64 data-URL so callers handle it uniformly.
 *
 * LRU PRUNING:
 *   saveUserDp / saveUserDpNull in resourceCache.cjs prune the table to
 *   USER_DP_VAULT_CAP rows by oldest fetched_at.
 */

const sharp            = require('sharp');
const { createClient: createTursoClient } = require('@libsql/client');
const vaultManager     = require('./vaultManager.cjs');
const resourceCache    = require('./resourceCache.cjs');
const { fetchUserName } = require('./userNameFetcher.cjs');
const {
    USER_DP_MAX_SIZE,
    USER_DP_TTL_DAYS,
} = require('./values.cjs');

// TTL in seconds
const _DP_TTL_SECONDS = USER_DP_TTL_DAYS * 24 * 60 * 60;

// ── In-flight dedup map ───────────────────────────────────────────────────────
// Map<userId, Promise<string>>
const _inFlight = new Map();

// ── Turso DDL once-flag ───────────────────────────────────────────────────────
let _dpTableEnsured = false;

// ── Turso client factory ──────────────────────────────────────────────────────

async function _getDpTursoClient() {
    const cfg = vaultManager.getTursoConfig('dp');
    if (!cfg?.url) {
        throw new Error('[UserDpFetcher] turso_dp config missing from vault.');
    }
    // dp tokens are managed via the vault directly (not tokenManager key 'dp');
    // use the token stored in the vault entry itself.
    return createTursoClient({ url: cfg.url, authToken: cfg.token });
}

async function _ensureTableOnce(client) {
    if (_dpTableEnsured) return;
    await client.execute(`
        CREATE TABLE IF NOT EXISTS profile_pictures (
            user_id    TEXT  PRIMARY KEY NOT NULL,
            image_data BLOB  NOT NULL
        )
    `);
    _dpTableEnsured = true;
}

// ── BLOB normalisation (Hrana HTTP can return various shapes) ─────────────────

function _blobToBuffer(rawBlob) {
    if (rawBlob == null) return null;
    if (Buffer.isBuffer(rawBlob))      return rawBlob;
    if (rawBlob instanceof Uint8Array) return Buffer.from(rawBlob);
    if (rawBlob instanceof ArrayBuffer) return Buffer.from(rawBlob);
    if (Array.isArray(rawBlob))        return Buffer.from(rawBlob);
    
    if (typeof rawBlob === 'object') {
        if (typeof rawBlob.base64 === 'string') return Buffer.from(rawBlob.base64, 'base64');
        if (rawBlob.data != null) {
            const inner = rawBlob.data;
            if (Buffer.isBuffer(inner))      return inner;
            if (inner instanceof Uint8Array) return Buffer.from(inner);
            if (inner instanceof ArrayBuffer) return Buffer.from(inner);
            if (Array.isArray(inner))        return Buffer.from(inner);
        }
        try { return Buffer.from(rawBlob); } catch (e) {}
    }
    if (typeof rawBlob === 'string') return Buffer.from(rawBlob, 'base64');
    
    console.warn('[UserDpFetcher] _blobToBuffer: unrecognised BLOB type:', Object.prototype.toString.call(rawBlob));
    return null;
}

// ── Avatar SVG fallback ───────────────────────────────────────────────────────

/**
 * Generates a circular avatar SVG and returns it as a base64 data-URL.
 * @param {string|null} name
 * @param {number} size
 * @returns {string}
 */
function _avatarDataUrl(name, size, isGroup = false) {
    // We replicate the avatarUtils.js logic here for the main process.
    // avatarUtils.js lives in src/ (renderer) and cannot be required from main.
    const safeName = (typeof name === 'string' && name.trim()) ? name.trim() : '';
    let initials = '?';
    if (safeName) {
        if (isGroup) {
            const words = safeName.split(/\s+/);
            const firstChar = Array.from(words[0])[0];
            initials = 'G' + firstChar.toLowerCase();
        } else {
            const words = safeName.split(/\s+/);
            if (words.length === 1) {
                const chars = Array.from(words[0]);
                initials = chars[0].toUpperCase() + (chars[1] ? chars[1].toLowerCase() : '');
            } else {
                const firstChar = Array.from(words[0])[0];
                const secondChar = Array.from(words[1])[0];
                if (firstChar.toLowerCase() === secondChar.toLowerCase()) {
                    const chars = Array.from(words[0]);
                    initials = chars[0].toUpperCase() + (chars[1] ? chars[1].toLowerCase() : '');
                } else {
                    initials = (firstChar + secondChar).toUpperCase();
                }
            }
        }
    }
    const fontSize = Math.floor(size * 0.56);
    const center   = size / 2;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 ${size} ${size}"><circle cx="${center}" cy="${center}" r="${center}" fill="#fef3c7"/><text x="${center}" y="${center}" dominant-baseline="central" text-anchor="middle" font-family="'Times New Roman', Times, Georgia, serif" font-size="${fontSize}" font-weight="900" fill="#92400e" letter-spacing="-0.02em">${initials}</text></svg>`;
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

// ── Resize helper ─────────────────────────────────────────────────────────────

async function _resizeTo(buffer, size) {
    return sharp(buffer)
        .resize(size, size, { fit: 'cover', position: 'centre', withoutEnlargement: true })
        .webp({ quality: 90 })
        .toBuffer();
}

// ── Staleness check ───────────────────────────────────────────────────────────

function _isStale(fetchedAt) {
    const nowSeconds = Math.floor(Date.now() / 1000);
    return (nowSeconds - fetchedAt) > _DP_TTL_SECONDS;
}

// ── Public: single fetch ──────────────────────────────────────────────────────

/**
 * Fetches the circular profile picture for a user.
 *
 * @param {object} opts
 * @param {string} opts.userId    - Required. The user's UUID.
 * @param {number} opts.size      - Required. Desired output size in px (1–USER_DP_MAX_SIZE).
 * @param {string} [opts.userName] - Optional name hint for avatar fallback (avoids extra lookup).
 * @param {boolean} [opts.isGroup] - Optional flag indicating if the target is a group.
 * @returns {Promise<string>} A data-URL (WebP or SVG). Never throws — falls back to avatar.
 */
async function fetchUserDp({ userId, size, userName, isGroup }) {
    if (!userId) return _avatarDataUrl(userName || null, Math.min(size || 40, USER_DP_MAX_SIZE), isGroup);

    const targetSize = Math.min(USER_DP_MAX_SIZE, Math.max(1, Math.round(size ?? USER_DP_MAX_SIZE)));

    // 1. Local cache check
    const cached = resourceCache.getUserDpRow(userId);
    if (cached) {
        if (!_isStale(cached.fetched_at)) {
            // Fresh cache hit
            if (cached.is_null) {
                // Turso confirmed no image — return avatar
                const name = userName || await fetchUserName(userId);
                return _avatarDataUrl(name, targetSize, isGroup);
            }
            // Real image — resize and return
            try {
                const out = await _resizeTo(cached.blob, targetSize);
                return `data:image/webp;base64,${out.toString('base64')}`;
            } catch (e) {
                console.warn('[UserDpFetcher] Cached blob corrupt, re-fetching:', e.message);
                // Fall through to Turso fetch
            }
        }
        // Stale — fall through to re-fetch
    }

    // 2. Dedup: if already fetching this userId, share the promise
    if (_inFlight.has(userId)) {
        // The in-flight promise resolves at full size; we resize afterward
        const fullDataUrl = await _inFlight.get(userId);
        return _maybeResize(fullDataUrl, targetSize, userName, isGroup);
    }

    // 3. Fetch from Turso
    const fetchPromise = _fetchFromTurso(userId);
    _inFlight.set(userId, fetchPromise);
    fetchPromise.finally(() => _inFlight.delete(userId));

    const result = await fetchPromise;
    return _maybeResize(result, targetSize, userName, isGroup);
}

/**
 * If the data-URL is a WebP, resize it. SVG data-URLs are returned as-is.
 * @private
 */
async function _maybeResize(dataUrl, targetSize, userName, isGroup) {
    if (!dataUrl) return _avatarDataUrl(userName || null, targetSize, isGroup);
    if (dataUrl.startsWith('data:image/svg+xml')) return dataUrl;
    // It's a WebP data-URL at USER_DP_MAX_SIZE — extract buffer and resize
    try {
        const base64 = dataUrl.split(',')[1];
        if (!base64) return dataUrl;
        const buf = Buffer.from(base64, 'base64');
        const out = await _resizeTo(buf, targetSize);
        return `data:image/webp;base64,${out.toString('base64')}`;
    } catch (e) {
        return dataUrl; // return at original size if resize fails
    }
}

// ── Public: batch fetch ───────────────────────────────────────────────────────

/**
 * Fetches profile pictures for multiple users in one batched Turso call.
 *
 * @param {Array<{ userId: string, size: number, userName?: string }>} requests
 * @returns {Promise<Map<string, string>>} Map of userId → data-URL
 */
async function fetchUserDpBatch(requests) {
    if (!requests || requests.length === 0) return new Map();

    const result     = new Map();
    const toFetch    = []; // { userId, size, userName }

    // 1. Local cache pass
    const userIds  = requests.map(r => r.userId).filter(Boolean);
    const cachedRows = resourceCache.getUserDpRows(userIds);
    const now      = Math.floor(Date.now() / 1000);

    for (const req of requests) {
        if (!req.userId) continue;
        const cached = cachedRows.get(req.userId);
        const targetSize = Math.min(USER_DP_MAX_SIZE, Math.max(1, Math.round(req.size ?? USER_DP_MAX_SIZE)));

        if (cached && (now - cached.fetched_at) <= _DP_TTL_SECONDS) {
            // Fresh cache hit
            if (cached.is_null) {
                const name = req.userName || await fetchUserName(req.userId);
                result.set(req.userId, _avatarDataUrl(name, targetSize, req.isGroup));
            } else {
                try {
                    const out = await _resizeTo(cached.blob, targetSize);
                    result.set(req.userId, `data:image/webp;base64,${out.toString('base64')}`);
                } catch {
                    toFetch.push(req);
                }
            }
        } else {
            toFetch.push(req);
        }
    }

    if (toFetch.length === 0) return result;

    // 2. Dedup: split into already-in-flight and new
    const newFetch    = [];
    const waitFor     = [];
    for (const req of toFetch) {
        if (_inFlight.has(req.userId)) {
            waitFor.push(req);
        } else {
            newFetch.push(req);
        }
    }

    // Await in-flight promises
    for (const req of waitFor) {
        const fullDataUrl = await _inFlight.get(req.userId);
        const targetSize  = Math.min(USER_DP_MAX_SIZE, Math.max(1, Math.round(req.size ?? USER_DP_MAX_SIZE)));
        result.set(req.userId, await _maybeResize(fullDataUrl, targetSize, req.userName, req.isGroup));
    }

    if (newFetch.length === 0) return result;

    // 3. Single Turso batch for all newFetch IDs
    const batchIds = newFetch.map(r => r.userId);

    // Register in-flight promises so parallel callers deduplicate
    const deferreds = {};
    for (const req of newFetch) {
        let resolve;
        const p = new Promise(res => { resolve = res; });
        deferreds[req.userId] = resolve;
        _inFlight.set(req.userId, p);
        p.finally(() => _inFlight.delete(req.userId));
    }

    let tursoResults = new Map(); // userId → Buffer|null
    let turso;
    try {
        turso = await _getDpTursoClient();
        await _ensureTableOnce(turso);

        const ph   = batchIds.map(() => '?').join(', ');
        const res  = await turso.execute({
            sql:  `
                SELECT user_id, image_data FROM profile_pictures WHERE user_id IN (${ph})
                UNION ALL
                SELECT group_id AS user_id, image_data FROM group_pictures WHERE group_id IN (${ph})
            `,
            args: [...batchIds, ...batchIds],
        });
        for (const row of res.rows) {
            const buf = _blobToBuffer(row.image_data);
            if (buf) tursoResults.set(String(row.user_id), buf);
        }
    } catch (err) {
        console.error('[UserDpFetcher] Turso batch fetch error:', err.message);
        // tursoResults stays empty — all will fall back to avatar
    } finally {
        try { await turso?.close?.(); } catch (_) {}
    }

    // 4. Process results, save to cache, resolve promises
    for (const req of newFetch) {
        const targetSize = Math.min(USER_DP_MAX_SIZE, Math.max(1, Math.round(req.size ?? USER_DP_MAX_SIZE)));
        const buf        = tursoResults.get(req.userId);

        let fullDataUrl;
        if (buf) {
            // Save full 150 px blob to cache
            resourceCache.saveUserDp(req.userId, buf);
            try {
                const out = await _resizeTo(buf, USER_DP_MAX_SIZE);
                fullDataUrl = `data:image/webp;base64,${out.toString('base64')}`;
            } catch {
                fullDataUrl = null;
            }
        } else {
            // No image in Turso — save null marker
            resourceCache.saveUserDpNull(req.userId);
            fullDataUrl = null; // sentinel: avatar fallback
        }

        // Resolve the in-flight promise with full-size data (callers resize themselves)
        deferreds[req.userId]?.(fullDataUrl);

        // For our own result, apply requested size
        if (fullDataUrl) {
            const out = await _maybeResize(fullDataUrl, targetSize, req.userName, req.isGroup);
            result.set(req.userId, out);
        } else {
            const name = req.userName || await fetchUserName(req.userId);
            result.set(req.userId, _avatarDataUrl(name, targetSize, req.isGroup));
        }
    }

    return result;
}

// ── Internal: single Turso fetch (used by fetchUserDp dedup path) ─────────────

/**
 * Fetches one user's DP from Turso. Returns full-size data-URL or null (for avatar).
 * Saves the result to the local cache.
 * @private
 */
async function _fetchFromTurso(userId) {
    let turso;
    try {
        turso = await _getDpTursoClient();
        await _ensureTableOnce(turso);

        const res = await turso.execute({
            sql:  `
                SELECT image_data FROM profile_pictures WHERE user_id = ?
                UNION ALL
                SELECT image_data FROM group_pictures WHERE group_id = ?
                LIMIT 1
            `,
            args: [userId, userId],
        });

        if (!res.rows?.length) {
            resourceCache.saveUserDpNull(userId);
            return null; // caller will use avatar fallback
        }

        const buf = _blobToBuffer(res.rows[0].image_data);
        if (!buf) {
            resourceCache.saveUserDpNull(userId);
            return null;
        }

        // Save the raw 150 px blob — no resize here, callers do that
        resourceCache.saveUserDp(userId, buf);

        const out = await _resizeTo(buf, USER_DP_MAX_SIZE);
        return `data:image/webp;base64,${out.toString('base64')}`;

    } catch (err) {
        console.error(`[UserDpFetcher] _fetchFromTurso(${userId}) error:`, err.message);
        return null;
    } finally {
        try { await turso?.close?.(); } catch (_) {}
    }
}

module.exports = { fetchUserDp, fetchUserDpBatch };
