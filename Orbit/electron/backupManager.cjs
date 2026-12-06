/**
 * Backup Manager - Advanced Session-Based System
 * Supports true resumability across app restarts.
 */

const path = require('path');
const fs = require('fs');
const { app } = require('electron');
const archiver = require('archiver');
const unzipper = require('unzipper');

const {
    resumableUploadToDrive,
    resumableDownloadFromDrive,
    getManifest,
    saveManifest,
    deleteFromDrive,
    listOrbitBackups,
    getFileSize
} = require('./drive.cjs');

const {
    createSession,
    loadSessionState,
    getActiveSession,
    updateSession,
    pauseSession,
    completeSession,
    cancelSession,
    cleanupOrphanedSessions,
    saveSessionState
} = require('./transferSession.cjs');

// Data directory
const DATA_DIR = path.join(app.getPath('userData'), 'Data');

// Active transfer state
let currentAbortController = null;
let currentSessionId = null;
let isPaused = false;
let isCancelling = false; // Distinguishes cancel from pause

// ============================================
// COMPRESSION WITH BYTE-LEVEL PROGRESS
// ============================================

/**
 * Compress data folder to zip with accurate byte-level progress
 */
/**
 * Compress data folder to zip with accurate byte-level progress
 */
async function compressWithProgress(snapshotPath, zipPath, onProgress, abortSignal) {
    return new Promise(async (resolve, reject) => {
        // Check for cancellation before even starting
        if (abortSignal && abortSignal.aborted) {
            return reject(new Error('ABORTED'));
        }

        try {
            // Calculate total size ASYNCHRONOUSLY
            let totalBytes = 0;

            const calculateSizeAsync = async (dir) => {
                let size = 0;
                const items = await fs.promises.readdir(dir);
                for (const item of items) {
                    if (abortSignal && abortSignal.aborted) return 0; // Early exit
                    const fullPath = path.join(dir, item);
                    try {
                        const stat = await fs.promises.stat(fullPath);
                        if (stat.isDirectory()) {
                            size += await calculateSizeAsync(fullPath);
                        } else {
                            size += stat.size;
                        }
                    } catch (e) { /* ignore access errors */ }
                }
                return size;
            };

            totalBytes = await calculateSizeAsync(snapshotPath);
            console.log(`[Compress] Total source bytes: ${totalBytes}`);

            // Check abort AFTER size calculation (this is where we were stuck before)
            if (abortSignal && abortSignal.aborted) {
                return reject(new Error('ABORTED'));
            }

            const output = fs.createWriteStream(zipPath);
            const archive = archiver('zip', { zlib: { level: 6 } });

            let processedBytes = 0;
            let lastReportedPercent = -1;
            let isAborted = false;

            // Abort handler - destroy streams immediately
            const handleAbort = () => {
                if (isAborted) return;
                isAborted = true;
                console.log('[Compress] Abort signal received, terminating archiver...');
                archive.abort();
                output.destroy();
                reject(new Error('ABORTED'));
            };

            if (abortSignal) {
                abortSignal.addEventListener('abort', handleAbort);
            }

            output.on('close', () => {
                if (abortSignal) abortSignal.removeEventListener('abort', handleAbort);
                if (!isAborted) {
                    if (onProgress) onProgress(100);
                    resolve();
                }
            });

            output.on('error', (err) => {
                if (abortSignal) abortSignal.removeEventListener('abort', handleAbort);
                if (!isAborted) reject(err);
            });

            archive.on('error', (err) => {
                if (abortSignal) abortSignal.removeEventListener('abort', handleAbort);
                if (!isAborted) reject(err);
            });

            // Track entry-level progress
            archive.on('entry', (entry) => {
                if (isAborted) return;
                if (entry.stats && entry.stats.size) {
                    processedBytes += entry.stats.size;
                    const percent = Math.min(99, Math.round((processedBytes / totalBytes) * 100));
                    if (percent !== lastReportedPercent) {
                        lastReportedPercent = percent;
                        if (onProgress) onProgress(percent);
                    }
                }
            });

            archive.pipe(output);
            archive.directory(snapshotPath, false);
            archive.finalize();

        } catch (err) {
            reject(err);
        }
    });
}


