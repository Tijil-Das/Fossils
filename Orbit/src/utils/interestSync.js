// src/utils/interestSync.js

import { consumeDelta, hasMeaningfulData, consumeSocialDelta, hasSocialData } from './interestDelta'
import { getResolvedUserId } from './resourceLibrarySession'
import { CustomAuth } from './CustomAuth'
import { supabaseWithJwt } from './supabaseWithJwt'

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

      // Supabase RPC Stats Sync
      if (Object.keys(payload.resourceUpdates).length > 0) {
          try {
              let rpcCalls = 0;
              const session = await CustomAuth.getValidSession();
              const db = session ? supabaseWithJwt(session.access_token) : null;
              if (!db) {
                  console.warn('[Interest Sync] No valid session for Supabase RPC');
                  return { synced: false, error: 'No valid session' };
              }
              for (const [resourceId, stats] of Object.entries(payload.resourceUpdates)) {
                  if (stats.views !== 0 || stats.likes !== 0 || stats.dislikes !== 0) {
                      const { error: rpcErr } = await db.rpc('increment_resource_stats', {
                          p_resource_id: resourceId,
                          p_view_inc: stats.views || 0,
                          p_like_inc: stats.likes || 0,
                          p_dislike_inc: stats.dislikes || 0
                      });
                      if (rpcErr) console.warn(`[Interest Sync] Supabase RPC error for ${resourceId}:`, rpcErr);
                      else rpcCalls++;
                  }
              }
              console.log(`[Interest Sync] Supabase RPC stats incremented for ${rpcCalls} resources.`);
          } catch (e) {
              console.warn('[Interest Sync] Supabase RPC batch failed:', e);
          }
      }

      return { synced: true };
  } catch (err) {
      console.error('[Interest Sync] Turso sync error:', err);
      return { synced: false, error: err.message };
  }
}

export async function syncSocialGraph() {
  if (!hasSocialData()) return { skipped: true }

  const userId = await getResolvedUserId()
  const socialActions = consumeSocialDelta()

  try {
      console.log(`[Social Sync] Firing 4-minute batch to Main Process. Follows/Unfollows: ${Object.keys(socialActions).length}`);
      const res = await window.electron.invoke('social:sync-batch', { followerId: userId, actions: socialActions });
      if (!res.success) {
          console.warn('[Social Sync] Turso sync failed via IPC:', res.error);
          return { synced: false, error: res.error };
      }
      return { synced: true };
  } catch (err) {
      console.error('[Social Sync] Turso sync error:', err);
      return { synced: false, error: err.message };
  }
}
