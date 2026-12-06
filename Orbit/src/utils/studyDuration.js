// ============================================================
// studyDuration.js
// ============================================================
// Pure utility functions for the Live Study Room's presence
// timeline system.
//
// "Presence timeline" is an ordered array of intervals:
//   { type: 'study'|'break', startUtc: epochMs, endUtc: epochMs|null }
//
// Rules:
// - Only 'study' intervals count toward study duration
// - endUtc === null means the interval is currently open/ongoing
// - Intervals within a UTC day are bounded by getTodayUtcMidnight()
// ============================================================

/**
 * Returns the UTC midnight epoch (ms) for today's UTC calendar date.
 * All timeline intervals are clipped to this lower bound so we only
 * count study time within the current UTC day.
 */
export function getTodayUtcMidnight() {
    const now = new Date();
    return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/**
 * Returns the current UTC date string "YYYY-MM-DD".
 */
export function getTodayUtcDate() {
    return new Date().toISOString().split('T')[0];
}

/**
 * Calculates total study seconds for a member from their presence timeline,
 * their offline study seconds today, and any earlier live room seconds.
 *
 * Breaks are naturally excluded (we only sum type='study' intervals).
 * Gaps between rejoins are excluded (there would be no interval spanning them).
 *
 * @param {Object} member - member object with presenceTimeline, offlineStudySecondsToday, etc.
 * @param {number} nowUtc  - current UTC epoch ms (pass Date.now() or a cached value)
 * @returns {number} total study seconds for today
 */
export function calcStudySeconds(member, nowUtc) {
    const timeline = member.presenceTimeline || [];
    const todayStart = getTodayUtcMidnight();

    let studyMs = 0;
    for (const interval of timeline) {
        if (interval.type !== 'study') continue;
        const start = Math.max(interval.startUtc, todayStart);
        const end = interval.endUtc != null ? interval.endUtc : nowUtc;
        if (end > start) studyMs += (end - start);
    }

    const liveSeconds = Math.floor(studyMs / 1000);
    const offlineSeconds = member.offlineStudySecondsToday || 0;
    const earlierLive = member.earlierLiveRoomSecondsToday || 0;

    return liveSeconds + offlineSeconds + earlierLive;
}

/**
 * Formats a total seconds count as a human-readable study duration.
 *
 * < 60s  → "Just started"
 * < 3600 → "X minutes"
 * ≥ 3600 → "Xh Ym"
 *
 * @param {number} totalSeconds
 * @returns {string}
 */
export function formatDuration(totalSeconds) {
    if (totalSeconds < 60) return 'Just started';
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
}

// ---- Timeline mutation helpers ----
// These are pure functions: they return a NEW array (never mutate in place).

/**
 * Opens a new 'study' interval at startUtc.
 * Closes any currently-open interval first.
 */
export function appendStudyInterval(timeline, startUtc) {
    const closed = closeCurrentInterval(timeline, startUtc);
    return [...closed, { type: 'study', startUtc, endUtc: null }];
}

/**
 * Opens a new 'break' interval at startUtc.
 * Closes any currently-open study interval first.
 */
export function openBreakInterval(timeline, startUtc) {
    const closed = closeCurrentInterval(timeline, startUtc);
    return [...closed, { type: 'break', startUtc, endUtc: null }];
}

/**
 * Closes the currently-open break interval and opens a new 'study' interval.
 */
export function closeBreakInterval(timeline, endUtc) {
    const closed = closeCurrentInterval(timeline, endUtc);
    return [...closed, { type: 'study', startUtc: endUtc, endUtc: null }];
}

/**
 * Closes the most recent open interval (endUtc === null) by setting its endUtc.
 * Returns a new array.
 */
export function closeCurrentInterval(timeline, endUtc) {
    if (!timeline.length) return timeline;
    const last = timeline[timeline.length - 1];
    if (last.endUtc !== null) return timeline; // already closed
    return [
        ...timeline.slice(0, -1),
        { ...last, endUtc }
    ];
}

/**
 * Closes all open intervals and returns the sealed timeline.
 * Called at leave time.
 */
export function sealTimeline(timeline, leaveUtc) {
    return closeCurrentInterval(timeline, leaveUtc);
}

/**
 * Resets the timeline for a new UTC day.
 * Keeps the structure but discards all intervals (they belong to yesterday).
 */
export function resetTimelineForNewDay() {
    return [];
}

/**
 * Merges two timelines (authoritative self-report wins).
 * Used during conflict resolution: the member's own PONG timeline
 * is always preferred over the gossip copy.
 * If the incoming timeline has a newer last-interval endUtc, adopt it.
 *
 * @param {Array} local - our stored copy for this member
 * @param {Array} incoming - received from the member's own PONG
 * @returns {Array} merged timeline
 */
export function mergeTimelines(local, incoming) {
    // Self-reports are sovereign — always prefer the incoming timeline
    // from the member themselves (called only when source === member's own PONG)
    if (!incoming || incoming.length === 0) return local;
    return incoming;
}