// ============================================
// EXTRACTION WITH BYTE-LEVEL PROGRESS
// ============================================

/**
 * Extract zip with byte-level progress tracking
 */
/**
 * Extract zip with byte-level progress tracking
 */
async function extractWithProgress(zipPath, destPath, onProgress, abortSignal) {
    try {
        const stat = await fs.promises.stat(zipPath);
        const totalSize = stat.size;
        let readBytes = 0;
        let lastReportedPercent = -1;

        // Check abort before starting
        if (abortSignal && abortSignal.aborted) {
            throw new Error('ABORTED');
        }

        return new Promise((resolve, reject) => {
            const source = fs.createReadStream(zipPath);
            let isAborted = false;

            const handleAbort = () => {
                if (isAborted) return;
                isAborted = true;
                console.log('[Extract] Abort signal received, stopping extraction...');
                source.destroy();
                reject(new Error('ABORTED'));
            };

            if (abortSignal) {
                abortSignal.addEventListener('abort', handleAbort);
            }

            source.on('data', (chunk) => {
                if (isAborted) return;
                readBytes += chunk.length;
                const percent = Math.min(99, Math.round((readBytes / totalSize) * 100));
                if (percent !== lastReportedPercent) {
                    lastReportedPercent = percent;
                    if (onProgress) onProgress(percent);
                }
            });

            source.on('error', (err) => {
                if (abortSignal) abortSignal.removeEventListener('abort', handleAbort);
                if (!isAborted) reject(err);
            });

            const extractor = unzipper.Extract({ path: destPath });

            extractor.on('close', () => {
                if (abortSignal) abortSignal.removeEventListener('abort', handleAbort);
                if (!isAborted) {
                    if (onProgress) onProgress(100);
                    resolve();
                }
            });

            extractor.on('error', (err) => {
                if (abortSignal) abortSignal.removeEventListener('abort', handleAbort);
                if (!isAborted) reject(err);
            });

            source.pipe(extractor);
        });
    } catch (err) {
        throw err;
    }
}


// ============================================
// CREATE BACKUP (Session-Based)
// ============================================

/**
 * Create a new backup or resume an existing session
 * @param {string} name - Backup name
 * @param {string} description - Backup description
 * @param {Function} onProgress - Progress callback (phase, percent, canPause)
 * @param {Object} existingSession - Optional existing session to resume
 * @param {string} sourceAccount - Account name that initiated this backup
 * @param {Function} [getPasswordHashes] - Optional: async fn() => { accountName: hash } — called to collect bcrypt hashes to include in archive
 */
