const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const os = require('os');
const { promisify } = require('util');
const pipeline = promisify(require('stream').pipeline);

/**
 * Applies a two-stage compression pipeline to any file before upload.
 * Stage 1: Gzip (Deflate algorithm, excellent for text-embedded files like .md, .docx).
 * Stage 2: Brotli (Advanced algorithm, yields additional compression for binary/pdf).
 * 
 * @param {string} inputFilePath 
 * @param {string} uuid 
 * @returns {Promise<string>} The path to the compressed file.
 */
async function twoStageCompress(inputFilePath, uuid) {
    const ext = path.extname(inputFilePath);
    const compressedFileName = `${uuid}${ext}.gz.br`;
    const tempDir = os.tmpdir();
    const compressedFilePath = path.join(tempDir, compressedFileName);

    console.log(`[Compressor] Starting two-stage compression for: ${inputFilePath}`);

    const readStream = fs.createReadStream(inputFilePath);
    const gzipStream = zlib.createGzip({ level: zlib.constants.Z_BEST_COMPRESSION });
    const brotliStream = zlib.createBrotliCompress({
        params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
        }
    });
    const writeStream = fs.createWriteStream(compressedFilePath);

    try {
        await pipeline(
            readStream,
            gzipStream, // Stage 1 (Text-focused)
            brotliStream, // Stage 2 (PDF/Binary-focused)
            writeStream
        );
        console.log(`[Compressor] Successfully compressed to: ${compressedFilePath}`);
        return compressedFilePath;
    } catch (err) {
        console.error(`[Compressor] Two-stage compression failed:`, err);
        throw new Error(`Failed to compress file: ${err.message}`);
    }
}

module.exports = { twoStageCompress };
