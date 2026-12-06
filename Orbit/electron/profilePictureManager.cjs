'use strict';

/**
 * profilePictureManager.cjs
 *
 * Manages the user's Orbit account profile picture end-to-end.
 *
 * LOCAL CACHE:  userData/orbit-dp/<sanitisedAccount>/<sanitisedUserId>.webp
 *               — Permanent on disk. Never re-fetched from Turso once cached.
 *               — Per local account directory, per online user file.
 *
 * REMOTE DB:    turso_dp  →  profile_pictures (user_id TEXT PK, image_data BLOB)
 *
 * Read path (local-first):
 *   1. Check disk cache → return immediately (no network round-trip)
 *   2. Cache miss → fetch from Turso → write to disk → return
 *
 * Write path (atomic):
 *   1. Internet check first (fail-fast, no wasted CPU)
 *   2. Process canvas PNG → sharp 150×150 WebP
 *   3. Upload to Turso  ← if this fails, local is NOT touched
 *   4. Write local cache only after confirmed Turso write
 *
 * Fixes applied vs previous version:
 *   - Duplicate 'use strict' removed
 *   - sharp required at module top (not inside hot functions)
 *   - userId / accountName sanitised before use as file-path segments
 *   - _createdDirs Set prevents redundant mkdirSync syscalls on every read
 *   - Orphaned .tmp files are cleaned up on first dir access
 *   - _dpTableEnsured flag: DDL sent to Turso only once per app launch
 *   - Internet check moved BEFORE sharp processing
 *   - Turso write error propagates correctly; local is skipped on failure
 *   - clearLocalDp(userId, accountName) called on sign-out to prevent cross-user leaks
 */

const fs   = require('fs');
const path = require('path');
const { createClient: createTursoClient } = require('@libsql/client');
const sharp = require('sharp');
const {
    OWN_DP_MAX_SIZE,
    OWN_DP_WEBP_QUALITY,
    OWN_DP_MAX_BYTES,
} = require('./values.cjs');

const MAX_SIZE    = OWN_DP_MAX_SIZE;
const MAX_QUALITY = OWN_DP_WEBP_QUALITY;

// ── Path helpers ──────────────────────────────────────────────────────────────

/** Whitelists a string for use as a path segment. Safe for UUID and account names. */
function _sanitise(str) {
    return String(str ?? 'default')
        .replace(/[^a-zA-Z0-9_\-\.]/g, '_')
        .slice(0, 128);
}

/** Tracks directories we have already created + cleaned so mkdirSync is called once per dir. */
const _createdDirs = new Set();

function _ensureDir(dir) {
    if (_createdDirs.has(dir)) return;
    fs.mkdirSync(dir, { recursive: true });

    // First-ever access: sweep for orphaned .tmp files left by a previous crash
    try {
        for (const entry of fs.readdirSync(dir)) {
            if (entry.endsWith('.tmp')) {
                try { fs.unlinkSync(path.join(dir, entry)); } catch (_) {}
            }
        }
    } catch (_) { /* dir may be empty or race condition — harmless */ }

    _createdDirs.add(dir);
}

function _getLocalDpDir(accountName) {
    const { app } = require('electron');
    const dir = path.join(
        app.getPath('userData'),
        'orbit-dp',
        _sanitise(accountName),
    );
    _ensureDir(dir);
    return dir;
}

function _getLocalDpPath(userId, accountName) {
    return path.join(_getLocalDpDir(accountName), `${_sanitise(userId)}.webp`);
}

// ── Local cache read / write / clear ─────────────────────────────────────────

function _readLocalDp(userId, accountName) {
    try {
        const p = _getLocalDpPath(userId, accountName);
        if (!fs.existsSync(p)) return null;
        return fs.readFileSync(p);
    } catch { return null; }
}

/** Atomic write: .tmp then rename — safe even if the process crashes mid-write. */
function _writeLocalDp(userId, accountName, buffer) {
    const p   = _getLocalDpPath(userId, accountName);
    const tmp = p + '.tmp';
    try {
        fs.writeFileSync(tmp, buffer);
        fs.renameSync(tmp, p);
    } catch (err) {
        // Clean up tmp on failure so it doesn't linger
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
        throw err;
    }
}

/**
 * clearLocalDp(userId, accountName)
 * Call on sign-out to prevent cross-user DP leaks on shared machines.
 */
function clearLocalDp(userId, accountName) {
    try {
        const p = _getLocalDpPath(userId, accountName);
        if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch { /* best-effort */ }
}

// ── Turso client ──────────────────────────────────────────────────────────────

function _getDpTursoClient() {
    const vaultManager = require('./vaultManager.cjs');
    const cfg = vaultManager.getTursoConfig('dp');
    if (!cfg?.url) {
        throw new Error('[ProfilePictureManager] turso_dp config missing from vault.');
    }
    return createTursoClient({ url: cfg.url, authToken: cfg.token });
}

// DDL is sent only once per app launch — not on every read/write
let _dpTableEnsured = false;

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

// ── BLOB normalisation ────────────────────────────────────────────────────────

/**
 * Normalises whatever @libsql/client returns for a BLOB column into a Buffer.
 *
 * Hrana (HTTP) transport may return any of:
 *   1. Buffer              — Node Buffer
 *   2. Uint8Array          — most common with current HTTP transport
 *   3. { base64: string }  — Hrana wire format, driver didn't decode
 *   4. { data: Uint8Array }— alternate object shape
 *   5. string              — raw base64 (older driver fallback)
 *   6. null / undefined    — NULL column or no row
 */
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
        // Try fallback conversion if it's a generic Array-like object
        try { return Buffer.from(rawBlob); } catch (e) {}
    }
    if (typeof rawBlob === 'string') return Buffer.from(rawBlob, 'base64');
    
    console.warn('[ProfilePictureManager] _blobToBuffer: unrecognised BLOB type:', Object.prototype.toString.call(rawBlob));
    return null;
}

