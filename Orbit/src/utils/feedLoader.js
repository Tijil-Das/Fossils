// src/utils/feedLoader.js
//
// Simplified: feed ranking is now entirely precomputed server-side.
// This module is kept for backwards-compatibility with any future scoring needs
// but the primary load path is the 'get-home-feed' IPC call in ResourceLibrary.jsx.

/**
 * Re-scores an already-loaded resource list against a search query string
 * for client-side search filtering. No network calls involved.
 */
export { reScoreWithQuery as searchScoredFeed } from './feedScorer';

/**
 * Fetches the raw unparsed interest profile from D1 for debugging.
 * Returns null if no row exists or if an error occurs.
 */
export async function fetchRawProfile(userId) {
    if (!userId) return null;

    try {
        const res = await window.electron.invoke('feed:get-raw-profile', { userId });
        if (res && res.success) {
            return res.profile;
        }
        return null;
    } catch (err) {
        console.warn('[feedLoader] fetchRawProfile error:', err);
        return null;
    }
}
