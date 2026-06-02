// src/utils/interestDelta.js

const STORAGE_KEY = 'orbit_pending_interest_delta';
const PROFILE_KEY = 'orbit_user_profile';
const SOCIAL_STORAGE_KEY = 'orbit_pending_social_delta';

const DEFAULT_DELTA = () => ({
  tag_weights: {},      // { [tag_id]: number }
  tag_sessions_counts: {}, // { [tag_id]: number }
  pub_affinity: {},     // { [publisher_id]: number }
  category_weights: {}, // { [category]: number }
  resource_updates: {}, // { [resource_id]: { views: 0, likes: 0, dislikes: 0 } }
  rating_samples: [],   
  age_samples: [],      
  views: 0,
  downloads: 0,
})

const DEFAULT_PROFILE = () => ({
  tag_weights: {},
  pub_affinity: {},
  category_weights: {},
  tag_timestamps: {} // For recency bias
})

let _delta = DEFAULT_DELTA()
let _profile = DEFAULT_PROFILE()

try {
  const savedDelta = localStorage.getItem(STORAGE_KEY);
  if (savedDelta) _delta = { ...DEFAULT_DELTA(), ...JSON.parse(savedDelta) };

  const savedProfile = localStorage.getItem(PROFILE_KEY);
  if (savedProfile) _profile = { ...DEFAULT_PROFILE(), ...JSON.parse(savedProfile) };
} catch (e) {
  console.warn('[InterestDelta] Failed to load saved state:', e);
}

let _socialDelta = {}; // { [publisher_id]: 'follow' | 'unfollow' }
try {
  const savedSocial = localStorage.getItem(SOCIAL_STORAGE_KEY);
  if (savedSocial) {
    _socialDelta = JSON.parse(savedSocial);
  }
} catch (e) {
  console.warn('[InterestDelta] Failed to load saved social delta:', e);
}

let _isTracking = false

function _persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(_delta));
    localStorage.setItem(PROFILE_KEY, JSON.stringify(_profile));
  } catch (e) {
    console.warn('[InterestDelta] Failed to save state:', e);
  }
}

function _persistSocial() {
  try {
    localStorage.setItem(SOCIAL_STORAGE_KEY, JSON.stringify(_socialDelta));
  } catch (e) {
    console.warn('[InterestDelta] Failed to save social delta:', e);
  }
}

function _updateStat(resourceId, field, amount) {
  if (!_delta.resource_updates[resourceId]) {
    _delta.resource_updates[resourceId] = { views: 0, likes: 0, dislikes: 0 };
  }
  _delta.resource_updates[resourceId][field] += amount;
}

export function startTracking() {
  _isTracking = true
}

export function stopTracking() {
  _isTracking = false
}

export function recordView(resource) {
  if (!_isTracking) return
  _delta.views++
  _updateStat(resource.id, 'views', 1)
  _applyResourceSignals(resource, 0.5) // basic view (e.g. from search)
}

export function recordFastScroll(resource) {
  if (!_isTracking) return
  // Implicit negative signal (scrolled past very quickly)
  _applyResourceSignals(resource, -0.5)
}

export function recordViewComplete(resource, durationMs, maxScrollDepth = 0) {
  if (!_isTracking) return
  
  let weight = 0.5; // Base
  if (durationMs < 2000) {
    weight = 0.1; // Weak signal (likely wrong tap)
  } else if (durationMs >= 300000) {
    weight = 3.0; // Very strong implicit interest (> 5 mins)
  } else {
    weight = 0.5 + Math.min(2.0, (durationMs / 300000) * 1.5);
  }

  // Scroll multiplier (maxScrollDepth is 0 to 1)
  if (maxScrollDepth >= 0.8) {
    weight *= 1.5; // Strong positive
  } else if (maxScrollDepth > 0 && maxScrollDepth <= 0.3) {
    weight *= 0.5; // Weak
  }

  _applyResourceSignals(resource, weight)
}

export function recordDownload(resource) {
  if (!_isTracking) return
  _delta.downloads++
  _applyResourceSignals(resource, 1.5) // downloads are strong signals
}

export function recordRating(resource, rating) {
  if (!_isTracking) return
  _applyResourceSignals(resource, 1.0)
  _delta.rating_samples.push(rating)
  _persist()
}

export function recordLike(resource) {
  if (!_isTracking) return
  _updateStat(resource.id, 'likes', 1)
  _applyResourceSignals(resource, 8.0)
}

export function revertLike(resource) {
  if (!_isTracking) return
  _updateStat(resource.id, 'likes', -1)
  _applyResourceSignals(resource, -8.0)
}

export function recordDislike(resource) {
  if (!_isTracking) return
  _updateStat(resource.id, 'dislikes', 1)
  _applyResourceSignals(resource, -12.0)
}

export function revertDislike(resource) {
  if (!_isTracking) return
  _updateStat(resource.id, 'dislikes', -1)
  _applyResourceSignals(resource, 12.0)
}

