// src/utils/feedScorer.js

/**
 * Pure function to score and rank resources.
 */
export function scoreAndRankResources(resources, profile = {}) {
  // Extract profile with defaults
  const {
    tag_weights = {},
    pub_affinity = {},
    pref_quality = 0,
    pref_freshness = 0.5,
    engagement_depth = 0.5
  } = profile;

  const now = Date.now();

  const scoredResources = resources.map(resource => {
    // 1. Tag Score (0 to 1)
    let tagSum = 0;
    if (Array.isArray(resource.tags)) {
      for (const tag of resource.tags) {
        tagSum += (tag_weights[tag] ?? 0);
      }
    }
    const tagScore = Math.min(tagSum, 10) / 10;

    // 2. Publisher Score (0 to 1)
    let pubScore = (resource.publisher_id && pub_affinity[resource.publisher_id]) ? pub_affinity[resource.publisher_id] : 0;
    pubScore = Math.max(0, Math.min(pubScore, 1)); // clamp to [0,1]

    // 3. Quality Score (0 to 1)
    let qualityScore = 0.5; // default if not rated
    if (typeof resource.average_rating === 'number') {
      qualityScore = 1 - Math.abs(resource.average_rating / 5 - pref_quality);
    }

    // 4. Freshness Score (0 to 1)
    let ageInDays = 0;
    if (resource.published_at) {
      ageInDays = (now - new Date(resource.published_at).getTime()) / (1000 * 60 * 60 * 24);
    }
    const clampedAge = Math.max(0, Math.min(ageInDays, 365));
    const ageFraction = clampedAge / 365;
    const freshnessScore = Math.max(0, 1 - Math.abs(ageFraction - (1 - pref_freshness)));

    // 5. Engagement Boost (0 to 1)
    const engagementBoost = resource.download_url ? engagement_depth : (1 - engagement_depth);

    // Final Weighted Score
    const finalScore = 
      (tagScore * 0.35) + 
      (pubScore * 0.25) + 
      (qualityScore * 0.20) + 
      (freshnessScore * 0.15) + 
      (engagementBoost * 0.05);

    return { ...resource, _score: finalScore };
  });

  // Sort descending by _score
  return scoredResources.sort((a, b) => (b._score || 0) - (a._score || 0));
}

/**
 * Pure function to re-score and rank resources dynamically against a search query.
 */
export function reScoreWithQuery(resources, profile = {}, query = '') {
  // 1. Get base scores first using the original profile scoring logic
  const baseScored = scoreAndRankResources(resources, profile);

  if (!query) {
    return baseScored;
  }

  const normalizedQuery = query.toLowerCase().trim();
  if (!normalizedQuery) {
    return baseScored;
  }

  // 2. Add query boost
  const reScored = baseScored.map(res => {
    let queryBoost = 0;

    // Title match
    const title = (res.title || '').toLowerCase();
    if (title.includes(normalizedQuery)) {
      queryBoost += 0.3;
    }

    // Tag match
    if (Array.isArray(res.tags)) {
      const matchTag = res.tags.some(t => (t || '').toLowerCase().includes(normalizedQuery));
      if (matchTag) {
        queryBoost += 0.2;
      }
    }

    queryBoost = Math.min(queryBoost, 0.4); // Cap query boost

    return {
      ...res,
      _score: (res._score || 0) + queryBoost,
    };
  });

  // Sort descending
  return reScored.sort((a, b) => (b._score || 0) - (a._score || 0));
}

