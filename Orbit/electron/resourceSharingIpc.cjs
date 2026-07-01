'use strict';

/**
 * resourceSharingIpc.cjs
 *
 * IPC handlers for group resource sharing.
 *
 * Supports: Google Drive mode (partial_r2 and r2 modes to be added later).
 *
 * Flow (Google Drive mode):
 *  1. Validate file + metadata
 *  2. Compress file using two-stage pipeline (text-embedded files only)
 *  3. Pick random drive account `a` (1–5) and storage shard `b` (1–3)
 *  4. Fetch Drive credentials from D1
 *  5. Upload compressed file to Drive with public reader permission
 *  6. Generate 10-char resource ID → insert into Supabase `resources_sh`
 *  7. Build resource payload and save locally
 *  8. Upload JSON payload to `resource-sharing-{b}` Turso DB (max 150 objects)
 *  9. Write lean recent activity (code 50.4, res_id only) locally → grp_data Turso
 */

const { ipcMain, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { createClient: createTursoClient } = require('@libsql/client');
const axios = require('axios');
const { google } = require('googleapis');

const { getEnv } = require('./env.cjs');
const { loadSecret } = require('./secretVault.cjs');
const { generateRandomInt } = require('./random.cjs');
const { twoStageCompress } = require('./compressor.cjs');
const { fetchUserNameBatch } = require('./userNameFetcher.cjs');
const vaultManager = require('./vaultManager.cjs');
const networkingDb = require('./networkingDb.cjs');
const { validateFileType } = require('./file-type-validators/index.js');
const { convertDocxToPdf, convertPptxToPdf } = require('./officeConverter.cjs');
const { silentRefresh } = require('./orbitAuth.cjs');

// Supported file extensions (text-embedded, compresses well)
const ALLOWED_EXTENSIONS = ['.docx', '.pptx', '.html', '.md'];
const MAX_FILE_BYTES = 1 * 1024 * 1024; // 1 MB

// Activity code for resource sharing
const CODE_RESOURCE_SHARED = '50.4';

// Max objects in resource-sharing-{b} Turso column
const MAX_RESOURCE_OBJECTS = 150;

// Max recent activity objects in grp_data
const MAX_RECENT_ACTIVITIES = 70;

/** Generate a random alphanumeric string of given length */
function genId(len) {
    const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    return Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

/**
 * Fetch D1 Google Drive credentials for a given account index.
 */
async function fetchD1DriveCredentials(accountIndex) {
    const cfAccountId = loadSecret('cloudflare_account_id');
    const cfDbId = loadSecret('cloudflare_d1_database_id');
    const cfApiToken = loadSecret('cloudflare_api_token');

    if (!cfAccountId || !cfDbId || !cfApiToken) {
        throw new Error('Missing Cloudflare D1 credentials (cloudflare_account_id / cloudflare_d1_database_id / cloudflare_api_token)');
    }

    const queryRes = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${cfAccountId}/d1/database/${cfDbId}/query`,
        {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${cfApiToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                sql: 'SELECT refresh_token, access_token, folder_id FROM google_credentials WHERE account_id = ?;',
                params: [String(accountIndex)]
            })
        }
    );

    const d1Response = await queryRes.json();
    if (!d1Response.success || !d1Response.result?.[0]?.results?.length) {
        throw new Error(`D1: No credentials found for Drive account ${accountIndex}`);
    }

    const row = d1Response.result[0].results[0];
    return {
        access_token: row.access_token,
        refresh_token: row.refresh_token,
        folder_id: row.folder_id
    };
}

/**
 * Upload a file to Google Drive under the given folder using a pre-built oAuth2 client.
 * Returns { driveFileId, webViewLink }.
 */
async function uploadFileToDrive(oAuth, folderId, filePath, resourceId) {
    const drive = google.drive({ version: 'v3', auth: oAuth });
    const ext = path.extname(filePath);
    const driveFileName = `${resourceId}${ext}`;

    const uploadResponse = await drive.files.create({
        requestBody: {
            name: driveFileName,
            parents: [folderId]
        },
        media: { body: fs.createReadStream(filePath) },
        fields: 'id, webViewLink',
        uploadType: 'multipart'
    });

    const driveFileId = uploadResponse.data.id;

    // Grant public reader permission
    try {
        await drive.permissions.create({
            fileId: driveFileId,
            requestBody: { role: 'reader', type: 'anyone' },
            fields: 'id'
        });
    } catch (permErr) {
        console.warn('[ResourceSharing] Failed to set public reader permission:', permErr.message);
    }

    return { driveFileId, webViewLink: uploadResponse.data.webViewLink };
}

/**
 * Insert resource record into Supabase `resources_sh`.
 */
async function insertToSupabaseResourcesSh({ supabaseUrl, supabaseAnonKey, resId, driveId, driveNo }) {
    const cleanUrl = supabaseUrl.replace(/\/$/, '');
    const now = new Date().toISOString();
    const accessToken = vaultManager.getJWT();
    if (!accessToken) throw new Error('No JWT found in vault for Supabase request.');

    try {
        await axios.post(
            `${cleanUrl}/rest/v1/resources_sh`,
            {
                id: resId,
                drive_id: driveId,
                'drive_no.': driveNo,
                'currently_present_in_r2?': false,
                created_at: now
            },
            {
                headers: {
                    'apikey': supabaseAnonKey,
                    'Authorization': `Bearer ${accessToken}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'return=minimal'
                }
            }
        );
    } catch (err) {
        if (err.response && err.response.data) {
            console.error('[Supabase REST Error]:', err.response.data);
            if (err.response.data.code === 'PGRST303') {
                throw { credentialError: true, originalMessage: 'JWT expired' };
            }
            throw new Error(`Supabase Error: ${JSON.stringify(err.response.data)}`);
        }
        throw err;
    }
}

