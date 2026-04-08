// src/utils/interestSync.js

import db from '../dbClient'
import { consumeDelta, hasMeaningfulData } from './interestDelta'
import { getResolvedUserId } from './resourceLibrarySession'

const MAX_TAG_KEYS = 150
const MAX_PUB_KEYS = 100
const EVICT_TO_TAG = 120
const EVICT_TO_PUB = 80

// ── Helpers ──────────────────────────────────────────────────────────────────

function evictLowest(obj, maxKeys, evictTo) {
  const keys = Object.keys(obj)
  if (keys.length <= maxKeys) return obj
  const sorted = keys.sort((a, b) => obj[a] - obj[b]) // ascending, lowest first
  const toRemove = sorted.slice(0, keys.length - evictTo)
  const result = { ...obj }
  for (const k of toRemove) delete result[k]
  return result
}

function deriveQualityPref(ratingSamples, existingPref) {
  if (!ratingSamples.length) return existingPref
  const avg = ratingSamples.reduce((a, b) => a + b, 0) / ratingSamples.length
  // Normalize: ratings are 1–5, map to 0–1
  const normalized = (avg - 1) / 4
  // Blend with existing (80% existing, 20% new session) to avoid wild swings
  return existingPref * 0.8 + normalized * 0.2
}

function deriveFreshnessPref(ageSamples, existingPref) {
  if (!ageSamples.length) return existingPref
  const avgAge = ageSamples.reduce((a, b) => a + b, 0) / ageSamples.length
  // Younger content → higher freshness pref. Cap at 365 days.
  const normalized = 1 - Math.min(avgAge, 365) / 365
  return existingPref * 0.8 + normalized * 0.2
}

function deriveEngagementDepth(views, downloads, existingDepth) {
  if (views === 0) return existingDepth
  const ratio = Math.min(downloads / views, 1)
  return existingDepth * 0.8 + ratio * 0.2
}

function deriveSessionType(views, downloads, existingType) {
  // Targeted searcher: low views, high download rate
  // Browser: high views, low download rate
  if (views === 0) return existingType
  return (downloads / views) > 0.4 ? 'searcher' : 'browser'
}

function mergeWeights(existing, incoming) {
  const merged = { ...existing }
  for (const [k, v] of Object.entries(incoming)) {
    merged[k] = (merged[k] || 0) + v
  }
  return merged
}

// ── Main sync function ────────────────────────────────────────────────────────

export async function syncInterestProfile() {
  if (!hasMeaningfulData()) return { skipped: true }

  const userId = await getResolvedUserId()
  const delta = consumeDelta() // resets local delta immediately

  // 1. Fetch existing profile from D1
  const row = await db.prepare(`SELECT * FROM user_interest_profile WHERE user_id = ?`)
    .bind(userId)
    .first();

  const existingTagWeights = row ? JSON.parse(row.tag_weights) : {}
  const existingPubAffinity = row ? JSON.parse(row.pub_affinity) : {}
  const existingQuality = row ? row.pref_quality : 0.0
  const existingFreshness = row ? row.pref_freshness : 0.5
  const existingDepth = row ? row.engagement_depth : 0.5
  const existingSessionType = row ? row.session_type : 'browser'

  // 2. Merge and derive
  let newTagWeights = mergeWeights(existingTagWeights, delta.tag_weights)
  let newPubAffinity = mergeWeights(existingPubAffinity, delta.pub_affinity)

  // 3. Enforce 40KB cap via eviction
  newTagWeights = evictLowest(newTagWeights, MAX_TAG_KEYS, EVICT_TO_TAG)
  newPubAffinity = evictLowest(newPubAffinity, MAX_PUB_KEYS, EVICT_TO_PUB)

  const newQuality = deriveQualityPref(delta.rating_samples, existingQuality)
  const newFreshness = deriveFreshnessPref(delta.age_samples, existingFreshness)
  const newDepth = deriveEngagementDepth(delta.views, delta.downloads, existingDepth)
  const newSessionType = deriveSessionType(delta.views, delta.downloads, existingSessionType)

  // 4. Upsert into user_interest_profile
  await db.prepare(`
    INSERT INTO user_interest_profile
      (user_id, tag_weights, pub_affinity, pref_quality, pref_freshness,
       engagement_depth, session_type, last_synced_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, unixepoch(), unixepoch())
    ON CONFLICT(user_id) DO UPDATE SET
      tag_weights      = excluded.tag_weights,
      pub_affinity     = excluded.pub_affinity,
      pref_quality     = excluded.pref_quality,
      pref_freshness   = excluded.pref_freshness,
      engagement_depth = excluded.engagement_depth,
      session_type     = excluded.session_type,
      last_synced_at   = unixepoch(),
      updated_at       = unixepoch()
  `).bind(
    userId,
    JSON.stringify(newTagWeights),
    JSON.stringify(newPubAffinity),
    newQuality,
    newFreshness,
    newDepth,
    newSessionType,
  ).run();

  // 5. Automatically sync flattened tag weights to tag_user_index
  const tagEntries = Object.entries(newTagWeights);
  if (tagEntries.length > 0) {
    try {
      if (typeof db.batch === 'function') {
        const statements = tagEntries.map(([tag, weight]) => {
          return db.prepare(`INSERT OR REPLACE INTO tag_user_index (user_id, tag, weight) VALUES (?, ?, ?)`)
                   .bind(userId, tag, weight);
        });
        await db.batch(statements);
      } else {
        // Fallback if dbClient wrapper doesn't support batch
        for (const [tag, weight] of tagEntries) {
          await db.prepare(`INSERT OR REPLACE INTO tag_user_index (user_id, tag, weight) VALUES (?, ?, ?)`)
                  .bind(userId, tag, weight).run();
        }
      }
    } catch (tagErr) {
      console.error('[Interest Sync] Failed to sync tag_user_index:', tagErr);
    }
  }

  return { synced: true }
}
