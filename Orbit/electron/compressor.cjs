const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const os = require('os');
const { promisify } = require('util');
const pipeline = promisify(require('stream').pipeline);

/**
 * Applies a single-stage Gzip compression pipeline for text-embedded files.
 * Supported formats: .docx, .pptx, .html, .md
 *
 * Note: PDFs are no longer supported. Use this function only with the
 * file types listed above, which compress well with Gzip (Deflate).
 *
 * @param {string} inputFilePath - Absolute path to the source file.
 * @param {string} uuid - Unique identifier for the output file name.
 * @returns {Promise<string>} The absolute path to the compressed .gz file.
 */
async function twoStageCompress(inputFilePath, uuid) {
    const ext = path.extname(inputFilePath);
    const compressedFileName = `${uuid}${ext}.gz`;
    const tempDir = os.tmpdir();
    const compressedFilePath = path.join(tempDir, compressedFileName);

    console.log(`[Compressor] Starting Gzip compression for: ${inputFilePath}`);

    const readStream = fs.createReadStream(inputFilePath);
    const gzipStream = zlib.createGzip({ level: zlib.constants.Z_BEST_COMPRESSION });
    const writeStream = fs.createWriteStream(compressedFilePath);

    try {
        await pipeline(
            readStream,
            gzipStream, // Single stage — optimised for text-embedded files (.docx, .pptx, .html, .md)
            writeStream
        );
        console.log(`[Compressor] Successfully compressed to: ${compressedFilePath}`);
        return compressedFilePath;
    } catch (err) {
        console.error(`[Compressor] Gzip compression failed:`, err);
        throw new Error(`Failed to compress file: ${err.message}`);
    }
}

module.exports = { twoStageCompress };
