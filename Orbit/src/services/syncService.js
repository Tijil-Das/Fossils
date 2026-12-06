import { SYNC_MAX_RETRIES, SYNC_RETRY_DELAY_MS } from '../utils/values.js';

export async function transmitProfileUpdate(gaiaId, newHash, retries = SYNC_MAX_RETRIES) {
    const DENO_ENDPOINT = 'https://orbit-middleman.deno.dev/api/sync-profile'; // Placeholder
    const DENO_API_KEY = 'orbit_placeholder_key'; // Placeholder

    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            const response = await fetch(DENO_ENDPOINT, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${DENO_API_KEY}`
                },
                body: JSON.stringify({
                    gaia_id: gaiaId,
                    new_hash: newHash
                })
            });

            if (response.ok) {
                console.log(`[Sync] Successfully broadcasted update for ${gaiaId}.`);
                return true;
            } else {
                console.warn(`[Sync] Broadcast failed (Attempt ${attempt}): HTTP ${response.status}`);
            }
        } catch (error) {
            console.error(`[Sync] Network error during broadcast (Attempt ${attempt}):`, error);
        }

        if (attempt < retries) {
            await new Promise(res => setTimeout(res, SYNC_RETRY_DELAY_MS));
        }
    }
    
    return false;
}
