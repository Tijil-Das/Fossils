let cache = null;

/**
 * Fetches current UTC time and caches it with a local Date.now() reference.
 * Extrapolates time for subsequent calls.
 * @returns {Promise<string|null>} The current UTC datetime string (ISO) or null on failure.
 */
export async function getUTCTime() {
    const NOW = Date.now();
    const FIVE_MINS = 5 * 60 * 1000;

    async function fetchUTC() {
        try {
            const res = await fetch('https://timeapi.io/api/time/current/zone?timeZone=Etc/UTC');
            if (!res.ok) throw new Error('Fetch failed');
            const data = await res.json();
            if (data && data.dateTime) {
                const utcDateStr = data.dateTime + 'Z';
                const parsedTime = new Date(utcDateStr).getTime();
                if (!isNaN(parsedTime)) {
                    cache = {
                        cachedUTC: parsedTime,
                        fetchedAt: Date.now()
                    };
                    return cache;
                }
            }
        } catch (e) {
            // Ignore error
        }
        return null;
    }

    if (!cache) {
        const result = await fetchUTC();
        if (result) {
            return new Date(result.cachedUTC).toISOString();
        }
        return null;
    }

    // Cache exists
    const age = NOW - cache.fetchedAt;
    if (age > FIVE_MINS) {
        // Refetch in background
        fetchUTC();
    }

    const extrapolatedTime = cache.cachedUTC + age;
    return new Date(extrapolatedTime).toISOString();
}
