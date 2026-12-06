const fs = require('fs');
const path = require('path');

let cachedEnv = null;

/**
 * Parse a simple KEY=VALUE .env file.
 * Lines starting with '#' are ignored.
 */
function parseEnv(filePath) {
    const result = {};
    try {
        if (!fs.existsSync(filePath)) {
            console.warn(`[EnvLoader] File not found: ${filePath}`);
            return result;
        }
        const content = fs.readFileSync(filePath, 'utf-8');
        const lines = content.split(/\r?\n/);
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) continue;
            const eqIdx = trimmed.indexOf('=');
            if (eqIdx === -1) continue;
            const key = trimmed.slice(0, eqIdx).trim();
            const value = trimmed.slice(eqIdx + 1).trim();
            result[key] = value;
        }
    } catch (e) {
        console.error('[EnvLoader] Failed to parse env file:', e.message);
    }
    return result;
}

/**
 * Get all environment variables from public/Credentials.env
 */
function getEnv() {
    if (cachedEnv) return cachedEnv;
    
    // In Electron, __dirname is usually the 'electron' directory.
    // The public folder is usually one level up.
    const envPath = path.join(__dirname, '../public/Credentials.env');
    cachedEnv = parseEnv(envPath);
    return cachedEnv;
}

module.exports = { getEnv };
