// src/utils/interestSync.js

import { consumeDelta, hasMeaningfulData } from './interestDelta'
import { getResolvedUserId } from './resourceLibrarySession'

export async function syncInterestProfile() {
  if (!hasMeaningfulData()) return { skipped: true }

  const userId = await getResolvedUserId()
  const delta = consumeDelta() // resets local delta immediately

  // Prepare payload for Turso sync IPC
  const payload = {
      userId,
      tagWeights: delta.tag_weights || {},
      pubAffinity: delta.pub_affinity || {},
      categories: delta.category_weights || {},
      resourceUpdates: delta.resource_updates || {}
  }

  try {
      console.log(`[Interest Sync] Firing 30-second batch to Main Process. Tags: ${Object.keys(payload.tagWeights).length}, Pubs: ${Object.keys(payload.pubAffinity).length}`);
      const res = await window.electron.invoke('feed:sync-interests', payload);
      if (!res.success) {
          console.warn('[Interest Sync] Turso sync failed via IPC:', res.error);
          return { synced: false, error: res.error };
      }
      return { synced: true };
  } catch (err) {
      console.error('[Interest Sync] Turso sync error:', err);
      return { synced: false, error: err.message };
  }
}