// ── Resize helper ─────────────────────────────────────────────────────────────

async function _resizeTo(buffer, size) {
    return sharp(buffer)
        .resize(size, size, { fit: 'cover', position: 'centre', withoutEnlargement: true })
        .webp({ quality: 90 })
        .toBuffer();
}

// ═══════════════════════════════════════════════════════════════════════════════
// Public API
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * fetchAndCacheAccountDp({ userId, size, accountName })
 *
 * Local-first fetch. Reads from disk (zero network). On cache miss, falls back
 * to Turso, writes the result to disk, then returns.
 *
 * @param {string} userId
 * @param {number} size          – desired px (1–150); resized on-the-fly
 * @param {string} accountName   – local Orbit account name (for per-account isolation)
 * @returns {Promise<string|null>}  base64 WebP data-URL, or null → render avatar fallback
 */
async function fetchAndCacheAccountDp({ userId, size, accountName }) {
    if (!userId) return null;
    const targetSize = Math.min(MAX_SIZE, Math.max(1, Math.round(size ?? MAX_SIZE)));
    const acct = accountName || 'default';

    // 1. Local cache hit (disk only, no network)
    const localBuf = _readLocalDp(userId, acct);
    if (localBuf) {
        try {
            const out = await _resizeTo(localBuf, targetSize);
            return `data:image/webp;base64,${out.toString('base64')}`;
        } catch (e) {
            console.warn('[ProfilePictureManager] Local cache corrupt, re-fetching from Turso:', e.message);
            clearLocalDp(userId, acct);
        }
    }

    // 2. Turso fallback (cache miss)
    let client;
    try {
        client = _getDpTursoClient();
        await _ensureTableOnce(client);

        const result = await client.execute({
            sql:  `SELECT image_data FROM profile_pictures WHERE user_id = ? LIMIT 1`,
            args: [userId],
        });

        if (!result.rows?.length) return null;

        const buf = _blobToBuffer(result.rows[0].image_data);
        if (!buf) return null;

        // Persist at full 150 px — future reads bypass Turso permanently
        _writeLocalDp(userId, acct, buf);

        const out = await _resizeTo(buf, targetSize);
        return `data:image/webp;base64,${out.toString('base64')}`;

    } catch (err) {
        console.error('[ProfilePictureManager] fetchAndCacheAccountDp error:', err.message);
        return null;
    } finally {
        try { await client?.close?.(); } catch (_) {}
    }
}

/**
 * processAndUploadDp({ userId, imageBase64, accountName })
 *
 * Internet check → compress → Turso upload → local cache write (in that order).
 * Local cache is only updated after a confirmed Turso write.
 * Throws Error('NO_INTERNET') if offline.
 *
 * @param {string} userId
 * @param {string} imageBase64   – data-URL or raw base64 PNG from canvas
 * @param {string} accountName   – local Orbit account name
 * @returns {Promise<string>}    new 150 px WebP data-URL on success
 */
async function processAndUploadDp({ userId, imageBase64, accountName }) {
    if (!userId || !imageBase64) throw new Error('userId and imageBase64 are required');
    const acct = accountName || 'default';

    // 1. Internet check FIRST — fail before wasting CPU on sharp
    const { net } = require('electron');
    if (!net.isOnline()) throw new Error('NO_INTERNET');

    // 2. Parse input
    const base64Str = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    const inputBuf  = Buffer.from(base64Str, 'base64');

    // 3. Compress: 150×150 WebP, preserve alpha (circle transparency from canvas)
    let quality = MAX_QUALITY;
    let webpBuf = await sharp(inputBuf)
        .resize(MAX_SIZE, MAX_SIZE, { fit: 'cover', position: 'centre' })
        .webp({ quality, effort: 6 })
        .toBuffer();

    // Reduce quality until under OWN_DP_MAX_BYTES (rarely triggers at 150 px)
    while (webpBuf.length > OWN_DP_MAX_BYTES && quality > 30) {
        quality -= 10;
        webpBuf = await sharp(inputBuf)
            .resize(MAX_SIZE, MAX_SIZE, { fit: 'cover', position: 'centre' })
            .webp({ quality, effort: 6 })
            .toBuffer();
    }

    // 4. Upload to Turso
    let client;
    try {
        client = _getDpTursoClient();
        await _ensureTableOnce(client);
        await client.execute({
            sql:  `INSERT OR REPLACE INTO profile_pictures (user_id, image_data) VALUES (?, ?)`,
            args: [userId, new Uint8Array(webpBuf.buffer, webpBuf.byteOffset, webpBuf.byteLength)],
        });
    } catch (err) {
        // Turso failed — local cache is NOT touched
        throw err;
    } finally {
        try { await client?.close?.(); } catch (_) {}
    }

    // 5. Local cache write — ONLY after confirmed Turso write
    _writeLocalDp(userId, acct, webpBuf);

    return `data:image/webp;base64,${webpBuf.toString('base64')}`;
}

module.exports = { fetchAndCacheAccountDp, processAndUploadDp, clearLocalDp };
