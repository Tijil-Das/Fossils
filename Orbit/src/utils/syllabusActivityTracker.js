/**
 * syllabusActivityTracker.js
 *
 * Tracks 5 meaningful syllabus activities, encodes them compactly, stores
 * them in an in-memory "pile", and flushes the pile to Turso every 24 hours.
 *
 * Activity Types (numbered for codec compression):
 *   1 → started_chapter    "Started studying [Ch] in [Sub]"
 *   2 → finished_chapter   "Finished [Ch] in [Sub]!"
 *   3 → finished_subtopic  "Completed the sub-topic [ST] of [Ch]"
 *   4 → revision_logged    "Finished revision #N of [Ch]"
 *   5 → confidence_got_it  "Is feeling confident ('Got It' - V/10) on [Ch]"
 */

import { getSharingSettings } from './store';
import { getUTCTime } from '../utcTime';
import { CustomAuth } from './CustomAuth';

// ─── Codec ──────────────────────────────────────────────────────────────────

export const ACTIVITY_TYPES = {
    STARTED_CHAPTER:    1,
    FINISHED_CHAPTER:   2,
    FINISHED_SUBTOPIC:  3,
    REVISION_LOGGED:    4,
    CONFIDENCE_GOT_IT:  5,
};

/**
 * Encode an activity into a compact pipe-delimited string.
 * Pipe characters in values are escaped with \p to avoid collision.
 *
 * @param {number} type  - ACTIVITY_TYPES value
 * @param {object} payload
 *   type 1: { ch, sub }
 *   type 2: { ch, sub }
 *   type 3: { st, ch }
 *   type 4: { ch, n }
 *   type 5: { ch, v }
 * @returns {string} encoded compact code
 */
export function encodeActivity(type, payload) {
    const esc = (s) => String(s).replace(/\|/g, '\\p');
    switch (type) {
        case 1: return `1|ch:${esc(payload.ch)}|sub:${esc(payload.sub)}`;
        case 2: return `2|ch:${esc(payload.ch)}|sub:${esc(payload.sub)}`;
        case 3: return `3|st:${esc(payload.st)}|ch:${esc(payload.ch)}`;
        case 4: return `4|ch:${esc(payload.ch)}|n:${payload.n}`;
        case 5: return `5|ch:${esc(payload.ch)}|v:${payload.v}`;
        default: return '';
    }
}

/**
 * Decode a compact activity code into a human-readable sentence.
 * @param {string} code
 * @returns {string}
 */
export function decodeActivity(code) {
    if (!code) return '(unknown activity)';
    const unesc = (s) => s.replace(/\\p/g, '|');
    const parts = code.split('|');
    const type = parseInt(parts[0], 10);
    const kv = {};
    for (let i = 1; i < parts.length; i++) {
        const idx = parts[i].indexOf(':');
        if (idx !== -1) {
            kv[parts[i].slice(0, idx)] = unesc(parts[i].slice(idx + 1));
        }
    }
    switch (type) {
        case 1: return `Started studying ${kv.ch} in ${kv.sub}`;
        case 2: return `Finished ${kv.ch} in ${kv.sub}!`;
        case 3: return `Completed the sub-topic ${kv.st} of ${kv.ch}`;
        case 4: return `Finished revision #${kv.n} of ${kv.ch}`;
        case 5: return `Is feeling confident ('Got It' - ${kv.v}/10) on ${kv.ch}`;
        default: return code;
    }
}

// ─── Pile ────────────────────────────────────────────────────────────────────

/**
 * Each pile entry: { code: string, ts: string (UTC ISO), key: string }
 * 'key' uniquely identifies the logical event for dedup/revert.
 */
let _pile = [];
const _listeners = [];

function _notifyListeners() {
    _listeners.forEach(cb => {
        try { cb(); } catch (e) { console.error('[ActivityTracker] Listener error:', e); }
    });
}

export function subscribeToPile(cb) {
    _listeners.push(cb);
    return () => {
        const idx = _listeners.indexOf(cb);
        if (idx !== -1) _listeners.splice(idx, 1);
    };
}

/** Returns a stable dedup key for an activity so we can detect reversals. */
function makeKey(type, payload) {
    switch (type) {
        case 1: return `status:${payload.sub}:${payload.ch}:started`;
        case 2: return `status:${payload.sub}:${payload.ch}:finished`;
        case 3: return `subtopic:${payload.ch}:${payload.st}:finished`;
        // Revisions are additive — each one is unique; keyed by ch+n
        case 4: return `revision:${payload.ch}:${payload.n}`;
        // Confidence jumps can happen multiple times; key by ch (only last matters)
        case 5: return `confidence:${payload.ch}:gotit`;
        default: return `${type}:${JSON.stringify(payload)}`;
    }
}

/**
 * Track a syllabus activity.
 * - Checks sharing settings first (no-op if disabled)
 * - Dedup/revert: if the same key is already in the pile, remove it before adding
 *   the new one. If the new activity CANCELS a previous one (e.g. status reverted
 *   to untouched when we had "started"), we drop the old entry and don't add new.
 *
 * @param {number} type - ACTIVITY_TYPES value
 * @param {object} payload
 * @param {object} [opts]
 * @param {boolean} [opts.isRevert] - if true, remove the related key without adding
 */