/**
 * Upsert a JSON payload into a resource-sharing-{b} Turso DB (max 150 objects).
 * Uses the `group` table's `resources` column for the given grp_id.
 */
async function upsertResourceToSharingDb(dbUrl, dbToken, groupId, payloadObj) {
    const client = createTursoClient({ url: dbUrl, authToken: dbToken });
    const tx = await client.transaction('write');
    try {
        const result = await tx.execute({
            sql: 'SELECT resources FROM "group" WHERE grp_id = ?',
            args: [groupId]
        });

        let data = [];
        if (result.rows.length > 0 && result.rows[0].resources) {
            data = JSON.parse(result.rows[0].resources);
        }
        if (!Array.isArray(data)) data = [];

        data.push(payloadObj);

        if (data.length > MAX_RESOURCE_OBJECTS) {
            data.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
            data = data.slice(-MAX_RESOURCE_OBJECTS);
        }

        if (result.rows.length > 0) {
            await tx.execute({
                sql: 'UPDATE "group" SET resources = ? WHERE grp_id = ?',
                args: [JSON.stringify(data), groupId]
            });
        } else {
            await tx.execute({
                sql: 'INSERT INTO "group" (grp_id, resources) VALUES (?, ?)',
                args: [groupId, JSON.stringify(data)]
            });
        }

        await tx.commit();
    } catch (e) {
        await tx.rollback();
        throw e;
    }
}

/**
 * Upsert JSON payloads into a resource-sharing-{b} Turso DB for chats (max 230 objects).
 * Uses the `personal` table's `resources` column for the given user_id.
 */
async function upsertChatResourceToSharingDb(dbUrl, dbToken, chatUserId, payloadObjs) {
    const client = createTursoClient({ url: dbUrl, authToken: dbToken });
    const tx = await client.transaction('write');
    try {
        const result = await tx.execute({
            sql: 'SELECT resources FROM personal WHERE user_id = ?',
            args: [chatUserId]
        });

        let data = [];
        if (result.rows.length > 0 && result.rows[0].resources) {
            data = JSON.parse(result.rows[0].resources);
        }
        if (!Array.isArray(data)) data = [];

        // Push all new objects
        for (const obj of payloadObjs) {
            data.push(obj);
        }

        if (data.length > 230) {
            data.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
            data = data.slice(-230);
        }

        if (result.rows.length > 0) {
            await tx.execute({
                sql: 'UPDATE personal SET resources = ? WHERE user_id = ?',
                args: [JSON.stringify(data), chatUserId]
            });
        } else {
            await tx.execute({
                sql: 'INSERT INTO personal (user_id, resources) VALUES (?, ?)',
                args: [chatUserId, JSON.stringify(data)]
            });
        }

        await tx.commit();
    } catch (e) {
        await tx.rollback();
        throw e;
    }
}

