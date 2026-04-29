// src/utils/interestDelta.js

const STORAGE_KEY = 'orbit_pending_interest_delta';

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

let _isTracking = false

function _persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(_delta));
  } catch (e) {
    console.warn('[InterestDelta] Failed to save delta:', e);
  }
}

function _incrementStat(resourceId, field) {
  if (!_delta.resource_updates[resourceId]) {
    _delta.resource_updates[resourceId] = { views: 0, likes: 0, dislikes: 0 };
  }
  _delta.resource_updates[resourceId][field]++;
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
  _incrementStat(resource.id, 'views')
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
  _incrementStat(resource.id, 'likes')
  _applyResourceSignals(resource, 8.0)
}

export function recordDislike(resource) {
  if (!_isTracking) return
  _incrementStat(resource.id, 'dislikes')
  _applyResourceSignals(resource, -12.0)
}

function _applyResourceSignals(resource, weight) {
  // Tag weights
  let tags = resource.tags;
  if (typeof tags === 'string') {
    try { tags = JSON.parse(tags); } catch (e) { tags = []; }
  }

  if (Array.isArray(tags)) {
    for (const tag of tags) {
      _delta.tag_weights[tag] = (_delta.tag_weights[tag] || 0) + weight
    }
  }

  // Publisher affinity
  if (resource.publisher_id) {
    _delta.pub_affinity[resource.publisher_id] =
      (_delta.pub_affinity[resource.publisher_id] || 0) + weight
  }

  // Category weights
  if (resource.category) {
    _delta.category_weights[resource.category] =
      (_delta.category_weights[resource.category] || 0) + weight
  }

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
