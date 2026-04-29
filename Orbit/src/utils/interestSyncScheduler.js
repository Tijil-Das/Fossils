// src/utils/interestSyncScheduler.js

import { syncInterestProfile } from './interestSync'

const SYNC_INTERVAL_MS = 40 * 60 * 1000 // 40 minutes
let _timer = null
let _lastSyncAt = 0

export function startSyncScheduler() {
  if (_timer) return // already running
  _maybeSyncNow() // On-boot sync flush (fires immediately if meaningful data exists in localStorage)
  _timer = setInterval(_maybeSyncNow, SYNC_INTERVAL_MS)
}

export function stopSyncScheduler() {
  if (_timer) clearInterval(_timer)
  _timer = null
}

export async function flushSync() {
  // Call this when user leaves the library or app goes to background
  await _maybeSyncNow()
}

async function _maybeSyncNow() {
  try {
    const result = await syncInterestProfile()
    if (result && result.synced) _lastSyncAt = Date.now()
  } catch (err) {
    // Silent fail — delta was NOT consumed if upsert threw,
    // but it WAS consumed if it threw after consumeDelta().
    // Next cycle will sync fresh delta. Acceptable tradeoff.
    console.warn('Interest sync failed:', err)
  }
}
