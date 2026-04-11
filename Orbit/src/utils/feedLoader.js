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
import db from '../dbClient';

export async function fetchRawProfile(userId) {
    if (!userId) return null;

    try {
        const row = await db.prepare(`SELECT * FROM user_interest_profile WHERE user_id = ?`)
            .bind(userId)
            .first();

        if (!row) return null;

        return {
            user_id:          row.user_id,
            tag_weights:      typeof row.tag_weights === 'string' ? JSON.parse(row.tag_weights) : row.tag_weights || {},
            pub_affinity:     typeof row.pub_affinity === 'string' ? JSON.parse(row.pub_affinity) : row.pub_affinity || {},
            pref_quality:     row.pref_quality,
            pref_freshness:   row.pref_freshness,
            engagement_depth: row.engagement_depth,
            session_type:     row.session_type,
            last_synced_at:   row.last_synced_at,
            updated_at:       row.updated_at,
        };
    } catch (err) {
        console.warn('[feedLoader] fetchRawProfile error:', err);
        return null;
    }
}