async function createBackup(name, description = '', onProgress, existingSession = null, sourceAccount = 'Account 1', getPasswordHashes = null, accountId = null) {
    let session = existingSession;

    try {
        // Initialize or resume session
        if (!session) {
            // Check for duplicate names
            const manifest = await getManifest();
            const existingNames = (manifest.backups || []).map(b => b.name.toLowerCase());
            if (existingNames.includes(name.toLowerCase())) {
                throw new Error(`Backup name '${name}' already exists. Please choose a unique name.`);
            }

            session = createSession('backup', { name, description });
        }

        currentSessionId = session.sessionId;
        currentAbortController = new AbortController();
        isPaused = false;

        // Phase 1: Create Snapshot (only if not already done)
        const snapshotDataExists = await fs.promises.access(path.join(session.snapshotPath, 'Data')).then(() => true).catch(() => false);
        if (session.phase === 'compressing' && !snapshotDataExists) {
            if (onProgress) onProgress('Preparing snapshot...', 0, false);

            const dataDirExists = await fs.promises.access(DATA_DIR).then(() => true).catch(() => false);
            if (!dataDirExists) {
                throw new Error("No Data folder found to backup!");
            }

            // Copy Data to snapshot
            await fs.promises.mkdir(session.snapshotPath, { recursive: true });

            // Ensure DB is closed to flush WAL and release locks before copying
            try { require('./db.cjs').closeDb(); } catch (e) {}

            // Async copy to prevent blocking main thread
            await fs.promises.cp(DATA_DIR, path.join(session.snapshotPath, 'Data'), { recursive: true });

            // Include encrypted password hashes (NOT API keys)
            if (typeof getPasswordHashes === 'function') {
                try {
                    const hashes = await getPasswordHashes();
                    if (hashes && Object.keys(hashes).length > 0) {
                        await fs.promises.writeFile(
                            path.join(session.snapshotPath, 'Data', 'passwords.json'),
                            JSON.stringify(hashes),
                            'utf8'
                        );
                        console.log('[Backup] Password hashes included for accounts:', Object.keys(hashes));
                    }
                } catch (e) {
                    console.warn('[Backup] Failed to collect password hashes:', e.message);
                }
            }

            // *** CANCELLATION CHECK after snapshot copy ***
            if (isCancelling) {
                isCancelling = false;
                await cancelSession(session.sessionId);
                currentSessionId = null;
                currentAbortController = null;
                return { success: false, cancelled: true };
            }

            updateSession(session.sessionId, { phase: 'compressing' });
        }

        // Phase 2: Compress (only if zip doesn't exist or incomplete)
        if (session.phase === 'compressing') {
            const zipExists = await fs.promises.access(session.zipPath).then(() => true).catch(() => false);
            if (!zipExists) {
                if (onProgress) onProgress('Compressing data...', 0, false);

                await compressWithProgress(
                    path.join(session.snapshotPath, 'Data'),
                    session.zipPath,
                    (percent) => {
                        if (onProgress) onProgress('Compressing data...', percent, false);
                    },
                    currentAbortController.signal  // *** PASS ABORT SIGNAL ***
                );
            }

            // *** CRITICAL: Check cancellation AFTER compression completes ***
            // This prevents transitioning to upload when the compressor ran to finish after cancel
            if (isCancelling) {
                isCancelling = false;
                await cancelSession(session.sessionId);
                currentSessionId = null;
                currentAbortController = null;
                return { success: false, cancelled: true };
            }

            // Update session for upload phase (async stat)
            const zipStat = await fs.promises.stat(session.zipPath);
            const zipSize = zipStat.size;
            updateSession(session.sessionId, {
                phase: 'uploading',
                totalBytes: zipSize,
                bytesTransferred: 0
            });
            session = loadSessionState(session.sessionId);
        }

        // Phase 3: Upload (resumable)
        if (session.phase === 'uploading') {
            // Use saved progress when resuming, not 0
            const initialProgress = session.progressPercent || 0;
            if (onProgress) onProgress('Uploading...', initialProgress, true);

            try {
                const fileId = await resumableUploadToDrive(
                    session,
                    (bytesUploaded, totalBytes, sessionUri) => {
                        const percent = Math.round((bytesUploaded / totalBytes) * 100);
                        if (onProgress) onProgress('Uploading...', percent, true);

                        // Persist progress
                        updateSession(session.sessionId, {
                            bytesTransferred: bytesUploaded,
                            sessionUri: sessionUri,
                            progressPercent: percent
                        });
                    },
                    currentAbortController.signal
                );

                // Phase 4: Finalize
                if (onProgress) onProgress('Finalizing...', 100, false);

                const timestamp = new Date().toISOString();
                const finalZipStat = await fs.promises.stat(session.zipPath);
                const newBackupEntry = {
                    id: fileId,
                    name: name,
                    description: description,
                    timestamp: timestamp,
                    sizeBytes: finalZipStat.size,
                    fileName: path.basename(session.zipPath),
                    sourceAccount: sourceAccount,   // ← account name (display only)
                    accountId: accountId || null    // ← stable UUID for filtering
                };

                const manifest = await getManifest();
                const newManifest = {
                    backups: [...(manifest.backups || []), newBackupEntry]
                };
                await saveManifest(newManifest);

                // Complete and cleanup
                completeSession(session.sessionId);
                currentSessionId = null;
                currentAbortController = null;

                return { success: true, backup: newBackupEntry };

            } catch (uploadError) {
                // Treat archiver abort errors as 'PAUSED' (signal-based abort goes here too)
                const isAborted = uploadError.message === 'PAUSED' || uploadError.message === 'ABORTED';
                if (isAborted && !isCancelling) {
                    console.log('[Backup] Paused by user');
                    pauseSession(session.sessionId);
                    return { success: false, paused: true, sessionId: session.sessionId };
                }
                // If cancelling, don't throw - cancelTransfer already handled cleanup
                if (isCancelling) {
                    isCancelling = false; // Reset for next transfer
                    return { success: false, cancelled: true };
                }
                throw uploadError;
            }
        }

        // If we somehow fall through (e.g. session phase was unexpected) just cancel
        if (isCancelling) {
            isCancelling = false;
            return { success: false, cancelled: true };
        }
        return { success: false, error: 'Unexpected session state' };

    } catch (error) {
        console.error("Backup Error:", error);

        // Treat ABORTED as cancelled (from compressor abort signal)
        if (error.message === 'ABORTED' || isCancelling) {
            isCancelling = false;
            if (session) await cancelSession(session.sessionId);
            currentSessionId = null;
            currentAbortController = null;
            return { success: false, cancelled: true };
        }

        // Check if it was a pause action
        if (isPaused && !isCancelling) {
            console.log('[Backup] Paused detected via flag');
            return { success: false, paused: true, sessionId: session?.sessionId };
        }

        if (session) {
            cancelSession(session.sessionId);
        }
        currentSessionId = null;
        currentAbortController = null;

        return { success: false, error: error.message };
    }
}

