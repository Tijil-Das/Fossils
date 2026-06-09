const fs = require('fs');
const path = 'c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs';
let content = fs.readFileSync(path, 'utf8');

// 3. Update publish prepare step
content = content.replace(
    /progress\(STEPS\.prepare, 'Preparing your resource…', 'active'\);\s*progress\(STEPS\.prepare, 'Preparing your resource…', 'done'\);/g,
    `progress(STEPS.prepare, 'Preparing your resource…', 'active');
            let finalFilePath = filePath;
            try {
                progress(STEPS.prepare, 'Compressing file...', 'active');
                finalFilePath = await twoStageCompress(filePath, uuid);
            } catch (compErr) {
                console.warn('[Publish] Compression failed, proceeding with original:', compErr.message);
            }
            progress(STEPS.prepare, 'Preparing your resource…', 'done');`
);

// 3b. Update extension path.extname
content = content.replace(
    /const extension = path\.extname\(filePath\);/g,
    `const extension = path.extname(finalFilePath);`
);

// 5. Cleanup after upload
content = content.replace(
    /const driveFileId = uploadResponse\.data\.id;\s*uploadedDriveFileId = driveFileId;/g,
    `const driveFileId = uploadResponse.data.id;
            if (finalFilePath !== filePath && fs.existsSync(finalFilePath)) {
                fs.unlinkSync(finalFilePath);
            }
            uploadedDriveFileId = driveFileId;`
);

// 6. Cleanup in catch block
content = content.replace(
    /\/\/ Rollback Drive file if uploaded\s*if \(uploadedDriveFileId\)/g,
    `// Cleanup temp file
            if (typeof finalFilePath !== 'undefined' && finalFilePath !== filePath && fs.existsSync(finalFilePath)) {
                fs.unlinkSync(finalFilePath);
            }

            // Rollback Drive file if uploaded
            if (uploadedDriveFileId)`
);

fs.writeFileSync(path, content, 'utf8');
console.log("Replacement V2 completed successfully.");
