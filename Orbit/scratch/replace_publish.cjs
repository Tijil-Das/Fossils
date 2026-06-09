const fs = require('fs');
const path = 'c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs';
let content = fs.readFileSync(path, 'utf8');

// 1. Add file filter to openFile
const openFileTarget = "ipcMain.handle('dialog:openFile', async () => {\r\n    const result = await dialog.showOpenDialog({\r\n        properties: ['openFile'],\r\n        title: 'Select File to Publish'\r\n    });\r\n    if (result.canceled) return null;\r\n    return result.filePaths[0];\r\n});";
const openFileReplacement = "ipcMain.handle('dialog:openFile', async () => {\r\n    const result = await dialog.showOpenDialog({\r\n        properties: ['openFile'],\r\n        title: 'Select File to Publish',\r\n        filters: [{ name: 'Supported Documents', extensions: ['md', 'docx', 'pdf'] }]\r\n    });\r\n    if (result.canceled) return null;\r\n    return result.filePaths[0];\r\n});";

// Ensure cross-platform newline matching
content = content.replace(openFileTarget.replace(/\r\n/g, '\n'), openFileReplacement.replace(/\r\n/g, '\n')).replace(openFileTarget, openFileReplacement);

// 2. Add compressor import
const importTarget = "const { uploadThumbnail, deleteThumbnail } = require('./thumbnailManager.cjs');";
const importReplacement = "const { uploadThumbnail, deleteThumbnail } = require('./thumbnailManager.cjs');\n    const { twoStageCompress } = require('./compressor.cjs');";
content = content.replace(importTarget, importReplacement);

// 3. Update publish prepare step
const prepareTargetStr = `            // ── Step: Prepare ──────────────────────────────────────────────────────────
            progress(STEPS.prepare, 'Preparing your resource…', 'active');
            progress(STEPS.prepare, 'Preparing your resource…', 'done');

            // ── Step: Google Drive ─────────────────────────────────────────────────────
            progress(STEPS.driveUpload, 'Uploading file to Google Drive…', 'active');
            const extension = path.extname(filePath);`;

const prepareReplacementStr = `            // ── Step: Prepare ──────────────────────────────────────────────────────────
            progress(STEPS.prepare, 'Preparing your resource…', 'active');
            let finalFilePath = filePath;
            try {
                progress(STEPS.prepare, 'Compressing file...', 'active');
                finalFilePath = await twoStageCompress(filePath, uuid);
            } catch (compErr) {
                console.warn('[Publish] Compression failed, proceeding with original:', compErr.message);
            }
            progress(STEPS.prepare, 'Preparing your resource…', 'done');

            // ── Step: Google Drive ─────────────────────────────────────────────────────
            progress(STEPS.driveUpload, 'Uploading file to Google Drive…', 'active');
            const extension = path.extname(finalFilePath);`;

content = content.replace(prepareTargetStr.replace(/\r\n/g, '\n'), prepareReplacementStr.replace(/\r\n/g, '\n')).replace(prepareTargetStr, prepareReplacementStr);

// 4. Update fs stream
const streamTarget = `media: { body: fs.createReadStream(filePath) },`;
const streamReplacement = `media: { body: fs.createReadStream(finalFilePath) },`;
content = content.replace(streamTarget, streamReplacement);

// 5. Cleanup after upload
const cleanupTargetStr = `const driveFileId = uploadResponse.data.id;
            uploadedDriveFileId = driveFileId;`;
const cleanupReplacementStr = `const driveFileId = uploadResponse.data.id;
            if (finalFilePath !== filePath && fs.existsSync(finalFilePath)) {
                fs.unlinkSync(finalFilePath);
            }
            uploadedDriveFileId = driveFileId;`;
content = content.replace(cleanupTargetStr.replace(/\r\n/g, '\n'), cleanupReplacementStr.replace(/\r\n/g, '\n')).replace(cleanupTargetStr, cleanupReplacementStr);

// 6. Cleanup in catch block
const catchTargetStr = `// Rollback Drive file if uploaded
            if (uploadedDriveFileId) {`;
const catchReplacementStr = `// Cleanup temp file
            if (typeof finalFilePath !== 'undefined' && finalFilePath !== filePath && fs.existsSync(finalFilePath)) {
                fs.unlinkSync(finalFilePath);
            }

            // Rollback Drive file if uploaded
            if (uploadedDriveFileId) {`;
content = content.replace(catchTargetStr.replace(/\r\n/g, '\n'), catchReplacementStr.replace(/\r\n/g, '\n')).replace(catchTargetStr, catchReplacementStr);

fs.writeFileSync(path, content, 'utf8');
console.log("Replacement completed successfully.");