// ============================================
// RESTORE BACKUP (Session-Based)
// ============================================


/**
 * Restore a backup or resume an existing session
 * @param {string} driveFileId
 * @param {Function} onProgress
 * @param {Object} [existingSession]
 * @param {Function} [restorePasswordHashes] - Optional: async fn(hashMap) — called after restore to reapply hashes to keytar
 */
async function restoreBackup(driveFileId, onProgress, existingSession = null, restorePasswordHashes = null) {
    let session = existingSession;

    try {
        // Initialize or resume session
        if (!session) {
            const totalBytes = await getFileSize(driveFileId);
            session = createSession('restore', { driveFileId });
            updateSession(session.sessionId, { totalBytes, driveFileId });
            session = loadSessionState(session.sessionId);
        }

        currentSessionId = session.sessionId;
        currentAbortController = new AbortController();
        isPaused = false;

        // Phase 1: Download (resumable)
        if (session.phase === 'downloading') {
            // Use saved progress when resuming, not 0
            const initialProgress = session.progressPercent || 0;
            if (onProgress) onProgress('Downloading backup...', initialProgress, true);

            try {
                await resumableDownloadFromDrive(
                    session,
                    (bytesDownloaded, totalBytes) => {
                        const percent = Math.round((bytesDownloaded / totalBytes) * 100);
                        if (onProgress) onProgress('Downloading backup...', percent, true);

                        updateSession(session.sessionId, {
                            bytesTransferred: bytesDownloaded,
                            progressPercent: percent
                        });
                    },
                    currentAbortController.signal
                );

                updateSession(session.sessionId, { phase: 'extracting' });
                session = loadSessionState(session.sessionId);
                console.log('[Restore] Download complete, phase updated to:', session.phase);

            } catch (downloadError) {
                if (downloadError.message === 'PAUSED' && !isCancelling) {
                    console.log('[Restore] Paused by user');
                    pauseSession(session.sessionId);
                    return { success: false, paused: true, sessionId: session.sessionId };
                }
                // If cancelling, cancelTransfer already handled cleanup
                if (isCancelling) {
                    isCancelling = false; // Reset for next transfer
                    return { success: false, cancelled: true };
                }
                throw downloadError;
            }
        }

        // Phase 2: Extract
        if (session.phase === 'extracting') {
            if (onProgress) onProgress('Extracting data...', 0, false);

            const extractPath = path.join(session.sessionPath, 'extracted');
            await fs.promises.mkdir(extractPath, { recursive: true });

            await extractWithProgress(
                session.zipPath,
                extractPath,
                (percent) => {
                    if (onProgress) onProgress('Extracting data...', percent, false);
                },
                currentAbortController.signal  // *** PASS ABORT SIGNAL ***
            );

            // *** CANCELLATION CHECK after extraction ***
            if (isCancelling) {
                isCancelling = false;
                await cancelSession(session.sessionId);
                currentSessionId = null;
                currentAbortController = null;
                return { success: false, cancelled: true };
            }

            // Phase 3: Apply restore - FLUSH current data completely
            // NOTE: We only delete existing data AFTER successful extraction to avoid data loss
            if (onProgress) onProgress('Applying restore...', 100, false);

            const dataSubfolderPath = path.join(extractPath, 'Data');
            const extractedItems = await fs.promises.readdir(extractPath);
            const hasDataSubfolder = extractedItems.includes('Data') &&
                (await fs.promises.stat(dataSubfolderPath)).isDirectory();

            // Determine the source to move from
            const restoreSourcePath = hasDataSubfolder ? dataSubfolderPath : extractPath;

            // Verify source is valid before nuking current data
            const sourceItems = await fs.promises.readdir(restoreSourcePath).catch(() => []);
            if (sourceItems.length === 0) {
                throw new Error('Extracted backup appears to be empty — restore aborted to protect existing data.');
            }

            // NOW safe to delete current data (source is verified)
            const dataDirExists = await fs.promises.access(DATA_DIR).then(() => true).catch(() => false);
            if (dataDirExists) {
                // Ensure DB is closed and unlocked before removing
                try { require('./db.cjs').closeDb(); } catch (e) {}
                await fs.promises.rm(DATA_DIR, { recursive: true, force: true });
            }

            if (hasDataSubfolder) {
                console.log('[Restore] Found Data subfolder, moving to:', DATA_DIR);
                // Try rename first (fast move), fallback to copy if cross-device
                try {
                    await fs.promises.rename(dataSubfolderPath, DATA_DIR);
                } catch (err) {
                    if (err.code === 'EXDEV') {
                        await fs.promises.cp(dataSubfolderPath, DATA_DIR, { recursive: true });
                    } else {
                        throw err;
                    }
                }
            } else {
                console.log('[Restore] No Data subfolder, copying entire extracted contents to:', DATA_DIR);
                await fs.promises.cp(extractPath, DATA_DIR, { recursive: true });
            }

            // Verify data was copied (async)
            const verifyExists = await fs.promises.access(DATA_DIR).then(() => true).catch(() => false);
            if (verifyExists) {
                const restoredItems = await fs.promises.readdir(DATA_DIR);
                console.log('[Restore] Data directory now contains:', restoredItems);
            } else {
                console.error('[Restore] ERROR: DATA_DIR does not exist after restore!');
            }

            // Restore password hashes from backup (if included in archive)
            if (typeof restorePasswordHashes === 'function') {
                try {
                    const pwdFile = path.join(DATA_DIR, 'passwords.json');
                    const pwdExists = await fs.promises.access(pwdFile).then(() => true).catch(() => false);
                    if (pwdExists) {
                        const raw = await fs.promises.readFile(pwdFile, 'utf8');
                        const hashes = JSON.parse(raw);
                        await restorePasswordHashes(hashes);
                        // Remove the passwords.json from DATA_DIR so it's not left on disk
                        await fs.promises.unlink(pwdFile).catch(() => { });
                        console.log('[Restore] Password hashes restored for accounts:', Object.keys(hashes));
                    }
                } catch (e) {
                    console.warn('[Restore] Failed to restore password hashes:', e.message);
                }
            }

            // Complete and cleanup
            await completeSession(session.sessionId);
            currentSessionId = null;
            currentAbortController = null;

            // Find out which account this backup was tagged with so the caller can switch
            let sourceAccount = null;
            try {
                const manifest = await getManifest();
                const backupEntry = (manifest.backups || []).find(b => b.id === session.driveFileId);
                if (backupEntry && backupEntry.sourceAccount) {
                    sourceAccount = backupEntry.sourceAccount;
                }
            } catch { }

            return { success: true, sourceAccount };
        }

    } catch (error) {
        console.error("[Restore] Error:", error);

        // Treat ABORTED as cancelled (from extract abort signal)
        if (error.message === 'ABORTED' || isCancelling) {
            isCancelling = false;
            if (session) await cancelSession(session.sessionId);
            currentSessionId = null;
            currentAbortController = null;
            return { success: false, cancelled: true };
        }

        // Check if it was a pause action
        if (isPaused && !isCancelling) {
            console.log('[Restore] Paused detected via flag');
            return { success: false, paused: true, sessionId: session?.sessionId };
        }

        if (session) {
            await cancelSession(session.sessionId);
        }
        currentSessionId = null;
        currentAbortController = null;

        return { success: false, error: error.message };
    }
}


