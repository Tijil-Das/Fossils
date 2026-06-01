/**
 * clockDrift.js
 *
 * Background service that checks whether the local machine clock is drifted
 * from true server time. Exposes adaptive time formatting for peer study
 * end-times based on clock health.
 *
 * ── How Time Is Stored ──────────────────────────────────────────────────
 * The joiner picks a wall-clock time (e.g. "11:30 PM") from a time picker.
 * We convert this to a TRUE UTC epoch by:
 *   1. Computing the UTC epoch for their picked local time using their OS timezone.
 *   2. Subtracting their clock's drift offset (so the stored UTC is real-world
 *      accurate, not their skewed clock's version).
 *
 * ── How Time Is Shown (Viewer Side) ─────────────────────────────────────
 * Every viewer receives the true UTC epoch. JavaScript's Date API converts it
 * automatically to the viewer's LOCAL timezone — no manual conversion needed.
 * This means globally distributed users all see the time in THEIR OWN timezone.
 * If a viewer's clock is also compromised, we prefix with a warning.
 *
 * ── Example ─────────────────────────────────────────────────────────────
 * Joiner (India, IST +5:30, clock 5 min fast):
 *   picks "11:30 PM"  →  real moment they mean = 11:25 PM IST  =  18:00 UTC (true)
 *   current Date API gives UTC for 11:30 PM IST = 18:05 UTC (wrong)
 *   fix: 18:05 - 5min drift = 18:00 UTC ✓
 *
 * Viewer (USA, EST -5:00, clock healthy):
 *   new Date(18:00 UTC).toLocaleTimeString() → "1:00 PM"  ← correct EST time
 *   shows: "Until 1:00 PM"
 *
 * Viewer (Germany, CET +1:00, clock 2 min behind):
 *   new Date(18:00 UTC).toLocaleTimeString() → "7:00 PM"
 *   clock compromised → "According to your machine time, 7:00 PM"
 *
 * State stored on window.__orbitClockHealth = {
 *   isCompromised: boolean,
 *   driftOffsetMs: number,  // positive = local ahead of real, negative = behind
 *   lastChecked: number     // epoch ms
 * }
 */

const DRIFT_THRESHOLD_SECONDS = 60;
const RECHECK_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
const SERVER_URL = 'https://timeapi.io/api/Time/current/zone?timeZone=UTC';

let _recheckTimer = null;

/**
 * Runs the clock drift detection check.
 * Measures round-trip time to estimate true server time, then compares
 * to local clock.
 */
