// src/utils/interestDelta.js

const DEFAULT_DELTA = () => ({
  tag_weights: {},      // { [tag_id]: number }  — accumulated weight added this session
  pub_affinity: {},     // { [publisher_id]: number } — interaction count this session
  rating_samples: [],   // ratings of resources the user engaged with, to derive pref_quality
  age_samples: [],      // ages (in days) of resources engaged with, to derive pref_freshness
  views: 0,
  downloads: 0,
})

let _delta = DEFAULT_DELTA()
let _isTracking = false

export function startTracking() {
  _isTracking = true
}

export function stopTracking() {
  _isTracking = false
}

export function recordView(resource) {
  if (!_isTracking) return
  _delta.views++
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

  // Freshness sample — how old is this resource in days
  if (resource.published_at) {
    const ageInDays = (Date.now() - new Date(resource.published_at).getTime())
      / (1000 * 60 * 60 * 24)
    _delta.age_samples.push(ageInDays)
  }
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
  return snapshot
}

export function peekDelta() {
  return _delta // for debugging only, don't mutate
}
