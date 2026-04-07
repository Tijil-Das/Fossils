// src/utils/feedLoader.js

import { getResolvedUserId } from './resourceLibrarySession';
import tursoClient from '../tursoClient';
import { scoreAndRankResources, reScoreWithQuery } from './feedScorer';

/**
 * High-level orchestration function to fetch and rank resources.
 * 
 * @param {Function} fetchResources - Async function that returns the raw resources array.
 */
export async function loadScoredFeed(fetchResources) {
  try {
    const rawResources = await fetchResources();
    
    // Attempt to enrich with Turso interest profile
    let profile = { 
      tag_weights: {}, 
      pub_affinity: {}, 
      pref_quality: 0, 
      pref_freshness: 0.5, 
      engagement_depth: 0.5 
    };

    try {
      const user_id = await getResolvedUserId();
      
      const res = await tursoClient.execute({
        sql: `SELECT tag_weights, pub_affinity, pref_quality, pref_freshness, engagement_depth 
              FROM user_interest_profile WHERE user_id = ?`,
        args: [user_id]
      });

      if (res.rows && res.rows.length > 0) {
        const row = res.rows[0];
        profile = {
          tag_weights: typeof row.tag_weights === 'string' ? JSON.parse(row.tag_weights) : row.tag_weights || {},
          pub_affinity: typeof row.pub_affinity === 'string' ? JSON.parse(row.pub_affinity) : row.pub_affinity || {},
          pref_quality: row.pref_quality,
          pref_freshness: row.pref_freshness,
          engagement_depth: row.engagement_depth
        };
      }
    } catch (dbErr) {
      console.warn("Failed to retrieve or apply Turso interest profile, continuing with defaults.", dbErr);
    }

    return scoreAndRankResources(rawResources, profile);

  } catch (err) {
    console.warn("Error during loadScoredFeed", err);
    return (await fetchResources().catch(() => []));
  }
}

/**
 * Searches the feed with an additional query boost applied to the ranked items.
 *
 * @param {Function} fetchResources - Async function that returns the raw resources array.
 * @param {String} query - The search query string.
 */
export async function searchScoredFeed(fetchResources, query) {
  try {
    const rawResources = await fetchResources();
    
    // Attempt to enrich with Turso interest profile
    let profile = { 
      tag_weights: {}, 
      pub_affinity: {}, 
      pref_quality: 0, 
      pref_freshness: 0.5, 
      engagement_depth: 0.5 
    };

    try {
      const user_id = await getResolvedUserId();
      
      const res = await tursoClient.execute({
        sql: `SELECT tag_weights, pub_affinity, pref_quality, pref_freshness, engagement_depth 
              FROM user_interest_profile WHERE user_id = ?`,
        args: [user_id]
      });

      if (res.rows && res.rows.length > 0) {
        const row = res.rows[0];
        profile = {
          tag_weights: typeof row.tag_weights === 'string' ? JSON.parse(row.tag_weights) : row.tag_weights || {},
          pub_affinity: typeof row.pub_affinity === 'string' ? JSON.parse(row.pub_affinity) : row.pub_affinity || {},
          pref_quality: row.pref_quality,
          pref_freshness: row.pref_freshness,
          engagement_depth: row.engagement_depth
        };
      }
    } catch (dbErr) {
      console.warn("Failed to retrieve or apply Turso interest profile, continuing with defaults.", dbErr);
    }

    return reScoreWithQuery(rawResources, profile, query);

  } catch (err) {
    console.warn("Error during searchScoredFeed", err);
    return (await fetchResources().catch(() => []));
  }
}

/**
 * Fetches the raw unparsed profile directly from Turso for debugging.
 * Returns null if no row exists or if an error occurs.
 */
export async function fetchRawProfile(userId) {
  if (!userId) return null;
  
  try {
    const res = await tursoClient.execute({
      sql: `SELECT * FROM user_interest_profile WHERE user_id = ?`,
      args: [userId]
    });

    if (!res.rows || res.rows.length === 0) {
      return null;
    }

    const row = res.rows[0];
    return {
      user_id: row.user_id,
      tag_weights: typeof row.tag_weights === 'string' ? JSON.parse(row.tag_weights) : row.tag_weights || {},
      pub_affinity: typeof row.pub_affinity === 'string' ? JSON.parse(row.pub_affinity) : row.pub_affinity || {},
      pref_quality: row.pref_quality,
      pref_freshness: row.pref_freshness,
      engagement_depth: row.engagement_depth,
      session_type: row.session_type,
      last_synced_at: row.last_synced_at,
      updated_at: row.updated_at
    };
  } catch (err) {
    console.warn("Error fetching raw interest profile in fetchRawProfile:", err);
    return null;
  }
}


