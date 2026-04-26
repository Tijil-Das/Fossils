'use strict';

/**
 * orbitRoutine.cjs — 10-hour background Drive health-check daemon.
 *
 * Responsibilities:
 *   1. Expire shared files: delete Drive files whose expiresAt has passed,
 *      then remove their entries from Shared_Files.json (appDataFolder).
 *   2. Existence check for shared files: if a non-expired Drive file is
 *      missing from Drive, remove its registry entry.
 *   3. Reconcile backup manifest: same logic as listOrbitBackups — compare
 *      Backup_Details.json entries against actual files in the Backup folder.
 *      Prune stale entries and save the updated manifest.
 *
 * Scheduling:
 *   - On app start, reads a local timestamp file in userData.
 *   - If the file doesn't exist OR last check was >= 10 hours ago → run now.
 *   - After a successful run, save the current timestamp.
 *   - Schedules a setInterval every 10 hours while the app is running.
 *   - All Drive I/O is done with setImmediate + async to avoid blocking.
 */

const path = require('path');
const fs   = require('fs');

const CHECK_INTERVAL_MS = 10 * 60 * 60 * 1000; // 10 hours
let _routineTimer = null;

/** Returns the path of the local timestamp file for this routine. */
function _tsFilePath() {
    const { app } = require('electron');
    return path.join(app.getPath('userData'), 'orbit-routine-ts.json');
}

/** Read the last-checked timestamp (ms). Returns 0 if file missing. */
function _readLastChecked() {
    try {
        const raw = fs.readFileSync(_tsFilePath(), 'utf8');
        return JSON.parse(raw).lastChecked || 0;
    } catch {
        return 0;
    }
}

/** Persist the current timestamp. */
function _writeLastChecked() {
    try {
        fs.writeFileSync(_tsFilePath(), JSON.stringify({ lastChecked: Date.now() }), 'utf8');
    } catch (e) {
        console.warn('[OrbitRoutine] Could not write timestamp:', e.message);
    }
}

/**
 * The actual routine check. Runs asynchronously, never throws to the caller.
 */
async function _runCheck() {
    console.log('[OrbitRoutine] Starting drive health check...');

    try {
        const {
            getDriveClient,
            getSharedManifest,
            saveSharedManifest,
            getManifest,
            saveManifest,
            getBackupFolderId,
        } = require('./drive.cjs');

        const { getOAuthClient } = require('./googleAuth.cjs');
        const auth = getOAuthClient();
        const hasToken = !!(auth.credentials &&
            (auth.credentials.access_token || auth.credentials.refresh_token));

        if (!hasToken) {
            console.log('[OrbitRoutine] No Google auth tokens — skipping check.');
            _writeLastChecked(); // Still update ts so we don't retry every launch
            return;
        }

        const drive = await getDriveClient();
        const now   = Date.now();

        // ── A. Shared files: expire + existence ─────────────────────────────
        try {
            const sharedManifest = await getSharedManifest();
            const shares = sharedManifest.shares || [];
            const validShares = [];

            for (const share of shares) {
                const isExpired = share.expiresAt && new Date(share.expiresAt).getTime() <= now;

                if (isExpired) {
                    // Delete all Drive files for this share
                    let allDeleted = true;
                    for (const fileEntry of (share.files || [])) {
                        try {
                            await drive.files.delete({ fileId: fileEntry.driveFileId });
                            console.log(`[OrbitRoutine] Deleted expired shared file: ${fileEntry.fileName}`);
                        } catch (e) {
                            // 404 = already gone, still consider it cleaned up
                            if (e.code === 404 || e?.response?.status === 404) {
                                console.log(`[OrbitRoutine] Shared file already gone: ${fileEntry.fileName}`);
                            } else {
                                console.warn(`[OrbitRoutine] Could not delete ${fileEntry.fileName}:`, e.message);
                                allDeleted = false;
                            }
                        }
                    }
                    if (allDeleted) {
                        console.log(`[OrbitRoutine] Pruned expired share: ${share.shareId}`);
                        // Don't add to validShares — it's removed from the manifest
                    } else {
                        validShares.push(share); // Retry next time
                    }
                } else {
                    // Not expired — verify that files still exist
                    const stillExistingFiles = [];
                    for (const fileEntry of (share.files || [])) {
                        try {
                            await drive.files.get({ fileId: fileEntry.driveFileId, fields: 'id' });
                            stillExistingFiles.push(fileEntry);
                        } catch (e) {
                            if (e.code === 404 || e?.response?.status === 404) {
                                console.log(`[OrbitRoutine] Shared file missing from Drive, pruning: ${fileEntry.fileName}`);
                            } else {
                                stillExistingFiles.push(fileEntry); // Keep if check fails due to network
                            }
                        }
                    }
                    if (stillExistingFiles.length > 0) {
                        validShares.push({ ...share, files: stillExistingFiles });
                    } else {
                        console.log(`[OrbitRoutine] All files missing for share ${share.shareId}, removing registry.`);
                    }
                }
            }

            if (validShares.length !== shares.length) {
                await saveSharedManifest({ shares: validShares });
                console.log(`[OrbitRoutine] Shared manifest updated: ${shares.length} → ${validShares.length} entries.`);
            }
        } catch (e) {
            console.error('[OrbitRoutine] Shared files check failed:', e.message);
        }

        // ── B. Backup files: reconcile manifest ────────────────────────────
        // Same logic as the pruning inside listOrbitBackups, but without filtering by accountId
        try {
            const manifest = await getManifest();
            const backups  = manifest.backups || [];

            if (backups.length > 0) {
                const backupFolderId = await getBackupFolderId(drive);
                const res = await drive.files.list({
                    q: `'${backupFolderId}' in parents and trashed=false`,
                    fields: 'files(id)',
                });
                const actualFileIds = new Set((res.data.files || []).map(f => f.id));
                const validBackups  = backups.filter(b => actualFileIds.has(b.id));

                if (validBackups.length < backups.length) {
                    console.log(`[OrbitRoutine] Backup manifest: pruning ${backups.length - validBackups.length} missing entries.`);
                    manifest.backups = validBackups;
                    await saveManifest(manifest);
                }
            }
        } catch (e) {
            console.error('[OrbitRoutine] Backup check failed:', e.message);
        }

        _writeLastChecked();
        console.log('[OrbitRoutine] Drive health check complete.');

    } catch (err) {
        console.error('[OrbitRoutine] Unhandled error in check:', err.message);
    }
}

/**
 * Called once from main.cjs after app.whenReady().
 * Runs the check immediately if needed, then schedules every 10h.
 */
function startOrbitRoutine() {
    // Use setImmediate so app initialisation finishes first
    setImmediate(async () => {
        const lastChecked = _readLastChecked();
        const elapsed     = Date.now() - lastChecked;

        if (elapsed >= CHECK_INTERVAL_MS) {
            console.log('[OrbitRoutine] Last check was', Math.round(elapsed / 3600000), 'h ago — running now.');
            await _runCheck();
        } else {
            const remaining = Math.round((CHECK_INTERVAL_MS - elapsed) / 60000);
            console.log(`[OrbitRoutine] Last check recent (${remaining} min until next). Skipping.`);
        }

        // Schedule recurring check every 10 hours
        if (_routineTimer) clearInterval(_routineTimer);
        _routineTimer = setInterval(() => {
            setImmediate(_runCheck);
        }, CHECK_INTERVAL_MS);
    });
}

module.exports = { startOrbitRoutine };
