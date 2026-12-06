import { supabaseWithJwt } from './supabaseWithJwt';
import { CustomAuth } from './CustomAuth';

const CACHE_KEY_NAME = 'orbit_own_name';
const CACHE_KEY_TIME = 'orbit_own_name_fetched_at';
const CACHE_TTL_MS = 72 * 60 * 60 * 1000; // 72 hours

/**
 * Gets the locally cached own name.
 */
export function getCachedOwnName() {
    return localStorage.getItem(CACHE_KEY_NAME) || 'Orbit Member';
}

/**
 * Updates the local name directly (e.g. on manual name change).
 */
export function setCachedOwnName(newName) {
    if (!newName) return;
    localStorage.setItem(CACHE_KEY_NAME, newName);
    localStorage.setItem(CACHE_KEY_TIME, Date.now().toString());
    window.dispatchEvent(new CustomEvent('orbit-own-name-updated', { detail: newName }));
}

/**
 * Syncs the own name based on the 72-hour rule, or if forced by an event.
 * @param {string} userId
 * @param {object} authSession - Deprecated/ignored, we fetch fresh session via CustomAuth
 * @param {string} eventType - 'sign_in', 'name_change', or 'periodic'
 */
export async function syncOwnName(userId, authSession, eventType = 'periodic') {
    const session = await CustomAuth.getValidSession();
    if (!session || CustomAuth.isExpired()) {
        return null;
    }

    const now = Date.now();
    const lastFetchStr = localStorage.getItem(CACHE_KEY_TIME);
    const lastFetch = lastFetchStr ? parseInt(lastFetchStr, 10) : 0;
    const isExpired = (now - lastFetch) > CACHE_TTL_MS;

    if (eventType === 'sign_in' || eventType === 'name_change' || isExpired) {
        try {
            console.log(`[OwnNameManager] Fetching latest name from cloud. Trigger: ${eventType}`);
            const db = supabaseWithJwt(session.access_token);
            const { data, error } = await db
                .from('users')
                .select('name')
                .eq('id', userId)
                .single();

            if (error) {
                console.warn('[OwnNameManager] Failed to fetch name from cloud:', error.message);
            } else if (data && data.name) {
                setCachedOwnName(data.name);
                return data.name;
            }
        } catch (e) {
            console.error('[OwnNameManager] Error syncing own name:', e);
        }
    }

    // Fallback to currently cached name, or session metadata if completely missing
    let currentName = localStorage.getItem(CACHE_KEY_NAME);
    if (!currentName) {
        currentName = session?.user?.user_metadata?.full_name || session?.user?.user_metadata?.name || 'Orbit Member';
        setCachedOwnName(currentName);
    }
    
    return currentName;
}