export async function runDriftCheck() {
    const prev = window.__orbitClockHealth;
    try {
        const t0 = Date.now();
        const res = await fetch(SERVER_URL, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
        const t1 = Date.now();

        if (!res.ok) throw new Error('Server time fetch failed');

        const json = await res.json();
        // timeapi returns dateTime WITHOUT a timezone suffix (e.g. "2026-06-01T09:00:42.099"),
        // which means new Date() interprets it as LOCAL time, not UTC — causing a massive fake
        // drift for non-UTC users (e.g. IST +5:30 would show ~19800s ahead). Appending 'Z'
        // explicitly forces UTC parsing, which is what we actually want.
        const serverMs = new Date(json.dateTime + 'Z').getTime();
        const rtt = t1 - t0;
        const estimatedServerNow = serverMs + (rtt / 2);
        const driftMs = t1 - estimatedServerNow; // positive = local is ahead

        const health = {
            isCompromised: Math.abs(driftMs) / 1000 > DRIFT_THRESHOLD_SECONDS,
            driftOffsetMs: driftMs,
            lastChecked: Date.now()
        };

        window.__orbitClockHealth = health;
        console.log(`[ClockDrift] Drift: ${(Math.abs(driftMs) / 1000).toFixed(1)}s ${driftMs > 0 ? 'ahead' : 'behind'} — ${health.isCompromised ? '⚠ COMPROMISED' : '✓ HEALTHY'}`);
        return health;
    } catch (e) {
        console.warn('[ClockDrift] Could not reach time server, assuming healthy.', e.message);
        window.__orbitClockHealth = prev || { isCompromised: false, driftOffsetMs: 0, lastChecked: Date.now() };
        return window.__orbitClockHealth;
    }
}

/**
 * Returns the cached clock health state.
 * @returns {{ isCompromised: boolean, driftOffsetMs: number, lastChecked: number }}
 */
export function getClockHealth() {
    return window.__orbitClockHealth || { isCompromised: false, driftOffsetMs: 0, lastChecked: 0 };
}

/**
 * Returns the current UTC epoch (ms), corrected for the local machine's clock drift.
 * Use this for all P2P timestamping so everyone agrees on absolute time.
 * @returns {number}
 */
export function getTrueUtcEpoch() {
    const health = getClockHealth();
    return Date.now() - (health.driftOffsetMs || 0);
}


/**
 * Converts a UTC epoch ms timestamp to a LOCAL TIME STRING for the CURRENT VIEWER.
 *
 * JavaScript's Date API handles global timezone conversion automatically:
 * a UTC epoch from an IST user becomes 1:00 PM for an EST viewer, 7:00 PM for a
 * CET viewer, etc. — with no manual conversion needed.
 *
 * If the viewer's own clock is compromised, we prefix with a contextual warning
 * so they understand the displayed time is relative to their machine's (skewed) clock.
 *
 * @param {number|null} utcEpochMs  The TRUE UTC epoch in milliseconds (drift-corrected by sender).
 * @returns {string|null}
 *   Healthy viewer:     "Until 1:00 PM"
 *   Compromised viewer: "According to your machine time, 1:03 PM"
 */
export function formatStudyEndTime(utcEpochMs) {
    if (!utcEpochMs) return null;
    try {
        // JS auto-converts UTC → viewer's local timezone. Works correctly for any timezone globally.
        const localTimeStr = new Date(utcEpochMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const health = getClockHealth();
        if (health.isCompromised) {
            return `According to your machine time, ${localTimeStr}`;
        }
        return `Until ${localTimeStr}`;
    } catch {
        return null;
    }
}

/**
 * Converts a local wall-clock HH:MM string (as picked in the joiner's time input)
 * into a TRUE UTC epoch ms, corrected for the joiner's own clock drift.
 *
 * WHY DRIFT CORRECTION HERE:
 *   The OS timezone offset (e.g. +5:30 IST) is always correct even when the clock
 *   is drifted — it is static metadata. So `new Date(y,m,d,h,min)` gives the correct
 *   UTC for "11:30 PM IST" regardless of drift.
 *   BUT: the "wall-clock moment" the user means is when THEIR CLOCK shows 11:30 PM.
 *   If their clock is 5 min fast, their 11:30 PM = real 11:25 PM.
 *   So the TRUE UTC epoch = (UTC for 11:30 PM IST) − driftOffsetMs.
 *
 * @param {string} localTimeStr  e.g. "23:30"
 * @returns {number|null}  TRUE UTC epoch ms, drift-corrected.
 */
export function localTimeToUtcEpoch(localTimeStr) {
    if (!localTimeStr) return null;
    const [hours, minutes] = localTimeStr.split(':').map(Number);

    // Use the real "now" for today/tomorrow boundary: corrected for the joiner's drift.
    // This prevents rolling to tomorrow incorrectly when the local clock is very far off.
    const health = getClockHealth();
    const realNowMs = Date.now() - (health.driftOffsetMs || 0); // true server time estimate
    const realNow = new Date(realNowMs);

    const target = new Date(
        realNow.getFullYear(),
        realNow.getMonth(),
        realNow.getDate(),
        hours,
        minutes,
        0,
        0
    );

    // Roll to tomorrow if the picked time has already passed in real time
    if (target.getTime() <= realNowMs) {
        target.setDate(target.getDate() + 1);
    }

    // target.getTime() is the UTC epoch for the picked wall-clock time in their timezone.
    // Now subtract the drift: if their clock is 5 min ahead (driftOffsetMs = +300000),
    // the real UTC moment for their "11:30 PM" is 5 min earlier.
    const trueUtcEpoch = target.getTime() - (health.driftOffsetMs || 0);
    return trueUtcEpoch;
}

/**
 * Returns a warning string if the JOINER's own clock is compromised, describing
 * the impact on their picked time and that it has been auto-corrected.
 * Returns null when the clock is healthy (no warning needed).
 *
 * @returns {string|null}
 */
export function getJoinerClockWarning() {
    const health = getClockHealth();
    if (!health.isCompromised) return null;
    const driftSec = Math.round(Math.abs(health.driftOffsetMs) / 1000);
    const direction = health.driftOffsetMs > 0 ? 'ahead of' : 'behind';
    return `Your machine clock is ~${driftSec}s ${direction} real time. Your picked time has been auto-corrected so it displays accurately to others in their timezones.`;
}

/**
 * Initializes the clock drift service — runs an initial check,
 * schedules re-checks every 15 minutes, and re-checks on tab visibility change.
 */
export function initClockDriftService() {
    runDriftCheck();

    if (_recheckTimer) clearInterval(_recheckTimer);
    _recheckTimer = setInterval(runDriftCheck, RECHECK_INTERVAL_MS);

    const onVisible = () => {
        if (document.visibilityState === 'visible') runDriftCheck();
    };
    document.removeEventListener('visibilitychange', onVisible);
    document.addEventListener('visibilitychange', onVisible);
}
