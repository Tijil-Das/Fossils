const { google } = require('googleapis');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { getOAuthClient } = require('./googleAuth.cjs');
const Store = require('electron-store');

const store = new Store({ name: 'google-auth' });
const MANIFEST_FILENAME = 'Backup_Details.json';
const {
    DRIVE_UPLOAD_CHUNK_SIZE,
    DRIVE_DOWNLOAD_WRITE_BUFFER_SIZE,
    DRIVE_PROGRESS_THROTTLE_MS
} = require('./values.cjs');
const FOLDER_NAMES = {
    ROOT:      'Orbit',
    BACKUP:    'Backup',
    PUBLISHED: 'Published Resources',
    SHARED:    'Shared'
};

const folderCache = new Map();
const folderLocks = new Map();

async function getOrCreateFolder(drive, name, parentId = 'root') {
    const cacheKey = `${parentId}_${name}`;

    // Helper to perform the actual resolution
    const resolve = async (useCache = true) => {
        if (useCache && folderCache.has(cacheKey)) {
            return folderCache.get(cacheKey);
        }

        try {
            console.log(`Searching for existing folder: ${name} in ${parentId}`);
            const query = `mimeType='application/vnd.google-apps.folder' and name='${name}' and '${parentId}' in parents and trashed=false`;
            
            const targetColor = name === 'Orbit' ? '#ff7537' : 
                                name === 'Published Resources' ? '#7bd148' : 
                                name === 'Backup' ? '#ffad46' : 
                                name === 'Shared' ? '#4986e7' : null;

            const res = await drive.files.list({
                q: query,
                fields: 'files(id, name, webViewLink, modifiedTime, folderColorRgb)',
                orderBy: 'modifiedTime desc',
            });

            if (res.data.files.length > 0) {
                const folder = res.data.files[0];
                console.log(`Found existing folder ${name}: ${folder.webViewLink}`);
                
                // Colorize the existing folder if it isn't already the correct color
                if (targetColor && (!folder.folderColorRgb || folder.folderColorRgb.toLowerCase() !== targetColor.toLowerCase())) {
                    try {
                        await drive.files.update({
                            fileId: folder.id,
                            requestBody: { folderColorRgb: targetColor },
                            fields: 'id'
                        });
                        console.log(`[Drive] Updated color for existing folder '${name}' to ${targetColor}`);
                    } catch (e) {
                        console.error(`[Drive] Failed to update folder color for '${name}':`, e.message);
                        // If the folder was JUST deleted, the update might fail with 404
                        if (e.message.includes('File not found')) {
                            throw e; // Re-throw to trigger the retry/re-creation logic below
                        }
                    }
                }

                folderCache.set(cacheKey, folder.id);
                return folder.id;
            }

            console.log(`Creating new folder: ${name} in ${parentId}`);
            const fileMetadata = {
                name: name,
                mimeType: 'application/vnd.google-apps.folder',
                parents: [parentId]
            };

            if (targetColor) {
                fileMetadata.folderColorRgb = targetColor;
            }

            const folder = await drive.files.create({
                requestBody: fileMetadata,
                fields: 'id, webViewLink, folderColorRgb',
            });

            console.log(`Created new folder ${name}: ${folder.data.webViewLink}`);
            folderCache.set(cacheKey, folder.data.id);
            return folder.data.id;
        } catch (err) {
            // If we get a "File not found" error, it usually means:
            // 1. The cached folder ID is gone.
            // 2. The parentId we were given is gone.
            if (err.message.includes('File not found')) {
                console.warn(`[Drive] File not found error during resolution of '${name}'. Clearing cache.`);
                folderCache.delete(cacheKey);
                // We don't automatically retry here to avoid infinite loops, 
                // but clearing the cache allows the next attempt to start fresh.
            }
            throw err;
        }
    };

    if (folderLocks.has(cacheKey)) {
        return folderLocks.get(cacheKey);
    }

    const creationPromise = resolve().finally(() => {
        folderLocks.delete(cacheKey);
    });

    folderLocks.set(cacheKey, creationPromise);
    return creationPromise;
}

// Helpers for specific folders
async function getOrbitFolderId(drive) {
    // Retained for backward compat in legacy functions or rename
    return getOrCreateFolder(drive, FOLDER_NAMES.ROOT, 'root');
}

