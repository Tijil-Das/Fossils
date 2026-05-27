'use strict';

const { createClient: createTursoClient } = require('@libsql/client');
const vaultManager = require('./vaultManager.cjs');
const resourceCache = require('./resourceCache.cjs');

// 20 minutes TTL
const TTL_SECONDS = 20 * 60; 

async function getTursoDiscoveryClient() {
    const cfg = vaultManager.getTursoConfig('devices');
    if (!cfg?.url) {
        console.warn('[FriendDeviceManager] turso_devices config missing from vault.');
        return null;
    }
    return createTursoClient({ url: cfg.url, authToken: cfg.token || '' });
}

/**
 * Fetches the device_id for a given friend (user_id).
 * Follows the 20-minute local cache TTL logic.
 */
async function getFriendDeviceId(userId) {
    if (!userId) return null;

    // 1. Check local cache
    const cachedRow = resourceCache.getFriendDevice(userId);
    if (cachedRow) {
        const nowSeconds = Math.floor(Date.now() / 1000);
        if ((nowSeconds - cachedRow.fetched_at) < TTL_SECONDS) {
            console.log(`[FriendDeviceManager] Returning cached device ID for ${userId}`);
            return cachedRow.device_id;
        }
        console.log(`[FriendDeviceManager] Cache stale for ${userId}, fetching from Turso...`);
    } else {
        console.log(`[FriendDeviceManager] Cache miss for ${userId}, fetching from Turso...`);
    }

    // 2. Fetch from Turso
    const turso = await getTursoDiscoveryClient();
    if (!turso) return null;

    try {
        const result = await turso.execute({
            sql: `SELECT device_id FROM devices WHERE user_id = ? LIMIT 1`,
            args: [userId]
        });

        const deviceId = result.rows.length > 0 ? result.rows[0].device_id : null;
        
        // 3. Update local cache
        const nowSeconds = Math.floor(Date.now() / 1000);
        resourceCache.setFriendDevice(userId, deviceId, nowSeconds);

        return deviceId;
    } catch (err) {
        console.error('[FriendDeviceManager] Failed to fetch friend device ID:', err.message);
        // If Turso fetch fails but we have a stale cache, return it as fallback
        if (cachedRow && cachedRow.device_id) {
            console.log(`[FriendDeviceManager] Using stale cached device ID for ${userId} as fallback`);
            return cachedRow.device_id;
        }
        return null;
    } finally {
        try { await turso.close?.(); } catch (_) {}
    }
}

module.exports = {
    getFriendDeviceId
};