export function recordFollow(publisherId) {
  if (!_isTracking || !publisherId) return;
  _socialDelta[publisherId] = 'follow';
  _persistSocial();
}

export function recordUnfollow(publisherId) {
  if (!_isTracking || !publisherId) return;
  _socialDelta[publisherId] = 'unfollow';
  _persistSocial();
}

function _applyResourceSignals(resource, weight) {
  // Tag weights
  let tags = resource.tags;
  if (typeof tags === 'string') {
    tags = tags.split(',').map(t => t.trim()).filter(Boolean);
  }

  if (Array.isArray(tags)) {
    for (const tag of tags) {
      // Repetition tracking
      _delta.tag_sessions_counts[tag] = (_delta.tag_sessions_counts[tag] || 0) + 1;
      let finalWeight = weight;
      if (_delta.tag_sessions_counts[tag] > 2 && weight > 0) {
        finalWeight *= 1.5; // Repetition signal amplification
      }

      const current = _delta.tag_weights[tag] || 0
      _delta.tag_weights[tag] = Math.max(-100, Math.min(100, current + finalWeight))
    }
  }

  // Publisher affinity
  if (resource.publisher_id) {
    const currentPub = _delta.pub_affinity[resource.publisher_id] || 0
    _delta.pub_affinity[resource.publisher_id] = Math.max(-100, Math.min(100, currentPub + weight))
  }

  // Category weights
  if (resource.category) {
    const currentCat = _delta.category_weights[resource.category] || 0
    _delta.category_weights[resource.category] = Math.max(-100, Math.min(100, currentCat + weight))
  }

  // Pin interacted resource in SQLite to prevent eviction
  try {
    if (typeof window !== 'undefined' && window.electron) {
      window.electron.invoke('feed:mark-interacted', { resourceId: resource.id }).catch(() => {})
    }
  } catch(e) {}

  // Freshness sample — how old is this resource in days
  if (resource.published_at) {
    const ageInDays = (Date.now() - new Date(resource.published_at).getTime())
      / (1000 * 60 * 60 * 24)
    _delta.age_samples.push(ageInDays)
  }

  _persist()
}

export function hasMeaningfulData() {
  // Don't bother syncing if barely anything happened
  return (
    _delta.views >= 3 ||
    _delta.downloads >= 1 ||
    Object.keys(_delta.tag_weights).length > 0
  )
}

export function consumeDelta() {
  // Call this right before syncing — returns the delta
  const snapshot = { ..._delta }
  
  // Locally apply the Turso decay math to keep our permanent profile in sync
  for (const [tag, weight] of Object.entries(_delta.tag_weights)) {
    _profile.tag_weights[tag] = ((_profile.tag_weights[tag] || 0) * 0.9) + weight;
    _profile.tag_timestamps[tag] = Date.now(); // Update recency
  }
  for (const [pub, weight] of Object.entries(_delta.pub_affinity)) {
    // Pubs don't decay in Turso query currently (ON CONFLICT DO NOTHING), but let's aggregate locally
    _profile.pub_affinity[pub] = (_profile.pub_affinity[pub] || 0) + weight;
  }
  for (const [cat, score] of Object.entries(_delta.category_weights)) {
    _profile.category_weights[cat] = ((_profile.category_weights[cat] || 0) * 0.9) + score;
  }

  _delta = DEFAULT_DELTA()
  _persist()
  return snapshot
}

export function peekDelta() {
  // For local scoring, we merge the permanent historic profile with the un-synced current delta.
  // We also apply the Recency Bias Multiplier to older tags.
  const now = Date.now();
  const merged = {
    tag_weights: { ..._profile.tag_weights },
    pub_affinity: { ..._profile.pub_affinity },
    category_weights: { ..._profile.category_weights },
  };

  // Apply Recency Bias to historic profile tags
  for (const tag of Object.keys(merged.tag_weights)) {
      const lastInteraction = _profile.tag_timestamps[tag];
      if (lastInteraction) {
          const daysOld = (now - lastInteraction) / (1000 * 60 * 60 * 24);
          if (daysOld <= 7) merged.tag_weights[tag] *= 1.2; // Recent boost
          else if (daysOld >= 30) merged.tag_weights[tag] *= 0.8; // Old penalty
      }
  }

  // Merge in active delta
  for (const [tag, weight] of Object.entries(_delta.tag_weights)) {
    merged.tag_weights[tag] = (merged.tag_weights[tag] || 0) + weight;
  }
  for (const [pub, weight] of Object.entries(_delta.pub_affinity)) {
    merged.pub_affinity[pub] = (merged.pub_affinity[pub] || 0) + weight;
  }
  for (const [cat, score] of Object.entries(_delta.category_weights)) {
    merged.category_weights[cat] = (merged.category_weights[cat] || 0) + score;
  }

  return merged; // return the combined, recency-adjusted view
}

export function hasSocialData() {
  return Object.keys(_socialDelta).length > 0;
}

export function consumeSocialDelta() {
  const snapshot = { ..._socialDelta };
  _socialDelta = {};
  _persistSocial();
  return snapshot;
}