async function getBackupFolderId(drive) {
    const orbitId = await getOrCreateFolder(drive, FOLDER_NAMES.ROOT, 'root');
    return getOrCreateFolder(drive, FOLDER_NAMES.BACKUP, orbitId);
}

async function getPublishFolderId(drive) {
    const orbitId = await getOrCreateFolder(drive, FOLDER_NAMES.ROOT, 'root');
    return getOrCreateFolder(drive, FOLDER_NAMES.PUBLISHED, orbitId);
}

async function getSharedFolderId(drive) {
    const orbitId = await getOrCreateFolder(drive, FOLDER_NAMES.ROOT, 'root');
    return getOrCreateFolder(drive, FOLDER_NAMES.SHARED, orbitId);
}

// ============================================
// TRUE RESUMABLE UPLOAD (Google Drive Protocol)
// ============================================

async function getDriveClient() {
    const auth = getOAuthClient();
    return google.drive({ version: 'v3', auth });
}

/**
 * Initiate a resumable upload session
 * @returns {Promise<{sessionUri: string, folderId: string}>}
 */
async function initiateResumableUpload(fileName, fileSize, targetFolderId = null) {
    const auth = getOAuthClient();
    const accessToken = (await auth.getAccessToken()).token;
    const drive = await getDriveClient();
    const folderId = targetFolderId || await getBackupFolderId(drive);

    const response = await axios.post(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable',
        {
            name: fileName,
            parents: [folderId]
        },
        {
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json; charset=UTF-8',
                'X-Upload-Content-Length': fileSize.toString()
            }
        }
    );

    const sessionUri = response.headers['location'];
    console.log(`[ResumableUpload] Session initiated: ${sessionUri.substring(0, 80)}...`);

    return { sessionUri, folderId };
}

/**
 * Query current upload status (how many bytes have been received)
 * @returns {Promise<{bytesReceived: number, completed: boolean, fileId?: string}>}
 */
async function queryUploadStatus(sessionUri, fileSize) {
    try {
        const response = await axios.put(sessionUri, null, {
            headers: {
                'Content-Range': `bytes */${fileSize}`
            },
            // Bug fix: 201 is also a valid 'completed' status from Drive
            validateStatus: (status) => status === 200 || status === 201 || status === 308
        });

        if (response.status === 200 || response.status === 201) {
            // Upload is complete
            return { bytesReceived: fileSize, completed: true, fileId: response.data.id };
        }

        // 308 Resume Incomplete
        const range = response.headers['range'];
        if (range) {
            const bytesReceived = parseInt(range.split('-')[1], 10) + 1;
            return { bytesReceived, completed: false };
        }

        return { bytesReceived: 0, completed: false };
    } catch (error) {
        if (error.response && (error.response.status === 404 || error.response.status === 410)) {
            // 404 or 410 = Session expired or gone
            throw new Error('UPLOAD_SESSION_EXPIRED');
        }
        throw error;
    }
}

/**
 * Upload a chunk of data
 * @returns {Promise<{completed: boolean, fileId?: string}>}
 */
async function uploadChunk(sessionUri, filePath, startByte, totalSize, abortSignal) {
    const endByte = Math.min(startByte + DRIVE_UPLOAD_CHUNK_SIZE - 1, totalSize - 1);
    const chunkSize = endByte - startByte + 1;

    // Bug fix: Check abort BEFORE opening file to avoid leaking a file handle
    if (abortSignal && abortSignal.aborted) {
        throw new Error('PAUSED');
    }

    // Bug fix: Use finally to guarantee file handle is always closed
    let fileHandle;
    let buffer;
    try {
        fileHandle = await fs.promises.open(filePath, 'r');
        buffer = Buffer.alloc(chunkSize);
        await fileHandle.read(buffer, 0, chunkSize, startByte);
    } finally {
        if (fileHandle) await fileHandle.close().catch(() => { });
    }

    const response = await axios.put(sessionUri, buffer, {
        headers: {
            'Content-Range': `bytes ${startByte}-${endByte}/${totalSize}`,
            'Content-Length': chunkSize.toString()
        },
        signal: abortSignal,
        validateStatus: (status) => status === 200 || status === 201 || status === 308
    });

    if (response.status === 200 || response.status === 201) {
        // Return actual end byte so caller tracks real progress
        return { completed: true, fileId: response.data.id, bytesUploaded: endByte + 1 };
    }

    return { completed: false, bytesUploaded: endByte + 1 };
}