export async function trackActivity(type, payload, opts = {}) {
    try {
        const settings = getSharingSettings();
        if (!settings?.syllabusActivities) return;

        const key = makeKey(type, payload);

        // Remove any existing entry with the same key (revert/replace)
        const oldLen = _pile.length;
        _pile = _pile.filter(e => e.key !== key);

        // If this is a revert signal, we're done (dropped the old entry, add nothing)
        if (opts.isRevert) {
            if (_pile.length !== oldLen) {
                _notifyListeners();
            }
            return;
        }

        const code = encodeActivity(type, payload);
        if (!code) {
            if (_pile.length !== oldLen) {
                _notifyListeners();
            }
            return;
        }

        // Get UTC timestamp — fall back to local ISO if fetch fails
        let ts;
        try {
            ts = await getUTCTime() || new Date().toISOString();
        } catch {
            ts = new Date().toISOString();
        }

        _pile.push({ code, ts, key });
        _notifyListeners();

        // Start the flush timer if this is the first entry
        _maybeStartFlushTimer();
    } catch (err) {
        console.warn('[syllabusActivityTracker] trackActivity error:', err);
    }
}

// ─── Pile accessors ──────────────────────────────────────────────────────────

export function getPile() {
    return [..._pile];
}

export function getPileForDisplay() {
    return _pile.map(e => ({
        sentence: decodeActivity(e.code),
        ts: e.ts,
    }));
}

export function clearPile() {
    _pile = [];
    _notifyListeners();
}

export function getPileSize() {
    return _pile.length;
}

// ─── 24-hour flush scheduler ────────────────────────────────────────────────

const FLUSH_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

let _flushTimer = null;
let _flushStartedAt = null; // epoch ms when the timer was started

function _maybeStartFlushTimer() {
    if (_flushTimer !== null) return; // already running
    _flushStartedAt = Date.now();
    _flushTimer = setInterval(async () => {
        await _triggerFlush();
    }, FLUSH_INTERVAL_MS);
    console.log('[ActivityTracker] 24-hour flush timer started at', new Date(_flushStartedAt).toISOString());
}

async function _triggerFlush() {
    if (_pile.length === 0) return;

    try {
        // Resolve user ID from the locally-persisted CustomAuth singleton
        const session = await CustomAuth.getValidSession();
        const userId = session?.user?.id;
        if (!userId) {
            console.log('[ActivityTracker] No signed-in user — skipping flush');
            return;
        }
        await flushPileToTurso(userId);
    } catch (err) {
        console.warn('[ActivityTracker] Flush error:', err);
    }
}

/**
 * Returns ms remaining until the scheduled flush.
 * Returns null if no timer is running.
 */
export function getMsUntilFlush() {
    if (_flushStartedAt === null) return null;
    const elapsed = Date.now() - _flushStartedAt;
    const remaining = FLUSH_INTERVAL_MS - (elapsed % FLUSH_INTERVAL_MS);
    return Math.max(0, remaining);
}

/**
 * Returns a human-readable expected upload time string.
 */
export function getExpectedUploadTime() {
    const ms = getMsUntilFlush();
    if (ms === null || _pile.length === 0) return null;
    const uploadAt = new Date(Date.now() + ms);
    return uploadAt.toLocaleString(undefined, {
        month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit',
    });
}

// ─── Flush to Turso ──────────────────────────────────────────────────────────

/**
 * Flushes the current pile to Turso's `personal.last_6_syll_updts` column.
 * - Reads existing column value (array of up to 6 batch objects)
 * - Prepends a new batch object: { [utcTimestamp]: [encoded_activity_codes] }
 * - Trims to 6 total (oldest dropped)
 * - Writes back in a single update
 * - Clears the local pile on success
 *
 * @param {string} userId - Supabase/Turso user ID (primary key)
 */
export async function flushPileToTurso(userId) {
    if (!userId || _pile.length === 0) return;

    try {
        const { ensurePersonalRow, readLastSyllUpdts, writeLastSyllUpdts } = await import('./tursoClient');

        // Ensure the row exists
        await ensurePersonalRow(userId);

        // Read existing batches
        const existing = await readLastSyllUpdts(userId); // array of batch objects, newest first
        const existingBatches = Array.isArray(existing) ? existing : [];

        // Build new batch object: top-level key is UTC timestamp of flush
        const batchTs = await getUTCTime() || new Date().toISOString();
        const newBatch = {
            [batchTs]: _pile.map(e => e.code),
        };

        // Prepend new batch and trim to max 6
        const MAX_BATCHES = 6;
        const merged = [newBatch, ...existingBatches].slice(0, MAX_BATCHES);

        // Write back
        await writeLastSyllUpdts(userId, merged);

        console.log(`[ActivityTracker] Flushed ${_pile.length} activities to Turso. Batches stored: ${merged.length}`);
        clearPile();

        // Reset timer so it fires again from now
        if (_flushTimer !== null) {
            clearInterval(_flushTimer);
            _flushTimer = null;
            _flushStartedAt = null;
        }
    } catch (err) {
        console.warn('[ActivityTracker] flushPileToTurso failed:', err);
        // Pile is NOT cleared — will retry on next interval
    }
}
