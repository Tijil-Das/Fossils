// src/utils/interestSyncScheduler.js

import { syncInterestProfile, syncSocialGraph } from './interestSync'

const SYNC_INTERVAL_MS = 40 * 60 * 1000 // 40 minutes
const SOCIAL_SYNC_INTERVAL_MS = 4 * 60 * 1000 // 4 minutes

let _timer = null
let _socialTimer = null
let _lastSyncAt = 0
let _lastSocialSyncAt = 0
let _isSyncing = false

export function startSyncScheduler() {
  if (_timer) return // already running
  _maybeSyncNow() // On-boot sync flush (fires immediately if meaningful data exists in localStorage)
  _maybeSyncSocialNow() // On-boot social flush

  _timer = setInterval(_maybeSyncNow, SYNC_INTERVAL_MS)
  _socialTimer = setInterval(_maybeSyncSocialNow, SOCIAL_SYNC_INTERVAL_MS)

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', flushSync)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushSync()
    })
  }
}

export function stopSyncScheduler() {
  if (_timer) clearInterval(_timer)
  if (_socialTimer) clearInterval(_socialTimer)
  _timer = null
  _socialTimer = null
}

export async function flushSync() {
  // Call this when user leaves the library or app goes to background
  await _maybeSyncNow()
  await _maybeSyncSocialNow()
}

async function _maybeSyncNow() {
  if (_isSyncing) return
  _isSyncing = true
  try {
    const result = await syncInterestProfile()
    if (result && result.synced) _lastSyncAt = Date.now()
  } catch (err) {
    // Silent fail — delta was NOT consumed if upsert threw,
    // but it WAS consumed if it threw after consumeDelta().
    // Next cycle will sync fresh delta. Acceptable tradeoff.
    console.warn('Interest sync failed:', err)
  } finally {
    _isSyncing = false
  }
}

async function _maybeSyncSocialNow() {
  try {
    const result = await syncSocialGraph()
    if (result && result.synced) _lastSocialSyncAt = Date.now()
  } catch (err) {
    console.warn('Social sync failed:', err)
  }
}