/**
 * True Resumable Upload with session persistence
 * @param {Object} session - Session object from transferSession
 * @param {Function} onProgress - Progress callback (bytesUploaded, totalBytes)
 * @param {AbortSignal} abortSignal - Abort signal for cancellation
 * @returns {Promise<string>} - Google Drive file ID
 */
async function resumableUploadToDrive(session, onProgress, abortSignal) {
    const filePath = session.zipPath;
    const fileName = session.customFileName || path.basename(filePath);

    // Bug fix: Use async stat instead of blocking statSync
    const fileStat = await fs.promises.stat(filePath);
    const totalSize = fileStat.size;

    let sessionUri = session.sessionUri;
    let bytesUploaded = session.bytesTransferred || 0;

    // Initialize session if needed
    if (!sessionUri) {
        const initResult = await initiateResumableUpload(fileName, totalSize, session.targetFolderId);
        sessionUri = initResult.sessionUri;
        // Immediately report to persist the new sessionUri
        if (onProgress) onProgress(0, totalSize, sessionUri);
    } else {
        // Query existing session status to sync with Drive's view
        try {
            const status = await queryUploadStatus(sessionUri, totalSize);
            if (status.completed) {
                console.log('[ResumableUpload] Already completed!');
                return status.fileId;
            }
            bytesUploaded = status.bytesReceived;
            console.log(`[ResumableUpload] Resuming from byte ${bytesUploaded}`);
        } catch (e) {
            if (e.message === 'UPLOAD_SESSION_EXPIRED') {
                console.log('[ResumableUpload] Session expired, re-initiating...');
                const initResult = await initiateResumableUpload(fileName, totalSize);
                sessionUri = initResult.sessionUri;
                bytesUploaded = 0;
                // Bug fix: Persist the new sessionUri immediately so a crash here doesn't lose it
                if (onProgress) onProgress(0, totalSize, sessionUri);
            } else {
                throw e;
            }
        }
    }

    // Upload in chunks
    while (bytesUploaded < totalSize) {
        if (abortSignal && abortSignal.aborted) {
            throw new Error('PAUSED');
        }

        const result = await uploadChunk(sessionUri, filePath, bytesUploaded, totalSize, abortSignal);

        // Bug fix: Use actual bytes from chunk result instead of estimating with CHUNK_SIZE
        // The last chunk is smaller than CHUNK_SIZE, so +CHUNK_SIZE would overshoot
        bytesUploaded = result.bytesUploaded;

        if (onProgress) {
            onProgress(bytesUploaded, totalSize, sessionUri);
        }

        if (result.completed) {
            console.log(`[ResumableUpload] Complete! FileId: ${result.fileId}`);
            return result.fileId;
        }
    }

    throw new Error('Upload loop exited without completion — this is a bug');
}

// ============================================
// TRUE RESUMABLE DOWNLOAD (Range Headers)
// ============================================

/**
 * Get file size from Drive
 */
async function getFileSize(fileId) {
    const drive = await getDriveClient();
    const res = await drive.files.get({
        fileId,
        fields: 'size'
    });
    return parseInt(res.data.size, 10);
}

/**
 * True Resumable Download with Range headers - MAXIMUM SPEED OPTIMIZATION
 * @param {Object} session - Session object from transferSession
 * @param {Function} onProgress - Progress callback (bytesDownloaded, totalBytes)
 * @param {AbortSignal} abortSignal - Abort signal for pause/cancel
 * @returns {Promise<void>}
 */
