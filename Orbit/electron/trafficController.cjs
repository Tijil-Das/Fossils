'use strict';

/**
 * trafficController.cjs
 *
 * Self-contained Node.js module that resolves a file_id to the best available
 * Google Drive mirror link, handling view-rate throttling, cooling periods,
 * and background replication — all backed by Supabase.
 *
 * ── Supabase Schema Expected ────────────────────────────────────────────────
 *
 *  mirrors
 *  ┌──────────────────┬──────────┬────────────────────────────────────────────┐
 *  │ column           │ type     │ notes                                      │
 *  ├──────────────────┼──────────┼────────────────────────────────────────────┤
 *  │ id               │ uuid     │ PK, default gen_random_uuid()              │
 *  │ file_id          │ text     │ logical identifier shared across mirrors   │
 *  │ drive_file_id    │ text     │ actual Google Drive file ID                │
 *  │ drive_link       │ text     │ shareable Google Drive link                │
 *  │ is_original      │ boolean  │ true for the source copy                   │
 *  │ total_views_served│ bigint  │ lifetime view counter                      │
 *  │ is_cooling       │ boolean  │ true while throttle cool-down is active    │
 *  │ cooling_until    │ timestamptz│ when cooling ends (null if not cooling)  │
 *  │ created_at       │ timestamptz│ default now()                            │
 *  └──────────────────┴──────────┴────────────────────────────────────────────┘
 *
 *  view_buckets
 *  ┌──────────────────┬──────────┬────────────────────────────────────────────┐
 *  │ column           │ type     │ notes                                      │
 *  ├──────────────────┼──────────┼────────────────────────────────────────────┤
 *  │ id               │ uuid     │ PK                                         │
 *  │ mirror_id        │ uuid     │ FK → mirrors.id                            │
 *  │ bucket_hour      │ text     │ ISO hour string e.g. "2025-01-15T14:00:00Z"│
 *  │ view_count       │ integer  │ views served in this hour slot             │
 *  │ created_at       │ timestamptz│ default now()                            │
 *  └──────────────────┴──────────┴────────────────────────────────────────────┘
 *
 * ── Configuration ────────────────────────────────────────────────────────────
 *
 *  const tc = require('./trafficController.cjs');
 *  tc.init({
 *    supabaseUrl:          'https://xxx.supabase.co',
 *    supabaseKey:          'sb_publishable_...',
 *    onUnregistered:       async (file_id) => { return { drive_link, drive_file_id }; },
 *    onReplicationNeeded:  async (drive_file_id) => { return { drive_link, drive_file_id }; },
 *  });
 *
 *  const link = await tc.getLink(file_id);
 *  // returns a string (drive link) or false
 */

// ── Constants ─────────────────────────────────────────────────────────────────

/** Maximum allowed mirrors per logical file (1 original + 1 copy). */
const MAX_MIRRORS = 2;

/**
 * Throttle window in milliseconds (2 hours).
 * Views are counted across this rolling window (last 2 hourly buckets).
 */
const THROTTLE_WINDOW_HOURS = 2;

/** View threshold per mirror per THROTTLE_WINDOW_HOURS before marking cooling. */
const THROTTLE_LIMIT = 40;

/** How long (ms) a cooling mirror stays off-limits. */
const COOLING_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours

/** Delete bucket rows older than this many milliseconds (passive cleanup). */
const BUCKET_CLEANUP_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

// ── Module state ──────────────────────────────────────────────────────────────

let _supabase = null;
let _onUnregistered = null;
let _onReplicationNeeded = null;
let _ready = false;

// ── Init ──────────────────────────────────────────────────────────────────────

/**
 * Initialize the traffic controller. Must be called once before getLink().
 *
 * @param {object} config
 * @param {string}   config.supabaseUrl          - Supabase project URL
 * @param {string}   config.supabaseKey          - Supabase publishable/anon key
 * @param {Function} config.onUnregistered       - async (file_id) => { drive_link, drive_file_id }
 * @param {Function} config.onReplicationNeeded  - async (drive_file_id) => { drive_link, drive_file_id }
 */
