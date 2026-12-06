import { DateTime } from 'luxon';
import { getUTCTime } from './utcTime.js';
import { getGeoLocation } from './geoLocation.js';

/**
 * Gets the current wall clock time using fetched UTC time and geolocation.
 * @returns {Promise<{hours: number, minutes: number, timezone: string}|null>} The wall clock time or null on failure.
 */
export async function getWallClockTime() {
    try {
        const [utcStr, timezone] = await Promise.all([
            getUTCTime(),
            getGeoLocation()
        ]);

        if (!utcStr || !timezone) {
            return null;
        }

        const dt = DateTime.fromISO(utcStr, { zone: 'utc' }).setZone(timezone);

        return {
            hours: dt.hour,
            minutes: dt.minute,
            timezone: timezone
        };
    } catch (e) {
        return null;
    }
}