async function resumableDownloadFromDrive(session, onProgress, abortSignal) {
    const fileId = session.driveFileId;
    const destPath = session.zipPath;

    // Get total file size
    let totalSize = session.totalBytes;
    if (!totalSize) {
        totalSize = await getFileSize(fileId);
    }

    // Check existing partial download (async, no blocking statSync)
    let bytesDownloaded = 0;
    const partialExists = await fs.promises.access(destPath).then(() => true).catch(() => false);
    if (partialExists) {
        const stat = await fs.promises.stat(destPath);
        bytesDownloaded = stat.size;
        console.log(`[ResumableDownload] Resuming from byte ${bytesDownloaded}`);
    }

    if (bytesDownloaded >= totalSize) {
        console.log('[ResumableDownload] Already complete!');
        if (onProgress) onProgress(totalSize, totalSize);
        return;
    }

    // Get access token
    const auth = getOAuthClient();
    const accessToken = (await auth.getAccessToken()).token;

    // Download with Range header - MAXIMUM SPEED CONFIGURATION
    const response = await axios.get(
        `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
        {
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Range': `bytes=${bytesDownloaded}-`,
                // Disable compression to reduce CPU overhead (file is already compressed .zip)
                'Accept-Encoding': 'identity'
            },
            responseType: 'stream',
            signal: abortSignal,
            // Remove any content length limits
            maxContentLength: Infinity,
            maxBodyLength: Infinity,
            // No timeout - let the download run as long as needed
            timeout: 0,
            // Disable response decompression (saves CPU)
            decompress: false
        }
    );

    // Append to existing file with buffer size
    const dest = fs.createWriteStream(destPath, {
        flags: 'a',
        highWaterMark: DRIVE_DOWNLOAD_WRITE_BUFFER_SIZE
    });

    // Minimal progress updates to reduce IPC overhead
    let lastProgressTime = 0;
    const PROGRESS_THROTTLE_MS = DRIVE_PROGRESS_THROTTLE_MS;

    return new Promise((resolve, reject) => {
        let settled = false;
        const settle = (fn, val) => {
            if (settled) return;
            settled = true;
            fn(val);
        };

        // Track bytes efficiently without per-chunk overhead
        response.data.on('data', (chunk) => {
            bytesDownloaded += chunk.length;

            // Throttle progress updates - less CPU overhead
            const now = Date.now();
            if (now - lastProgressTime > PROGRESS_THROTTLE_MS || bytesDownloaded >= totalSize) {
                lastProgressTime = now;
                if (onProgress) {
                    onProgress(bytesDownloaded, totalSize);
                }
            }
        });

        response.data.on('end', () => {
            dest.end(() => settle(resolve, undefined));
        });

        response.data.on('error', (err) => {
            dest.destroy();
            if (err.message === 'canceled' || err.code === 'ERR_CANCELED') {
                settle(reject, new Error('PAUSED'));
            } else {
                settle(reject, err);
            }
        });

        // Handle dest stream errors (e.g., disk full, permissions)
        dest.on('error', (err) => {
            response.data.destroy();
            settle(reject, err);
        });

        // Pipe directly - Node.js handles buffering efficiently
        response.data.pipe(dest);

        if (abortSignal) {
            abortSignal.addEventListener('abort', () => {
                response.data.destroy();
                dest.destroy();
                settle(reject, new Error('PAUSED'));
            });
        }
    });
}

// ============================================
// LEGACY FUNCTIONS (Kept for compatibility)
// ============================================


async function getManifest() {
    const auth = getOAuthClient();
    if (!auth.credentials || (!auth.credentials.access_token && !auth.credentials.refresh_token)) {
        return { backups: [] };
    }

    const drive = await getDriveClient();

    const res = await drive.files.list({
        q: `name='${MANIFEST_FILENAME}' and trashed=false`,
        spaces: 'appDataFolder',
        fields: 'files(id, name)',
    });

    if (res.data.files.length > 0) {
        const fileId = res.data.files[0].id;
        try {
            const file = await drive.files.get({
                fileId: fileId,
                alt: 'media',
            });
            return typeof file.data === 'string' ? JSON.parse(file.data) : file.data;
        } catch (e) {
            console.error("Error reading manifest, returning empty:", e);
            return { backups: [] };
        }
    } else {
        return { backups: [] };
    }
}

async function saveManifest(manifestData) {
    const drive = await getDriveClient();

    const res = await drive.files.list({
        q: `name='${MANIFEST_FILENAME}' and trashed=false`,
        spaces: 'appDataFolder',
        fields: 'files(id)',
    });

    const media = {
        mimeType: 'application/json',
        body: JSON.stringify(manifestData, null, 2)
    };

    if (res.data.files.length > 0) {
        await drive.files.update({
            fileId: res.data.files[0].id,
            media: media,
        });
    } else {
        await drive.files.create({
            resource: {
                name: MANIFEST_FILENAME,
                parents: ['appDataFolder']
            },
            media: media,
            fields: 'id',
        });
    }
}

async function deleteFromDrive(fileId) {
    const drive = await getDriveClient();
    try {
        await drive.files.delete({
            fileId: fileId,
        });
        return true;
    } catch (e) {
        throw new Error("Failed to delete file from Drive: " + e.message);
    }
}

async function listOrbitBackups(accountId = null) {
    const manifest = await getManifest();
    let backups = manifest.backups || [];

    if (backups.length === 0) return [];

    try {
        const drive = await getDriveClient();
        const folderId = await getBackupFolderId(drive);

        const res = await drive.files.list({
            q: `'${folderId}' in parents and trashed=false and name != '${MANIFEST_FILENAME}'`,
            fields: 'files(id)',
        });

        const actualFiles = res.data.files || [];
        const actualFileIds = new Set(actualFiles.map(f => f.id));

        // Prune entries whose Drive file no longer exists
        let validBackups = backups.filter(b => actualFileIds.has(b.id));

        if (validBackups.length < backups.length) {
            console.log(`Syncing manifest: Pruning ${backups.length - validBackups.length} missing backups.`);
            manifest.backups = validBackups;
            await saveManifest(manifest);
        }

        // Filter to only this account's backups
        if (accountId) {
            validBackups = validBackups.filter(b => b.accountId === accountId);
        }

        return validBackups;

    } catch (error) {
        console.error("Failed to sync manifest with Drive files:", error);
        // Still filter even in the fallback path
        if (accountId) {
            return backups.filter(b => b.accountId === accountId);
        }
        return backups;
    }
}

// ============================================
// SHARED FILES MANIFEST (appDataFolder)
// ============================================

const SHARED_MANIFEST_FILENAME = 'Shared_Files.json';

async function getSharedManifest() {
    const auth = getOAuthClient();
    if (!auth.credentials || (!auth.credentials.access_token && !auth.credentials.refresh_token)) {
        return { shares: [] };
    }
    const drive = await getDriveClient();
    const res = await drive.files.list({
        q: `name='${SHARED_MANIFEST_FILENAME}' and trashed=false`,
        spaces: 'appDataFolder',
        fields: 'files(id)',
    });
    if (res.data.files.length > 0) {
        try {
            const file = await drive.files.get({ fileId: res.data.files[0].id, alt: 'media' });
            return typeof file.data === 'string' ? JSON.parse(file.data) : file.data;
        } catch (e) {
            console.error('[Drive] Error reading Shared_Files.json:', e.message);
            return { shares: [] };
        }
    }
    return { shares: [] };
}

async function saveSharedManifest(data) {
    const drive = await getDriveClient();
    const res = await drive.files.list({
        q: `name='${SHARED_MANIFEST_FILENAME}' and trashed=false`,
        spaces: 'appDataFolder',
        fields: 'files(id)',
    });
    const media = { mimeType: 'application/json', body: JSON.stringify(data, null, 2) };
    if (res.data.files.length > 0) {
        await drive.files.update({ fileId: res.data.files[0].id, media });
    } else {
        await drive.files.create({
            resource: { name: SHARED_MANIFEST_FILENAME, parents: ['appDataFolder'] },
            media,
            fields: 'id',
        });
    }
}

module.exports = {
    // New Resumable Functions
    resumableUploadToDrive,
    resumableDownloadFromDrive,
    initiateResumableUpload,
    queryUploadStatus,
    getFileSize,

    // Legacy/Utility Functions
    listOrbitBackups,
    getManifest,
    saveManifest,
    getSharedManifest,
    saveSharedManifest,
    deleteFromDrive,
    getOrbitFolderId, // Retained for backwards compatibility if any
    getBackupFolderId,
    getPublishFolderId,
    getSharedFolderId,
    getDriveClient,
    getOrCreateFolder
};
