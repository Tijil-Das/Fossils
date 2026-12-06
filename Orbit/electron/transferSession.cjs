/**
 * Transfer Session Manager
 * Handles persistent session state for resumable backup/restore operations.
 */

const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { TRANSFER_MAX_RETRIES } = require('./values.cjs');

// Base temp directory for all backup operations
const BACKUP_TEMP_DIR = path.join(app.getPath('userData'), 'Backup Temp');

// Ensure base directory exists
if (!fs.existsSync(BACKUP_TEMP_DIR)) {
    fs.mkdirSync(BACKUP_TEMP_DIR, { recursive: true });
}

/**
 * Generate a unique session ID
 */
function generateSessionId() {
    return crypto.randomBytes(8).toString('hex');
}

/**
 * Get session directory path
 */
function getSessionPath(sessionId) {
    return path.join(BACKUP_TEMP_DIR, `session_${sessionId}`);
}

/**
 * Get session state file path
 */
function getSessionStatePath(sessionId) {
    return path.join(getSessionPath(sessionId), 'session.json');
}

/**
 * Create a new transfer session
 * @param {'backup' | 'restore'} type - Type of transfer
 * @param {Object} metadata - Session metadata (name, description, driveFileId, etc.)
 * @returns {Object} Session object with paths and initial state
 */
function createSession(type, metadata = {}) {
    const sessionId = generateSessionId();
    const sessionPath = getSessionPath(sessionId);
    const snapshotPath = path.join(sessionPath, 'snapshot');
    const zipPath = path.join(sessionPath, type === 'backup' ? 'backup.zip' : 'restore.zip');

    // Create session directory structure
    fs.mkdirSync(sessionPath, { recursive: true });
    if (type === 'backup') {
        fs.mkdirSync(snapshotPath, { recursive: true });
    }

    const session = {
        sessionId,
        type,
        status: 'active',
        phase: type === 'backup' ? 'compressing' : 'downloading',

        // Progress
        bytesTransferred: 0,
        totalBytes: 0,
        progressPercent: 0,

        // Google Drive Resumable Session
        sessionUri: null,

        // File Paths
        sessionPath,
        snapshotPath,
        zipPath,

        // Metadata
        backupName: metadata.name || '',
        backupDescription: metadata.description || '',
        driveFileId: metadata.driveFileId || null,

        // Timestamps
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };

    // Save initial state
    saveSessionState(session);

    console.log(`[TransferSession] Created session: ${sessionId} (${type})`);
    return session;
}

/**
 * Save session state to disk
 */
function saveSessionState(session) {
    const statePath = getSessionStatePath(session.sessionId);
    session.updatedAt = new Date().toISOString();
    fs.writeFileSync(statePath, JSON.stringify(session, null, 2));
}

/**
 * Load session state from disk
 */
function loadSessionState(sessionId) {
    const statePath = getSessionStatePath(sessionId);
    if (!fs.existsSync(statePath)) {
        return null;
    }
    try {
        return JSON.parse(fs.readFileSync(statePath, 'utf8'));
    } catch (e) {
        console.error(`[TransferSession] Failed to load session ${sessionId}:`, e);
        return null;
    }
}

/**
 * Get any active or paused session
 * @returns {Object|null} Active/paused session or null
 */
function getActiveSession() {
    if (!fs.existsSync(BACKUP_TEMP_DIR)) return null;

    const entries = fs.readdirSync(BACKUP_TEMP_DIR);

    for (const entry of entries) {
        if (entry.startsWith('session_')) {
            const sessionId = entry.replace('session_', '');
            const session = loadSessionState(sessionId);

            if (session && (session.status === 'active' || session.status === 'paused')) {
                return session;
            }
        }
    }

    return null;
}

/**
 * Update session state
 */
function updateSession(sessionId, updates) {
    const session = loadSessionState(sessionId);
    if (!session) {
        console.error(`[TransferSession] Session not found: ${sessionId}`);
        return null;
    }

    Object.assign(session, updates);
    saveSessionState(session);
    return session;
}

/**
 * Pause a session (mark as paused, preserve state for resume)
 */
function pauseSession(sessionId) {
    console.log(`[TransferSession] Pausing session: ${sessionId}`);
    return updateSession(sessionId, { status: 'paused' });
}

/**
 * Mark session as completed (will be cleaned up)
 */
function completeSession(sessionId) {
    console.log(`[TransferSession] Completing session: ${sessionId}`);
    const session = updateSession(sessionId, { status: 'completed' });

    // Cleanup after completion
    if (session) {
        cleanupSession(sessionId);
    }

    return session;
}

/**
 * Cancel session and force cleanup
 */
async function cancelSession(sessionId) {
    console.log(`[TransferSession] Cancelling session: ${sessionId}`);
    updateSession(sessionId, { status: 'cancelled' });
    await cleanupSession(sessionId);
}

/**
 * Force delete session directory with async retry logic
 */
async function cleanupSession(sessionId) {
    const sessionPath = getSessionPath(sessionId);

    if (!fs.existsSync(sessionPath)) {
        console.log(`[TransferSession] Session path already cleaned: ${sessionId}`);
        return true;
    }

    console.log(`[TransferSession] Cleaning up session: ${sessionId}`);

    const sleep = (ms) => new Promise(res => setTimeout(res, ms));

    // Retry logic with increasing async delays (no busy-wait!)
    const maxRetries = TRANSFER_MAX_RETRIES;
    const retryDelays = [100, 500, 1000, 2000, 5000];

    for (let i = 0; i < maxRetries; i++) {
        try {
            fs.rmSync(sessionPath, { recursive: true, force: true, maxRetries: 3 });
            console.log(`[TransferSession] Successfully cleaned session: ${sessionId}`);
            return true;
        } catch (e) {
            console.error(`[TransferSession] Cleanup attempt ${i + 1} failed:`, e.message);

            if (i < maxRetries - 1) {
                // Async sleep — does NOT block the event loop
                await sleep(retryDelays[i]);
            }
        }
    }

    console.error(`[TransferSession] Failed to cleanup session after ${maxRetries} attempts: ${sessionId}`);
    return false;
}

/**
 * Mark session as completed (will be cleaned up)
 */
async function completeSession(sessionId) {
    console.log(`[TransferSession] Completing session: ${sessionId}`);
    const session = updateSession(sessionId, { status: 'completed' });

    // Cleanup after completion
    if (session) {
        await cleanupSession(sessionId);
    }

    return session;
}

/**
 * Cleanup any orphaned sessions (completed or cancelled but not deleted)
 */
async function cleanupOrphanedSessions() {
    if (!fs.existsSync(BACKUP_TEMP_DIR)) return;

    const entries = fs.readdirSync(BACKUP_TEMP_DIR);

    for (const entry of entries) {
        if (entry.startsWith('session_')) {
            const sessionId = entry.replace('session_', '');
            const session = loadSessionState(sessionId);

            // If session file is missing or status is completed/cancelled, clean up
            if (!session || session.status === 'completed' || session.status === 'cancelled') {
                console.log(`[TransferSession] Cleaning orphaned session: ${sessionId}`);
                await cleanupSession(sessionId);
            }
        }
    }
}

/**
 * Get the backup temp directory path
 */
function getBackupTempDir() {
    return BACKUP_TEMP_DIR;
}

module.exports = {
    createSession,
    loadSessionState,
    getActiveSession,
    updateSession,
    pauseSession,
    completeSession,
    cancelSession,
    cleanupSession,
    cleanupOrphanedSessions,
    getSessionPath,
    getBackupTempDir,
    saveSessionState
};

