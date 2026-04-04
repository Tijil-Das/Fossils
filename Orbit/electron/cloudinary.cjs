const path = require('path');
const fs = require('fs');

// ============================================
// CLOUDINARY UTILITY (Main Process Only)
// ============================================

const CLOUDFLARE_CDN_BASE = 'https://orbit-thumbnails.orbit-software-lab.workers.dev/';
const CLOUDINARY_UPLOAD_BASE = 'https://res.cloudinary.com/dapsqerov/image/upload/';
const ALLOWED_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const MAX_WIDTH = 230;
const MAX_HEIGHT = 138;

const { getEnv } = require('./env.cjs');

function getCredentials() {
    const env = getEnv();
    const cloudName = env.CLOUDINARY_CLOUD_NAME;
    const apiKey = env.CLOUDINARY_API_KEY;
    const apiSecret = env.CLOUDINARY_API_SECRET;
    if (!cloudName || !apiKey || !apiSecret) {
        throw new Error('Missing Cloudinary credentials in Credentials.env');
    }
    return { cloudName, apiKey, apiSecret };
}

/**
 * Upload a thumbnail image to Cloudinary.
 * Validates format and dimensions, converts to WebP, then uploads.
 * @param {string} filePath - Absolute path to the image file
 * @param {string|null} [publicId] - Optional explicit public_id (UUID). Cloudinary will store the
 *   asset under orbit-thumbnails/{publicId}. When omitted, Cloudinary auto-generates an ID.
 * @returns {Promise<{ cdnUrl: string }>}
 */
async function uploadThumbnail(filePath, publicId = null) {
    const sharp = require('sharp');

    // 1. Validate file extension
    const ext = path.extname(filePath).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
        throw new Error(`Invalid file format "${ext}". Only PNG, JPG, and WebP are allowed.`);
    }

    // 2. Validate dimensions
    const metadata = await sharp(filePath).metadata();
    if (metadata.width > MAX_WIDTH || metadata.height > MAX_HEIGHT) {
        throw new Error(
            `Image is too large (${metadata.width}×${metadata.height}px). ` +
            `Maximum allowed size is ${MAX_WIDTH}×${MAX_HEIGHT}px.`
        );
    }

    // 3. Convert to WebP buffer
    const webpBuffer = await sharp(filePath).webp({ quality: 85 }).toBuffer();

    // 4. Upload to Cloudinary
    const { cloudName, apiKey, apiSecret } = getCredentials();

    // Dynamically require cloudinary (main-process only)
    const { v2: cloudinary } = require('cloudinary');
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });

    const uploadOptions = {
        folder: 'orbit-thumbnails',
        format: 'webp',
        transformation: [{ quality: 'auto', fetch_format: 'webp' }]
    };

    // When a UUID-based publicId is provided, pin the asset name so it is deterministic
    // and can be cleaned up precisely on failure.  Cloudinary stores it as
    // orbit-thumbnails/{publicId} and returns that full path as uploadResult.public_id.
    if (publicId) {
        uploadOptions.public_id = publicId;
        uploadOptions.overwrite = true;
    }

    const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
            uploadOptions,
            (error, result) => {
                if (error) reject(new Error('Cloudinary upload failed: ' + error.message));
                else resolve(result);
            }
        );
        uploadStream.end(webpBuffer);
    });

    // 5. Derive the relative asset path (what gets stored in the database)
    //    Cloudinary returns secure_url like:
    //      https://res.cloudinary.com/dapsqerov/image/upload/v1775317084/orbit-thumbnails/uuid.webp
    //    We strip the Cloudinary base to get:
    //      v1775317084/orbit-thumbnails/uuid.webp
    //    This path is CDN-agnostic — any CDN base can be prepended later.
    const assetPath = uploadResult.secure_url.replace(CLOUDINARY_UPLOAD_BASE, '');

    console.log(`[Cloudinary] Uploaded thumbnail. Asset path stored: ${assetPath}`);
    return { cdnUrl: assetPath };
}

/**
 * Delete a thumbnail from Cloudinary by its thumbnail URL.
 * @param {string} thumbnailUrl - The CDN URL of the asset
 */
async function deleteThumbnail(thumbnailPath) {
    if (!thumbnailPath) return;
    // thumbnailPath may be a relative path like "v1775317084/orbit-thumbnails/uuid.webp"
    // or a legacy full Cloudflare URL. Normalise to a Cloudinary public_id.
    let cleaned = thumbnailPath
        .replace('https://orbit-thumbnails.orbit-software-lab.workers.dev/', '')
        .replace('https://res.cloudinary.com/dapsqerov/image/upload/', '');
    // Strip leading version segment (e.g. "v1775317084/") — Cloudinary doesn't use it in public_id
    const publicId = cleaned
        .replace(/^v\d+\//, '')
        .replace(/\.[^.]+$/, '');
    const { cloudName, apiKey, apiSecret } = getCredentials();
    const { v2: cloudinary } = require('cloudinary');
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });
    try {
        await cloudinary.uploader.destroy(publicId);
        console.log(`[Cloudinary] Deleted thumbnail: ${publicId}`);
    } catch (e) {
        console.error(`[Cloudinary] Failed to delete thumbnail ${publicId}:`, e.message);
    }
}

module.exports = { uploadThumbnail, deleteThumbnail };