// ============================================
// TRANSFER CONTROLS
// ============================================

function pauseTransfer() {
    if (currentAbortController && !isPaused && !isCancelling) {
        isPaused = true;
        currentAbortController.abort();
        console.log('[Transfer] Pause requested');
        return true;
    }
    return false;
}

function cancelTransfer() {
    if (currentSessionId) {
        isCancelling = true; // Mark as cancel, not pause - DON'T reset this synchronously!
        if (currentAbortController) {
            currentAbortController.abort();
        }
        cancelSession(currentSessionId);
        currentSessionId = null;
        currentAbortController = null;
        isPaused = false;
        // Note: isCancelling is reset in the async catch blocks after they check it
        console.log('[Transfer] Cancelled and cleaned up');
        return true;
    }
    return false;
}

/**
 * Resume a paused session
 */
async function resumeSession(sessionId, onProgress) {
    const session = loadSessionState(sessionId);
    if (!session) {
        return { success: false, error: 'Session not found' };
    }

    if (session.type === 'backup') {
        return createBackup(session.backupName, session.backupDescription, onProgress, session);
    } else {
        return restoreBackup(session.driveFileId, onProgress, session);
    }
}

/**
 * Get pending (paused) session if any
 */
function getPendingSession() {
    const session = getActiveSession();
    if (session && session.status === 'paused') {
        return session;
    }
    return null;
}