function init({ supabaseUrl, supabaseKey, onUnregistered, onReplicationNeeded }) {
    if (!supabaseUrl || !supabaseKey) {
        throw new Error('[TrafficController] supabaseUrl and supabaseKey are required.');
    }
    if (typeof onUnregistered !== 'function') {
        throw new Error('[TrafficController] onUnregistered must be an async function.');
    }
    if (typeof onReplicationNeeded !== 'function') {
        throw new Error('[TrafficController] onReplicationNeeded must be an async function.');
    }

    // Lazy-load @supabase/supabase-js so the module doesn't crash if Supabase
    // isn't installed in environments that don't need it.
    const { createClient } = require('@supabase/supabase-js');
    _supabase = createClient(supabaseUrl, supabaseKey);
    _onUnregistered = onUnregistered;
    _onReplicationNeeded = onReplicationNeeded;
    _ready = true;

    console.log('[TrafficController] Initialized.');
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Resolve a file_id to the best available Google Drive link.
 *
 * Returns a drive link string on success, or `false` when no valid mirror
 * is currently available.
 *
 * @param {string} file_id
 * @returns {Promise<string|false>}
 */
async function getLink(file_id) {
    _assertReady();

    try {
        // Passive cleanup — fire and forget, never blocks the caller.
        _cleanupOldBuckets().catch(e =>
            console.warn('[TrafficController] Bucket cleanup error:', e.message)
        );

        // ── Step 1: Look up all mirrors for this file_id ──────────────────────
        const mirrors = await _fetchMirrors(file_id);

        // ── Step 2: Not registered at all ────────────────────────────────────
        if (!mirrors || mirrors.length === 0) {
            // Return false immediately, then handle registration in background.
            _handleUnregistered(file_id).catch(e =>
                console.warn('[TrafficController] Background registration error:', e.message)
            );
            return false;
        }

        // ── Step 3: Refresh cooling status ───────────────────────────────────
        //    A mirror whose cooling_until has passed should be un-cooled.
        const now = Date.now();
        const updatedMirrors = await _refreshCoolingStatus(mirrors, now);

        // ── Step 4: Pick the best active mirror ───────────────────────────────
        const active = updatedMirrors.filter(m => !m.is_cooling);

        if (active.length === 0) {
            // All mirrors are cooling.
            _handleAllCooling(updatedMirrors).catch(e =>
                console.warn('[TrafficController] All-cooling handler error:', e.message)
            );
            return false;
        }

        // Sort by total_views_served ascending — least-used first.
        active.sort((a, b) => (a.total_views_served ?? 0) - (b.total_views_served ?? 0));
        const chosen = active[0];

        // ── Step 5: Return the link, handle counting in background ───────────
        _handleViewAccounting(chosen, updatedMirrors).catch(e =>
            console.warn('[TrafficController] View accounting error:', e.message)
        );

        return chosen.drive_link;

    } catch (err) {
        console.error('[TrafficController] getLink error:', err.message);
        return false;
    }
}

// ── Internal helpers ──────────────────────────────────────────────────────────

function _assertReady() {
    if (!_ready) throw new Error('[TrafficController] Call init() before getLink().');
}

/**
 * Fetch all mirror rows for a given file_id.
 * @returns {Array|null}
 */
async function _fetchMirrors(file_id) {
    const { data, error } = await _supabase
        .from('mirrors')
        .select('*')
        .eq('file_id', file_id);

    if (error) throw new Error(`mirrors select failed: ${error.message}`);
    return data ?? [];
}

/**
 * For any mirror whose cooling_until has passed, un-cool it in DB and in
 * the local array so this request can use it.
 */
async function _refreshCoolingStatus(mirrors, nowMs) {
    const toUnCool = mirrors.filter(m => {
        if (!m.is_cooling) return false;
        if (!m.cooling_until) return true; // no end date — un-cool defensively
        return new Date(m.cooling_until).getTime() <= nowMs;
    });

    if (toUnCool.length === 0) return mirrors;

    const ids = toUnCool.map(m => m.id);
    const { error } = await _supabase
        .from('mirrors')
        .update({ is_cooling: false, cooling_until: null })
        .in('id', ids);

    if (error) {
        console.warn('[TrafficController] Failed to un-cool mirrors:', error.message);
        return mirrors; // return original on failure — conservative
    }

    // Reflect changes locally so the same request can use them.
    return mirrors.map(m =>
        ids.includes(m.id) ? { ...m, is_cooling: false, cooling_until: null } : m
    );
}

/**
 * Called in the background when a file_id is completely unknown.
 * Invokes the provided callback to get the original link, then registers
 * both mirrors and view_buckets rows.
 */
async function _handleUnregistered(file_id) {
    let result;
    try {
        result = await _onUnregistered(file_id);
    } catch (e) {
        console.error('[TrafficController] onUnregistered callback threw:', e.message);
        return;
    }

    if (!result || !result.drive_link || !result.drive_file_id) {
        console.warn('[TrafficController] onUnregistered returned no usable data for', file_id);
        return;
    }

    await _registerMirror({
        file_id,
        drive_file_id: result.drive_file_id,
        drive_link: result.drive_link,
        is_original: true,
    });
}

/**
 * Called in the background when a mirror is cooling and it's the only one.
 * If the cooling mirror is the original and there's no copy yet, triggers
 * replication and registers the new copy.
 */
async function _handleAllCooling(mirrors) {
    // Only attempt replication if we're below the mirror cap.
    if (mirrors.length >= MAX_MIRRORS) return;

    // Find the original to replicate from.
    const original = mirrors.find(m => m.is_original) ?? mirrors[0];

    let result;
    try {
        result = await _onReplicationNeeded(original.drive_file_id);
    } catch (e) {
        console.error('[TrafficController] onReplicationNeeded callback threw:', e.message);
        return;
    }

    if (!result || !result.drive_link || !result.drive_file_id) {
        console.warn('[TrafficController] onReplicationNeeded returned no usable data.');
        return;
    }

    await _registerMirror({
        file_id: original.file_id,
        drive_file_id: result.drive_file_id,
        drive_link: result.drive_link,
        is_original: false,
    });
}

/**
 * Insert a new row into mirrors (and an initial view_buckets row).
 */
async function _registerMirror({ file_id, drive_file_id, drive_link, is_original }) {
    const { data: mirrorRow, error: mirrorErr } = await _supabase
        .from('mirrors')
        .insert({
            file_id,
            drive_file_id,
            drive_link,
            is_original,
            total_views_served: 0,
            is_cooling: false,
            cooling_until: null,
        })
        .select()
        .single();

    if (mirrorErr) {
        console.error('[TrafficController] Failed to register mirror:', mirrorErr.message);
        return;
    }

    // Create the first view bucket so the row always exists.
    await _upsertViewBucket(mirrorRow.id);

    console.log(`[TrafficController] Registered mirror for file_id="${file_id}" (original=${is_original})`);
}

/**
 * Background view accounting for the chosen mirror.
 * 1. Increment the hourly view bucket.
 * 2. Increment total_views_served on the mirror.
 * 3. Check if the 2-hour rolling window has hit the throttle threshold.
 * 4. If so, mark the mirror cooling for 24 hrs.
 * 5. If cooling AND mirror count < MAX and no copy exists, trigger replication.
 */
async function _handleViewAccounting(chosenMirror, allMirrors) {
    // 1. Upsert the current hour bucket (+1 view).
    const newBucketCount = await _upsertViewBucket(chosenMirror.id);

    // 2. Increment lifetime counter.
    const { error: counterErr } = await _supabase
        .from('mirrors')
        .update({ total_views_served: (chosenMirror.total_views_served ?? 0) + 1 })
        .eq('id', chosenMirror.id);

    if (counterErr) {
        console.warn('[TrafficController] Failed to increment total_views_served:', counterErr.message);
    }

    // 3. Sum views across the throttle window (last THROTTLE_WINDOW_HOURS hour slots).
    const windowViews = await _getWindowViews(chosenMirror.id);

    if (windowViews < THROTTLE_LIMIT) return; // Still within limit.

    // 4. Throttle hit — mark this mirror cooling.
    const coolingUntil = new Date(Date.now() + COOLING_DURATION_MS).toISOString();
    const { error: coolErr } = await _supabase
        .from('mirrors')
        .update({ is_cooling: true, cooling_until: coolingUntil })
        .eq('id', chosenMirror.id);

    if (coolErr) {
        console.warn('[TrafficController] Failed to mark mirror cooling:', coolErr.message);
    } else {
        console.log(`[TrafficController] Mirror ${chosenMirror.id} marked cooling until ${coolingUntil}`);
    }

    // 5. Check if replication is needed.
    const otherActive = allMirrors.filter(m => m.id !== chosenMirror.id && !m.is_cooling);
    const totalCount = allMirrors.length;

    if (otherActive.length === 0 && totalCount < MAX_MIRRORS) {
        // No other active mirror and we're under the cap — replicate.
        _handleAllCooling([{ ...chosenMirror, is_cooling: true, cooling_until: coolingUntil }, ...allMirrors.filter(m => m.id !== chosenMirror.id)]).catch(e =>
            console.warn('[TrafficController] Replication trigger error:', e.message)
        );
    }
}

/**
 * Upsert a view bucket for the current hour, incrementing view_count by 1.
 * Returns the new view_count for the current hour bucket.
 *
 * Strategy: SELECT then INSERT/UPDATE because Supabase upsert requires a
 * unique constraint on (mirror_id, bucket_hour).
 *
 * Assumes the table has a UNIQUE constraint on (mirror_id, bucket_hour).
 * If not present, create it:
 *   ALTER TABLE view_buckets ADD CONSTRAINT uq_mirror_hour UNIQUE (mirror_id, bucket_hour);
 */
async function _upsertViewBucket(mirror_id) {
    const bucketHour = _currentBucketHour();

    // Use Supabase upsert with onConflict to atomically increment.
    // Supabase doesn't support server-side increment in upsert directly,
    // so we do a read-modify-write (acceptable at this traffic scale).
    const { data: existing } = await _supabase
        .from('view_buckets')
        .select('id, view_count')
        .eq('mirror_id', mirror_id)
        .eq('bucket_hour', bucketHour)
        .single();

    if (existing) {
        const newCount = (existing.view_count ?? 0) + 1;
        await _supabase
            .from('view_buckets')
            .update({ view_count: newCount })
            .eq('id', existing.id);
        return newCount;
    } else {
        await _supabase
            .from('view_buckets')
            .insert({ mirror_id, bucket_hour: bucketHour, view_count: 1 });
        return 1;
    }
}

/**
 * Sum view_count across the last THROTTLE_WINDOW_HOURS hour buckets for a mirror.
 */
async function _getWindowViews(mirror_id) {
    // Build the list of hour bucket strings for the window.
    const now = Date.now();
    const buckets = [];
    for (let i = 0; i < THROTTLE_WINDOW_HOURS; i++) {
        buckets.push(_bucketHourFor(now - i * 60 * 60 * 1000));
    }

    const { data, error } = await _supabase
        .from('view_buckets')
        .select('view_count')
        .eq('mirror_id', mirror_id)
        .in('bucket_hour', buckets);

    if (error) {
        console.warn('[TrafficController] Failed to fetch window views:', error.message);
        return 0;
    }

    return (data ?? []).reduce((sum, row) => sum + (row.view_count ?? 0), 0);
}

/**
 * Passive background cleanup of old bucket rows (older than BUCKET_CLEANUP_AGE_MS).
 */
async function _cleanupOldBuckets() {
    const cutoff = new Date(Date.now() - BUCKET_CLEANUP_AGE_MS).toISOString();
    const { error } = await _supabase
        .from('view_buckets')
        .delete()
        .lt('created_at', cutoff);

    if (error) {
        console.warn('[TrafficController] Bucket cleanup failed:', error.message);
    }
}

// ── Time-bucket helpers ───────────────────────────────────────────────────────

/** Returns a truncated ISO string for the current UTC hour, e.g. "2025-01-15T14:00:00Z". */
function _currentBucketHour() {
    return _bucketHourFor(Date.now());
}

/** Returns a truncated ISO hour string for a given epoch milliseconds value. */
function _bucketHourFor(ms) {
    const d = new Date(ms);
    d.setUTCMinutes(0, 0, 0);
    return d.toISOString().replace('.000Z', 'Z'); // e.g. "2025-01-15T14:00:00Z"
}

// ── Exports ───────────────────────────────────────────────────────────────────

module.exports = { init, getLink };
