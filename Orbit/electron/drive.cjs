const { google } = require('googleapis');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { getOAuthClient } = require('./googleAuth.cjs');
const Store = require('electron-store');

const store = new Store({ name: 'google-auth' });
const MANIFEST_FILENAME = 'Backup_Details.json';
const FOLDER_NAME = 'Orbit Backup';

// Chunk size for resumable upload (5MB - Google's minimum for resumable)
const CHUNK_SIZE = 5 * 1024 * 1024;

async function getDriveClient() {
    const auth = getOAuthClient();
    return google.drive({ version: 'v3', auth });
}

let folderCreationPromise = null;
let cachedFolderId = null;

// Helper: Find or Create 'Orbit Backup' Folder (Persistent & Robust)
// Uses a mutex-like pattern to prevent duplicate folder creation
async function getOrbitFolderId(drive) {
    // Fast path: return cached ID immediately
    if (cachedFolderId) {
        return cachedFolderId;
    }

    // If another call is already in progress, wait for it
    if (folderCreationPromise) {
        return folderCreationPromise;
    }

    // Create a new promise that will be shared by all concurrent callers
    folderCreationPromise = (async () => {
        try {
            // Double-check cache after acquiring lock (another call might have finished)
            if (cachedFolderId) {
                return cachedFolderId;
            }

            const storedId = store.get('orbitFolderId');

            if (storedId) {
                try {
                    console.log(`Verifying persistent Orbit Folder ID: ${storedId}`);
                    const res = await drive.files.get({
                        fileId: storedId,
                        fields: 'id, name, trashed, webViewLink'
                    });

                    if (!res.data.trashed) {
                        console.log(`Persistent Orbit Backup Folder is valid: ${res.data.webViewLink}`);
                        cachedFolderId = storedId;
                        return storedId;
                    } else {
                        console.log("Persistent Orbit Folder is trashed. Removing from store.");
                        store.delete('orbitFolderId');
                    }
                } catch (e) {
                    console.log("Persistent Orbit Folder is invalid/inaccessible (404). Removing from store.");
                    store.delete('orbitFolderId');
                }
            }

            console.log("Searching for existing Orbit Backup folder...");
            const res = await drive.files.list({
                q: `mimeType='application/vnd.google-apps.folder' and name='${FOLDER_NAME}' and trashed=false`,
                fields: 'files(id, name, webViewLink, modifiedTime)',
                orderBy: 'modifiedTime desc',
            });

            if (res.data.files.length > 0) {
                const folder = res.data.files[0];
                console.log(`Found existing Orbit Backup Folder (Newest): ${folder.webViewLink}`);
                cachedFolderId = folder.id;
                store.set('orbitFolderId', folder.id);
                return folder.id;
            }

            console.log("Creating new Orbit Backup folder...");
            const fileMetadata = {
                name: FOLDER_NAME,
                mimeType: 'application/vnd.google-apps.folder',
            };
            const folder = await drive.files.create({
                resource: fileMetadata,
                fields: 'id, webViewLink',
            });

            console.log(`Created Orbit Backup Folder: ${folder.data.webViewLink}`);
            cachedFolderId = folder.data.id;
            store.set('orbitFolderId', folder.data.id);
            return folder.data.id;

        } catch (error) {
            console.error('Error getting/creating Orbit Backup folder:', error);
            // Clear the promise on error so next call can retry
            folderCreationPromise = null;
            throw error;
        }
    })();

    // Wait for result, then clear the promise lock (success case)
    try {
        const result = await folderCreationPromise;
        // Only clear after success - cachedFolderId is now set, so fast path will be used
        folderCreationPromise = null;
        return result;
    } catch (e) {
        // Promise already cleared in catch block above
        throw e;
    }
}

// ============================================
// TRUE RESUMABLE UPLOAD (Google Drive Protocol)
// ============================================

/**
 * Initiate a resumable upload session
 * @returns {Promise<{sessionUri: string, folderId: string}>}
 */
async function initiateResumableUpload(fileName, fileSize) {
    const auth = getOAuthClient();
    const accessToken = (await auth.getAccessToken()).token;
    const drive = await getDriveClient();
    const folderId = await getOrbitFolderId(drive);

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
                'X-Upload-Content-Type': 'application/zip',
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
    const endByte = Math.min(startByte + CHUNK_SIZE - 1, totalSize - 1);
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
    const fileName = path.basename(filePath);

    // Bug fix: Use async stat instead of blocking statSync
    const fileStat = await fs.promises.stat(filePath);
    const totalSize = fileStat.size;

    let sessionUri = session.sessionUri;
    let bytesUploaded = session.bytesTransferred || 0;

    // Initialize session if needed
    if (!sessionUri) {
        const initResult = await initiateResumableUpload(fileName, totalSize);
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

    // Append to existing file with MAXIMUM buffer size (4MB for fastest disk writes)
    const dest = fs.createWriteStream(destPath, {
        flags: 'a',
        highWaterMark: 4 * 1024 * 1024 // 4MB buffer - optimal for large file streaming
    });

    // Minimal progress updates (2x/second) to reduce IPC overhead
    let lastProgressTime = 0;
    const PROGRESS_THROTTLE_MS = 500;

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
    const folderId = await getOrbitFolderId(drive);

    const res = await drive.files.list({
        q: `name='${MANIFEST_FILENAME}' and '${folderId}' in parents and trashed=false`,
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
    const folderId = await getOrbitFolderId(drive);

    const res = await drive.files.list({
        q: `name='${MANIFEST_FILENAME}' and '${folderId}' in parents and trashed=false`,
        fields: 'files(id, name)',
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
                parents: [folderId]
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
        const folderId = await getOrbitFolderId(drive);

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
    deleteFromDrive,
    getOrbitFolderId,
    getDriveClient
};