/**
 * Force cancel a specific session (for pending sessions)
 */
function forceCancelSession(sessionId) {
    cancelSession(sessionId);
    return true;
}

// ============================================
// DELETE BACKUP
// ============================================

async function deleteBackup(fileId) {
    try {
        await deleteFromDrive(fileId);

        const manifest = await getManifest();
        const updatedBackups = (manifest.backups || []).filter(b => b.id !== fileId);
        await saveManifest({ ...manifest, backups: updatedBackups });

        return { success: true };
    } catch (error) {
        console.error("Delete backup failed:", error);
        return { success: false, error: error.message };
    }
}

// ============================================
// UTILITY FUNCTIONS
// ============================================

function getDataSize() {
    try {
        if (!fs.existsSync(DATA_DIR)) return "0 B";

        let totalSize = 0;

        const calculateSize = (dirPath) => {
            const files = fs.readdirSync(dirPath);
            for (const file of files) {
                // exclusions
                if (file === 'node_modules' || file === '.git' || file.startsWith('.')) continue;

                const filePath = path.join(dirPath, file);
                try {
                    const stats = fs.statSync(filePath);
                    if (stats.isDirectory()) {
                        calculateSize(filePath);
                    } else {
                        totalSize += stats.size;
                    }
                } catch (e) {
                    // Ignore permission errors or locks
                }
            }
        };

        calculateSize(DATA_DIR);

        const units = ['B', 'KB', 'MB', 'GB', 'TB'];
        let size = totalSize;
        let unitIndex = 0;

        while (size >= 1024 && unitIndex < units.length - 1) {
            size /= 1024;
            unitIndex++;
        }

        return `${size.toFixed(1)} ${units[unitIndex]}`;

    } catch (error) {
        console.error("Failed to calculate data size:", error);
        return "Unknown";
    }
}

// Cleanup orphaned sessions on module load
cleanupOrphanedSessions();

module.exports = {
    createBackup,
    restoreBackup,
    deleteBackup,
    pauseTransfer,
    cancelTransfer,
    resumeSession,
    getPendingSession,
    forceCancelSession,
    getDataSize,
    listOrbitBackups
};
