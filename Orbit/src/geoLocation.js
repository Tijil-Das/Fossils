let cache = null;

/**
 * Fetches the user's timezone string and caches it.
 * @returns {Promise<string|null>} The timezone string (e.g., "Asia/Kolkata") or null on failure.
 */
export async function getGeoLocation() {
    const NOW = Date.now();
    const TWENTY_MINS = 20 * 60 * 1000;

    async function fetchTZ() {
        try {
            const res = await fetch('http://ip-api.com/json/?fields=timezone');
            if (!res.ok) throw new Error('Fetch failed');
            const data = await res.json();
            if (data && data.timezone) {
                cache = {
                    timezone: data.timezone,
                    fetchedAt: Date.now()
                };
                return data.timezone;
            }
        } catch (e) {
            // Ignore error, do not clear cache
        }
        return null;
    }

    if (!cache) {
        // Blocking fetch on first call
        return await fetchTZ();
    }

    // Cache exists
    const age = NOW - cache.fetchedAt;
    if (age > TWENTY_MINS) {
        // Refetch in background
        fetchTZ();
    }

    // Always return cached value if it exists
    return cache.timezone;
}