/**
 * Append a lean recent activity to grp_data Turso (max 70).
 */
async function appendGrpDataActivity(grpUrl, grpToken, groupId, ts, code, userId, meta) {
    const client = createTursoClient({ url: grpUrl, authToken: grpToken });
    const tx = await client.transaction('write');
    try {
        const result = await tx.execute({
            sql: 'SELECT recent_activities FROM grp_data WHERE grp_id = ?',
            args: [groupId]
        });

        let data = JSON.parse((result.rows[0]?.recent_activities) || '[]');
        if (!Array.isArray(data)) data = [];

        data.push({ [ts]: { code, user_id: userId, meta } });

        if (data.length > MAX_RECENT_ACTIVITIES) {
            data.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
            data = data.slice(-MAX_RECENT_ACTIVITIES);
        }

        await tx.execute({
            sql: 'UPDATE grp_data SET recent_activities = ? WHERE grp_id = ?',
            args: [JSON.stringify(data), groupId]
        });

        await tx.commit();
    } catch (e) {
        await tx.rollback();
        throw e;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// IPC Init
// ─────────────────────────────────────────────────────────────────────────────

function initResourceSharingIpc(getAccountFn) {

    /**
     * 'open-file-picker-for-sharing'
     * Opens a Windows file picker and returns the chosen file path.
     * Returns { cancelled: true } if user dismissed.
     */
    ipcMain.handle('open-file-picker-for-sharing', async (event) => {
        try {
            const result = await dialog.showOpenDialog({
                title: 'Select a Resource File',
                properties: ['openFile'],
                filters: [
                    { name: 'Supported Files', extensions: ['docx', 'pptx', 'html', 'md'] }
                ]
            });

            if (result.canceled || !result.filePaths.length) {
                return { cancelled: true };
            }

            const filePath = result.filePaths[0];
            const ext = path.extname(filePath).toLowerCase();
            if (!ALLOWED_EXTENSIONS.includes(ext)) {
                return { success: false, error: `File type "${ext}" is not supported. Use .docx, .pptx, .html, or .md.` };
            }

            const stat = fs.statSync(filePath);
            if (stat.size > MAX_FILE_BYTES) {
                return { success: false, error: 'File is larger than 1 MB. Please choose a smaller file.' };
            }

            return {
                success: true,
                filePath,
                fileName: path.basename(filePath),
                fileSize: stat.size,
                ext
            };
        } catch (err) {
            console.error('[ResourceSharingIpc] open-file-picker-for-sharing error:', err);
            return { success: false, error: err.message };
        }
    });

    /**
     * 'submit-group-resource'
     * Main handler. Compresses, uploads to Drive, registers everywhere, returns resId.
     *
     * Input: {
     *   groupId,
     *   userId,          — current user's UUID
     *   accessToken,     — Supabase JWT for this session
     *   resourceName,    — max 70 chars
     *   type,            — 'file' | 'link'
     *   filePath,        — (required if type === 'file')
     *   link,            — (required if type === 'link')
     *   chapterId,       — chapter the user selected from syllabus
     *   utcTimestamp,    — UTC epoch ms
     * }
     */
    ipcMain.handle('submit-group-resource', async (event, {
        groupId, userId, accessToken,
        resourceName, type, filePath, link,
        chapterId, utcTimestamp, isClasswork
    }) => {
        let compressedPath = null;

        try {
            // ── Validate ──────────────────────────────────────────────────────
            if (!resourceName || resourceName.length > 70) {
                return { success: false, error: 'Resource name must be 1–70 characters.' };
            }

            if (type === 'file') {
                if (!filePath) return { success: false, error: 'No file path provided.' };
                const ext = path.extname(filePath).toLowerCase();
                if (!ALLOWED_EXTENSIONS.includes(ext)) {
                    return { success: false, error: `Unsupported file type: ${ext}. Allowed: .docx, .pptx, .html, .md` };
                }
                const stat = fs.statSync(filePath);
                if (stat.size > MAX_FILE_BYTES) {
                    return { success: false, error: 'File exceeds 1 MB limit.' };
                }
                // Content-based validation — checks actual bytes, not just extension
                const extKey = ext.replace('.', '');
                const isValidContent = await validateFileType(filePath, extKey);
                if (!isValidContent) {
                    return { success: false, error: `File content does not match a valid ${ext.toUpperCase()} document. The file may be corrupted or mislabeled.` };
                }
            } else if (type === 'link') {
                if (!link) return { success: false, error: 'No link provided.' };
            } else {
                return { success: false, error: 'Invalid resource type. Must be "file" or "link".' };
            }

            // ── Read config ───────────────────────────────────────────────────
            const env = getEnv();
            const tursoGrpUrl = env.turso_grp_config_URL;
            const tursoGrpToken = env.turso_grp_config_TOKEN;
            const supabaseUrl = vaultManager.getSupabaseUrl();
            const supabaseAnonKey = vaultManager.getSupabaseAnonKey();
            const googleClientId = env.PRIMARY_GOOGLE_CLIENT_ID;

            if (!tursoGrpUrl || !tursoGrpToken) throw new Error('Turso group config credentials missing.');
            if (!supabaseUrl || !supabaseAnonKey) throw new Error('Supabase credentials missing.');

            // ── Read storage mode from config ─────────────────────────────────
            // The config file is a frontend module (storage.js). The backend reads
            // a compiled/plain equivalent from env: resource_sharing_mode key.
            // Expected values: 'google_drive' | 'partial_r2' | 'cloudflare_r2'
            const storageMode = env.resource_sharing_mode || 'google_drive';

            if (storageMode !== 'google_drive') {
                return { success: false, error: `Storage mode "${storageMode}" is not yet supported for group resource sharing. Only "google_drive" mode is currently implemented.` };
            }

            if (!googleClientId) throw new Error('Missing PRIMARY_GOOGLE_CLIENT_ID in Credentials.env.');

            // ── Pick random accounts ──────────────────────────────────────────
            const a = generateRandomInt(5); // Drive account (1–5)
            const b = generateRandomInt(3); // Turso DB shard (1–3)

            // ── Fetch Drive credentials from D1 ───────────────────────────────
            const driveCredentials = await fetchD1DriveCredentials(a);

            // ── Determine display type and convert Office docs to PDF ─────────
            // res_type stores the display-side format: 'pdf' | 'md' | 'html' | 'link'
            const resId = crypto.randomUUID();
            let finalFilePath = null;
            let displayResType = type; // 'link' stays 'link'
            let convertedPdfPath = null; // PDF path if we converted from docx/pptx


            if (type === 'file') {
                const ext = path.extname(filePath).toLowerCase();
                if (ext === '.docx') {
                    const pdfOut = path.join(os.tmpdir(), `orbit_res_${resId}.pdf`);
                    const convResult = await convertDocxToPdf(filePath, pdfOut);
                    if (!convResult.success) {
                        return { success: false, error: `Could not convert .docx to PDF: ${convResult.error}` };
                    }
                    convertedPdfPath = convResult.outputPath;
                    displayResType = 'pdf';
                } else if (ext === '.pptx') {
                    const pdfOut = path.join(os.tmpdir(), `orbit_res_${resId}.pdf`);
                    const convResult = await convertPptxToPdf(filePath, pdfOut);
                    if (!convResult.success) {
                        return { success: false, error: `Could not convert .pptx to PDF: ${convResult.error}` };
                    }
                    convertedPdfPath = convResult.outputPath;
                    displayResType = 'pdf';
                } else if (ext === '.md') {
                    displayResType = 'md';
                } else if (ext === '.html' || ext === '.htm') {
                    displayResType = 'html';
                }
            }

            // The file to compress and upload: converted PDF (if applicable) or original
            const uploadFilePath = convertedPdfPath || filePath;

            // ── Compress file (PDF only; md/html must remain plain text for viewer) ──
            // .md and .html files are stored raw on Drive so readTextFile() can
            // read them back as UTF-8 without a decompression step.
            // PDFs (converted from docx/pptx) get compressed since there's no
            // text-layer equivalent issue.
            if (type === 'file' && displayResType === 'pdf') {
                try {
                    compressedPath = await twoStageCompress(uploadFilePath, resId);
                    finalFilePath = compressedPath;
                } catch (compErr) {
                    console.warn('[ResourceSharingIpc] Compression failed, using original:', compErr.message);
                    finalFilePath = uploadFilePath;
                }
            } else {
                finalFilePath = uploadFilePath;
            }

            // ── Setup Drive oAuth client ──────────────────────────────────────
            const oAuth = new google.auth.OAuth2(googleClientId);
            oAuth.setCredentials({
                access_token: driveCredentials.access_token,
                refresh_token: driveCredentials.refresh_token
            });

            // Refresh token
            try {
                const tokenRes = await oAuth.getAccessToken();
                if (tokenRes?.token) driveCredentials.access_token = tokenRes.token;
            } catch (tokenErr) {
                console.warn('[ResourceSharingIpc] Token refresh check failed:', tokenErr.message);
            }

            const ts = typeof utcTimestamp === 'number' ? utcTimestamp : new Date(utcTimestamp).getTime();

            // ── Step 1: Save resource locally BEFORE any network writes ───────
            // NOTE: driveFileId is populated in Step 4. We update the local row after upload.
            networkingDb.addGroupResource(
                groupId, resId, ts, userId,
                resourceName, displayResType,
                type === 'file' ? uploadFilePath : null,
                type === 'link' ? link : null,
                chapterId,
                a, // drive_no
                isClasswork ? 1 : 0,
                null // driveId — updated after upload in Step 4
            );

            // ── Step 2: Fetch username for human readable activity ─────────────
            let userName = userId;
            try {
                const nameMap = await fetchUserNameBatch([userId]);
                if (nameMap && nameMap.has(userId)) userName = nameMap.get(userId);
            } catch (_) {}

            const humanReadable = `${userName} shared a resource '${resourceName}'`;

            // ── Step 3: Sync local recent activity (code 50.4) ────────────────
            networkingDb.syncGroupActivities(groupId, {
                [ts]: {
                    code: CODE_RESOURCE_SHARED,
                    user_id: userId,
                    meta: { res_id: resId },
                    human_readable: humanReadable
                }
            });

            // ── Step 4: Upload file to Google Drive ───────────────────────────
            let driveFileId = null;
            if (type === 'file') {
                const driveResult = await uploadFileToDrive(oAuth, driveCredentials.folder_id, finalFilePath, resId);
                driveFileId = driveResult.driveFileId;

                // Update local row with the Drive file ID now that we have it
                networkingDb.updateGroupResourceDriveId(resId, driveFileId);

                // Clean up compressed temp file
                if (compressedPath && compressedPath !== uploadFilePath && fs.existsSync(compressedPath)) {
                    try { fs.unlinkSync(compressedPath); } catch (_) {}
                    compressedPath = null;
                }
                // Clean up converted PDF temp file
                if (convertedPdfPath && fs.existsSync(convertedPdfPath)) {
                    try { fs.unlinkSync(convertedPdfPath); } catch (_) {}
                }
            }

            // ── Step 5: Register in Supabase `resources_sh` ───────────────────
            try {
                await insertToSupabaseResourcesSh({
                    supabaseUrl,
                    supabaseAnonKey,
                    resId,
                    driveId: driveFileId,
                    driveNo: a
                });
            } catch (err) {
                if (err.credentialError) {
                    // JWT expired — locally re-sign and retry once
                    await silentRefresh();
                    await insertToSupabaseResourcesSh({
                        supabaseUrl,
                        supabaseAnonKey,
                        resId,
                        driveId: driveFileId,
                        driveNo: a
                    });
                } else {
                    throw err;
                }
            }

            // ── Step 6: Upload resource payload to resource-sharing-{b} Turso ─
            const sharingDbUrlKey = `resource_sharing_${b}_URL`;
            const sharingDbTokenKey = `resource_sharing_${b}_TOKEN`;
            const sharingDbUrl = env[sharingDbUrlKey];
            const sharingDbToken = env[sharingDbTokenKey];

            if (!sharingDbUrl || !sharingDbToken) {
                throw new Error(`resource-sharing-${b} credentials missing from Credentials.env (expected keys: ${sharingDbUrlKey}, ${sharingDbTokenKey})`);
            }

            const resourcePayload = {
                [ts]: {
                    creator_id: userId,
                    drive_id: driveFileId,
                    'drive_no.': a,
                    id: resId,
                    cw: isClasswork ? 1 : 0
                }
            };

            await upsertResourceToSharingDb(sharingDbUrl, sharingDbToken, groupId, resourcePayload);

            // ── Step 7: Write lean activity to grp_data Turso ─────────────────
            // Lean — only res_id in meta, no name/text stored in Turso
            await appendGrpDataActivity(
                tursoGrpUrl, tursoGrpToken,
                groupId, ts,
                CODE_RESOURCE_SHARED, userId,
                { res_id: resId, cw: isClasswork ? 1 : 0 }
            );

            return { success: true, resId };

        } catch (error) {
            // Clean up temp compressed file on failure
            if (compressedPath && fs.existsSync(compressedPath)) {
                try { fs.unlinkSync(compressedPath); } catch (_) {}
            }
            console.error('[ResourceSharingIpc] submit-group-resource error:', error.message);
            return { success: false, error: error.message };
        }
    });

    /**
     * 'submit-chat-resource'
     * Main handler for chats. Compresses, uploads to Drive, registers in Turso personal table.
     */
    ipcMain.handle('submit-chat-resource', async (event, {
        chatUserId, userId, accessToken,
        resourceName, type, filePath, link,
        utcTimestamp
    }) => {
        let compressedPath = null;

        try {
            if (!resourceName || resourceName.length > 70) {
                return { success: false, error: 'Resource name must be 1–70 characters.' };
            }

            if (type === 'file') {
                if (!filePath) return { success: false, error: 'No file path provided.' };
                const ext = path.extname(filePath).toLowerCase();
                if (![...ALLOWED_EXTENSIONS, '.pdf'].includes(ext)) {
                    return { success: false, error: `Unsupported file type: ${ext}` };
                }
                const stat = fs.statSync(filePath);
                if (stat.size > MAX_FILE_BYTES) {
                    return { success: false, error: 'File exceeds 1 MB limit.' };
                }
            } else if (type === 'link') {
                if (!link) return { success: false, error: 'No link provided.' };
            } else {
                return { success: false, error: 'Invalid resource type. Must be "file" or "link".' };
            }

            const env = getEnv();
            const supabaseUrl = vaultManager.getSupabaseUrl();
            const supabaseAnonKey = vaultManager.getSupabaseAnonKey();
            const googleClientId = env.PRIMARY_GOOGLE_CLIENT_ID;

            if (!supabaseUrl || !supabaseAnonKey) throw new Error('Supabase credentials missing.');

            const storageMode = env.resource_sharing_mode || 'google_drive';
            if (storageMode !== 'google_drive') {
                return { success: false, error: `Storage mode "${storageMode}" is not yet supported for chat resource sharing.` };
            }

            if (!googleClientId) throw new Error('Missing PRIMARY_GOOGLE_CLIENT_ID in Credentials.env.');

            const a = generateRandomInt(5); // Drive account (1–5)
            const b = generateRandomInt(3); // Turso DB shard (1–3)

            const driveCredentials = await fetchD1DriveCredentials(a);

            const resId = crypto.randomUUID();
            let finalFilePath = null;

            const oAuth = new google.auth.OAuth2(googleClientId);
            oAuth.setCredentials({
                access_token: driveCredentials.access_token,
                refresh_token: driveCredentials.refresh_token
            });

            try {
                const tokenRes = await oAuth.getAccessToken();
                if (tokenRes?.token) driveCredentials.access_token = tokenRes.token;
            } catch (tokenErr) {
                console.warn('[ResourceSharingIpc] Token refresh check failed:', tokenErr.message);
            }

            const ts = typeof utcTimestamp === 'number' ? utcTimestamp : new Date(utcTimestamp).getTime();

            // 1: Save resource locally BEFORE any network writes
            networkingDb.addGroupResource(
                `chat:${chatUserId}`, resId, ts, userId,
                resourceName, type,
                type === 'file' ? filePath : null,
                type === 'link' ? link : null,
                null,
                a
            );

            // 2: Sync local recent activity (code 50.4)
            networkingDb.syncGroupActivities(chatUserId, {
                [ts + 1]: {
                    code: CODE_RESOURCE_SHARED,
                    user_id: userId,
                    meta: { res_id: resId },
                    human_readable: null // Handled dynamically in ChatInterface
                }
            });

            // 3: Upload file to Google Drive
            let driveFileId = null;
            if (type === 'file') {
                const driveResult = await uploadFileToDrive(oAuth, driveCredentials.folder_id, finalFilePath, resId);
                driveFileId = driveResult.driveFileId;

                if (compressedPath && compressedPath !== filePath && fs.existsSync(compressedPath)) {
                    try { fs.unlinkSync(compressedPath); } catch (_) {}
                    compressedPath = null;
                }
            }

            // 4: Register in Supabase `resources_sh`
            await insertToSupabaseResourcesSh({
                supabaseUrl,
                supabaseAnonKey,
                accessToken,
                resId,
                driveId: driveFileId,
                driveNo: a
            });

            // 5: Upload resource payload & activity payload to resource-sharing-{b} Turso
            const sharingDbUrlKey = `resource_sharing_${b}_URL`;
            const sharingDbTokenKey = `resource_sharing_${b}_TOKEN`;
            const sharingDbUrl = env[sharingDbUrlKey];
            const sharingDbToken = env[sharingDbTokenKey];

            if (!sharingDbUrl || !sharingDbToken) {
                throw new Error(`resource-sharing-${b} credentials missing`);
            }

            const resourcePayload = {
                [ts]: {
                    type: 'resource',
                    subtype: type,
                    user_id: userId,
                    drive_id: driveFileId,
                    'drive_no.': a,
                    id: resId
                }
            };
            const activityPayload = {
                [ts + 1]: {
                    user_id: userId,
                    type: 'recent_activity',
                    code: CODE_RESOURCE_SHARED,
                    res_id: resId
                }
            };

            await upsertChatResourceToSharingDb(sharingDbUrl, sharingDbToken, chatUserId, [resourcePayload, activityPayload]);

            return { success: true, resId };

        } catch (error) {
            if (compressedPath && fs.existsSync(compressedPath)) {
                try { fs.unlinkSync(compressedPath); } catch (_) {}
            }
            console.error('[ResourceSharingIpc] submit-chat-resource error:', error.message);
            return { success: false, error: error.message };
        }
    });

    /**
     * 'submit-chat-notice'
     * Main handler for chat notices.
     */
    ipcMain.handle('submit-chat-notice', async (event, { chatUserId, userId, heading, body, utcTimestamp, expiration }) => {
        try {
            if (!heading || heading.trim().length === 0) throw new Error('Notice heading is required');
            if (heading.length > 40) throw new Error('Notice heading must not exceed 40 characters');
            if (!body || body.trim().length === 0) throw new Error('Notice body is required');
            if (heading.length + body.length > 180) throw new Error('Total notice length (heading + body) must not exceed 180 characters');

            // Generate an 8-character random notice_id
            const noticeId = Array.from({ length: 8 }, () =>
                'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random() * 62))
            ).join('');

            const ts = typeof utcTimestamp === 'number' ? utcTimestamp : new Date(utcTimestamp).getTime();
            const expTs = expiration ? new Date(expiration).getTime() : null;

            // 1: Save locally
            networkingDb.addGroupNotice(chatUserId, noticeId, ts, userId, heading, body || '', expTs);
            
            // 2: Sync local activity
            networkingDb.syncGroupActivities(chatUserId, {
                [ts + 1]: {
                    code: '50.3', // CODE_NOTICE_ADDED
                    user_id: userId,
                    meta: { notice_id: noticeId },
                    human_readable: null
                }
            });

            const env = getEnv();
            const tursoDbtsUrl = env.orbit_dbts_ans_URL;
            const tursoDbtsToken = env.orbit_dbts_ans_TOKEN;

            if (!tursoDbtsUrl || !tursoDbtsToken) {
                throw new Error('orbit-dbts-ans credentials missing');
            }

            const noticePayload = {
                [ts]: {
                    user_id: userId,
                    notice_id: noticeId,
                    heading: heading,
                    body: body || '',
                    expiration: expTs
                }
            };

            const activityPayload = {
                [ts + 1]: {
                    user_id: userId,
                    type: 'recent_activity',
                    code: '50.3',
                    notice_id: noticeId
                }
            };

            const dbtsClient = createTursoClient({ url: tursoDbtsUrl, authToken: tursoDbtsToken });
            const dbtsTx = await dbtsClient.transaction('write');
            try {
                const chanResult = await dbtsTx.execute({
                    sql: 'SELECT notices FROM channel WHERE user_id = ?',
                    args: [chatUserId]
                });

                let chanData = [];
                if (chanResult.rows.length > 0 && chanResult.rows[0].notices) {
                    chanData = JSON.parse(chanResult.rows[0].notices);
                }
                if (!Array.isArray(chanData)) chanData = [];

                chanData.push(noticePayload, activityPayload);

                if (chanData.length > 230) {
                    chanData.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
                    chanData = chanData.slice(-230);
                }

                if (chanResult.rows.length > 0) {
                    await dbtsTx.execute({
                        sql: 'UPDATE channel SET notices = ? WHERE user_id = ?',
                        args: [JSON.stringify(chanData), chatUserId]
                    });
                } else {
                    await dbtsTx.execute({
                        sql: 'INSERT INTO channel (user_id, notices) VALUES (?, ?)',
                        args: [chatUserId, JSON.stringify(chanData)]
                    });
                }

                await dbtsTx.commit();
            } catch (e) {
                await dbtsTx.rollback();
                throw e;
            }

            return { success: true, noticeId };
        } catch (error) {
            console.error('[ResourceSharingIpc] submit-chat-notice error:', error.message);
            return { success: false, error: error.message };
        }
    });

    /**
     * 'get-group-resources'
     * Returns locally cached resources for a group.
     */
    ipcMain.handle('get-group-resources', async (event, groupId) => {
        try {
            return networkingDb.getGroupResources(groupId);
        } catch (error) {
            console.error('[ResourceSharingIpc] get-group-resources error:', error);
            return [];
        }
    });

    /**
     * 'fetch-resource-from-drive'
     * Downloads a group resource file from Google Drive to a local temp file.
     *
     * Input: { driveNo, driveFileId, resType, resId }
     * Returns: { success: true, tempPath, resType } | { success: false, error }
     *
     * The caller is responsible for reading the temp file; it will persist until
     * the OS cleans it up (or the app deletes it).
     */
    ipcMain.handle('fetch-resource-from-drive', async (event, { driveNo, driveFileId, resType, resId }) => {
        try {
            if (!driveFileId) return { success: false, error: 'No Drive file ID for this resource.' };

            const env = getEnv();
            const googleClientId = env.PRIMARY_GOOGLE_CLIENT_ID;
            if (!googleClientId) return { success: false, error: 'Missing PRIMARY_GOOGLE_CLIENT_ID.' };

            const driveCredentials = await fetchD1DriveCredentials(driveNo);
            const oAuth = new google.auth.OAuth2(googleClientId);
            oAuth.setCredentials({
                access_token: driveCredentials.access_token,
                refresh_token: driveCredentials.refresh_token
            });

            // Refresh token silently
            try {
                const tokenRes = await oAuth.getAccessToken();
                if (tokenRes?.token) driveCredentials.access_token = tokenRes.token;
            } catch (_) {}

            // Determine file extension from resType
            const extMap = { pdf: '.pdf', md: '.md', html: '.html', file: '.pdf' };
            const ext = extMap[resType] || '.pdf';
            const tmpFileName = `orbit_res_view_${resId || Date.now()}${ext}`;
            const tempPath = path.join(os.tmpdir(), tmpFileName);

            // Download from Drive using media download
            const drive = google.drive({ version: 'v3', auth: oAuth });
            const response = await drive.files.get(
                { fileId: driveFileId, alt: 'media' },
                { responseType: 'arraybuffer' }
            );

            fs.writeFileSync(tempPath, Buffer.from(response.data));

            // ── Decompress if needed (md/html) ──────────────────────────────
            // Resources uploaded before the "skip compression for md/html" fix
            // were gzip-compressed on Drive.  Try to gunzip transparently;
            // if the file isn't compressed (new uploads), the gunzip will fail
            // and we simply keep the raw bytes as-is.
            if (resType === 'md' || resType === 'html') {
                try {
                    const zlib = require('zlib');
                    const compressed = fs.readFileSync(tempPath);
                    const decompressed = zlib.gunzipSync(compressed);
                    fs.writeFileSync(tempPath, decompressed);
                } catch (_) {
                    // Not gzip-compressed (new upload) — raw file is already correct
                }
            }

            return { success: true, tempPath, resType: resType || 'pdf' };

        } catch (error) {
            console.error('[ResourceSharingIpc] fetch-resource-from-drive error:', error.message);
            return { success: false, error: error.message };
        }
    });

}

module.exports = { initResourceSharingIpc };
