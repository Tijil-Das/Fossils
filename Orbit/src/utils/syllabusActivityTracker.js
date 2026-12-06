/**
 * syllabusActivityTracker.js
 *
 * Tracks 5 meaningful syllabus activities, encodes them compactly, stores
 * them in an in-memory + localStorage-backed "pile", and flushes the pile to
 * Turso once per UTC day at a gradually-adaptive target time.
 *
 * ── Flush schedule ──────────────────────────────────────────────────────────
 * The flush target hour is stored in localStorage as `orbit_syll_flush_hour`
 * (0-23, UTC). It starts at 0 (midnight UTC) and drifts toward the user's
 * "peak study hour" derived from analytics logs — the UTC hour that appears
 * most frequently as a study session start. The drift is conservative:
 * ±1 hour per day so the schedule never jumps suddenly.
 *
 * ── Offline handling ────────────────────────────────────────────────────────
 * If a flush attempt fails (network unavailable), it is marked as
 * "pending upload" in localStorage (`orbit_syll_pending_upload`).
 * A 30-second retry loop runs while the app is open. When the flush succeeds,
 * the pending flag is cleared.
 *
 * ── Pile persistence ────────────────────────────────────────────────────────
 * The pile is written to `orbit_syll_pile_v1` on every mutation so that app
 * restarts don't lose pending activities.
 *
 * Activity Types:
 *   1 → started_chapter    "Started studying [Ch] in [Sub]"
 *   2 → finished_chapter   "Finished [Ch] in [Sub]!"
 *   3 → finished_subtopic  "Completed the sub-topic [ST] of [Ch]"
 *   4 → revision_logged    "Finished revision #N of [Ch]"
 *   5 → confidence_got_it  "Is feeling confident ('Got It' - V/10) on [Ch]"
 */

import { getSharingSettings, getAnalyticsLogs } from './store';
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

// ─── LocalStorage keys ───────────────────────────────────────────────────────
const LS_PILE_KEY          = 'orbit_syll_pile_v1';
const LS_LAST_FLUSH_DATE   = 'orbit_syll_last_flush_date';  // "YYYY-MM-DD" UTC
const LS_FLUSH_HOUR        = 'orbit_syll_flush_hour';        // 0–23 (UTC hour to flush)
const LS_PENDING_UPLOAD    = 'orbit_syll_pending_upload';    // "true" | absent

// ─── Pile persistence helpers ────────────────────────────────────────────────

