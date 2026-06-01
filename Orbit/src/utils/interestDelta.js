// src/utils/interestDelta.js

const STORAGE_KEY = 'orbit_pending_interest_delta';
const SOCIAL_STORAGE_KEY = 'orbit_pending_social_delta';

const DEFAULT_DELTA = () => ({
  tag_weights: {},      // { [tag_id]: number }
  pub_affinity: {},     // { [publisher_id]: number }
  category_weights: {}, // { [category]: number }
  resource_updates: {}, // { [resource_id]: { views: 0, likes: 0, dislikes: 0 } }
  rating_samples: [],   
  age_samples: [],      
  views: 0,
  downloads: 0,
})

let _delta = DEFAULT_DELTA()
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    _delta = { ...DEFAULT_DELTA(), ...JSON.parse(saved) };
  }
} catch (e) {
  console.warn('[InterestDelta] Failed to load saved delta:', e);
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
  } catch (e) {
    console.warn('[InterestDelta] Failed to save delta:', e);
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
  _applyResourceSignals(resource, 0.5) // views are weak signals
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
      const current = _delta.tag_weights[tag] || 0
      _delta.tag_weights[tag] = Math.max(-100, Math.min(100, current + weight))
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
  // Call this right before syncing — returns the delta and resets it
  const snapshot = { ..._delta }
  _delta = DEFAULT_DELTA()
  _persist()
  return snapshot
}

export function peekDelta() {
  return _delta // for debugging only, don't mutate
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