function _loadPileFromStorage() {
    try {
        const raw = localStorage.getItem(LS_PILE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
}

function _savePileToStorage(pile) {
    try {
        localStorage.setItem(LS_PILE_KEY, JSON.stringify(pile));
    } catch (e) {
        console.warn('[ActivityTracker] Failed to persist pile:', e);
    }
}

// ─── Date helpers ────────────────────────────────────────────────────────────

/** Returns "YYYY-MM-DD" in UTC */
function _todayUTC() {
    return new Date().toISOString().slice(0, 10);
}

/** Returns the current UTC hour (0–23) */
function _currentUTCHour() {
    return new Date().getUTCHours();
}

// ─── Adaptive flush hour ──────────────────────────────────────────────────────
//
// We start at 0 (midnight UTC). Each time a flush completes successfully, we
// re-compute the peak study hour from local analytics logs, then drift the
// stored flush hour ±1 toward that target — conservative daily drift.

function _getFlushHour() {
    const stored = localStorage.getItem(LS_FLUSH_HOUR);
    const h = stored !== null ? parseInt(stored, 10) : 0;
    return isNaN(h) ? 0 : Math.max(0, Math.min(23, h));
}

function _setFlushHour(h) {
    try {
        localStorage.setItem(LS_FLUSH_HOUR, String(Math.max(0, Math.min(23, h))));
    } catch { /* ignore */ }
}

/**
 * Computes the most frequent UTC hour across all analytics session startTimes.
 * Returns null if there aren't enough sessions to be meaningful (< 3).
 */
function _computePeakStudyHour() {
    try {
        const logs = getAnalyticsLogs?.() || {};
        const sessions = Object.values(logs);
        if (sessions.length < 3) return null;

        const hourCounts = new Array(24).fill(0);
        sessions.forEach(s => {
            if (s.startTime) {
                const h = new Date(s.startTime).getUTCHours();
                hourCounts[h]++;
            }
        });

        const maxCount = Math.max(...hourCounts);
        if (maxCount === 0) return null;
        return hourCounts.indexOf(maxCount);
    } catch {
        return null;
    }
}

/**
 * After a successful flush, drift the stored flush hour ±1 toward the peak
 * study hour from analytics. This is called once per day at most.
 */
function _adaptFlushHour() {
    const peak = _computePeakStudyHour();
    if (peak === null) return; // not enough data yet

    const current = _getFlushHour();
    if (current === peak) return;

    // Drift by at most 1 hour per day in the direction of peak
    const step = peak > current ? 1 : -1;
    _setFlushHour(current + step);
    console.log(`[ActivityTracker] Flush hour drifted ${current} → ${current + step} (target: ${peak})`);
}

// ─── Pile ────────────────────────────────────────────────────────────────────

let _pile = _loadPileFromStorage();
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

function makeKey(type, payload) {
    switch (type) {
        case 1: return `status:${payload.sub}:${payload.ch}:started`;
        case 2: return `status:${payload.sub}:${payload.ch}:finished`;
        case 3: return `subtopic:${payload.ch}:${payload.st}:finished`;
        case 4: return `revision:${payload.ch}:${payload.n}`;
        case 5: return `confidence:${payload.ch}:gotit`;
        default: return `${type}:${JSON.stringify(payload)}`;
    }
}

export async function trackActivity(type, payload, opts = {}) {
    try {
        const settings = getSharingSettings();
        if (!settings?.syllabusActivities) return;

        const key = makeKey(type, payload);
        const oldLen = _pile.length;
        _pile = _pile.filter(e => e.key !== key);

        if (opts.isRevert) {
            if (_pile.length !== oldLen) {
                _savePileToStorage(_pile);
                _notifyListeners();
            }
            return;
        }

        const code = encodeActivity(type, payload);
        if (!code) {
            if (_pile.length !== oldLen) {
                _savePileToStorage(_pile);
                _notifyListeners();
            }
            return;
        }

        let ts;
        try { ts = await getUTCTime() || new Date().toISOString(); }
        catch { ts = new Date().toISOString(); }

        _pile.push({ code, ts, key });
        _savePileToStorage(_pile);
        _notifyListeners();

        _ensureHeartbeat();
    } catch (err) {
        console.warn('[syllabusActivityTracker] trackActivity error:', err);
    }
}

// ─── Pile accessors ──────────────────────────────────────────────────────────

export function getPile() { return [..._pile]; }

export function getPileForDisplay() {
    return _pile.map(e => ({
        sentence: decodeActivity(e.code),
        ts: e.ts,
    }));
}

export function clearPile() {
    _pile = [];
    _savePileToStorage(_pile);
    _notifyListeners();
}

export function getPileSize() { return _pile.length; }

// ─── Adaptive midnight-UTC flush heartbeat ───────────────────────────────────
//
// A 60-second heartbeat checks:
//   1. Has today's UTC date advanced past the last flush date?
//   2. Has the current UTC hour reached or passed the configured flush hour?
// When both are true, flush is triggered.
//
// Additionally, if `orbit_syll_pending_upload` is set, a retry fires every 30s
// regardless of the schedule (in case the previous flush failed due to network).

let _heartbeatTimer = null;
let _retryTimer = null;

function _ensureHeartbeat() {
    if (_heartbeatTimer !== null) return;
    _heartbeatTimer = setInterval(_checkAndFlush, 60 * 1000);
    _ensureRetryLoop();
    console.log('[ActivityTracker] Flush heartbeat started');
}

function _ensureRetryLoop() {
    if (_retryTimer !== null) return;
    _retryTimer = setInterval(_retryPendingUpload, 30 * 1000);
}

async function _checkAndFlush() {
    if (_pile.length === 0) return;

    const today = _todayUTC();
    const lastFlush = localStorage.getItem(LS_LAST_FLUSH_DATE) || null;
    if (lastFlush === today) return; // already flushed today

    const flushHour = _getFlushHour();
    const currentHour = _currentUTCHour();
    if (currentHour < flushHour) return; // not yet the configured hour

    // Time to flush!
    await _triggerFlush();
}

async function _retryPendingUpload() {
    const pending = localStorage.getItem(LS_PENDING_UPLOAD);
    if (!pending || _pile.length === 0) return;
    await _triggerFlush();
}

async function _triggerFlush() {
    try {
        const session = await CustomAuth.getValidSession();
        const userId = session?.user?.id;
        if (!userId) {
            console.log('[ActivityTracker] No signed-in user — skipping flush');
            return;
        }
        await flushPileToTurso(userId);
    } catch (err) {
        console.warn('[ActivityTracker] Flush error:', err);
        // Mark as pending so the retry loop picks it up
        try { localStorage.setItem(LS_PENDING_UPLOAD, 'true'); } catch { /* ignore */ }
    }
}

/** Returns a human-readable expected upload time string (next flush target). */
export function getExpectedUploadTime() {
    if (_pile.length === 0) return null;

    // Check if there is a pending upload from a previous attempt
    const pending = localStorage.getItem(LS_PENDING_UPLOAD);
    if (pending) return 'Pending upload (retrying when online)';

    const flushHour = _getFlushHour();
    const now = new Date();
    const targetUTC = new Date(Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate(),
        flushHour, 0, 0, 0
    ));

    // If target time already passed today, it's tomorrow's target
    if (targetUTC <= now) {
        targetUTC.setUTCDate(targetUTC.getUTCDate() + 1);
    }

    return targetUTC.toLocaleString(undefined, {
        month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit',
    });
}

// Kick off heartbeat on module init if there's already a pile or pending upload
if (_pile.length > 0 || localStorage.getItem(LS_PENDING_UPLOAD)) {
    _ensureHeartbeat();
}

// ─── Flush to Turso ──────────────────────────────────────────────────────────

export async function flushPileToTurso(userId) {
    if (!userId || _pile.length === 0) return;

    try {
        const { ensurePersonalRow, readLastSyllUpdts, writeLastSyllUpdts } = await import('./tursoClient');

        await ensurePersonalRow(userId);

        const existing = await readLastSyllUpdts(userId);
        const existingBatches = Array.isArray(existing) ? existing : [];

        const batchTs = await getUTCTime() || new Date().toISOString();
        const newBatch = { [batchTs]: _pile.map(e => e.code) };

        const MAX_BATCHES = 6;
        const merged = [newBatch, ...existingBatches].slice(0, MAX_BATCHES);

        await writeLastSyllUpdts(userId, merged);

        console.log(`[ActivityTracker] Flushed ${_pile.length} activities to Turso.`);

        // Record flush date and clear pending flag
        try { localStorage.setItem(LS_LAST_FLUSH_DATE, _todayUTC()); } catch { /* ignore */ }
        try { localStorage.removeItem(LS_PENDING_UPLOAD); } catch { /* ignore */ }

        // Drift the flush hour toward the user's peak study time
        _adaptFlushHour();

        clearPile();
    } catch (err) {
        console.warn('[ActivityTracker] flushPileToTurso failed:', err);
        // Mark pending — retry loop will pick it up
        try { localStorage.setItem(LS_PENDING_UPLOAD, 'true'); } catch { /* ignore */ }
        // Do NOT clear the pile
    }
}
