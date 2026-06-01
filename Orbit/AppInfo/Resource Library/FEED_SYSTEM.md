# Resource Library Feed System

## Architecture Overview
The Resource Library operates on a hybrid "local-first" architecture. It pairs a centralized Cloud database (Turso/Supabase) with an ephemeral local SQLite cache (`session_feed.db`). 
To save on cloud costs and reduce latency, **all personalization (tag matching, category affinity, etc.) occurs locally on the client's device inside JavaScript**. The cloud simply maintains absolute metadata and a precomputed `global_score`.

## IPC Handlers
*   `feed:fetch-delta`: Reaches out to Turso to fetch resources modified since the last sync (`updated_at > lastSync`), using keyset pagination. It upserts the results into the local cache.
*   `feed:get-ranked-page`: Reads a window of raw rows from `session_feed.db` (initially ordered by `global_score`), applies JS-side personalization (adding `tagWeights`, `pubAffinity`), and returns a sorted page to the UI.
*   `feed:maybe-prefetch`: A non-blocking background trigger called by the UI when the user scrolls past 80% of the loaded feed. Respects a strict cooldown lock.
*   `feed:get-snapshot`: Returns the current cooldown status and local row count so the UI can decide whether to serve immediately from cache or wait for a fetch on mount.
*   `feed:mark-interacted`: Flags a resource in the local SQLite database as interacted (viewed, liked, downloaded) to permanently pin it against cache eviction.

## Local SQLite Schemas
**`session_feed.db`** (Volatile Local Cache)
*   `session_feed`: The primary local cache. Stores `id`, `tags` (comma-separated TEXT), `global_score`, `interacted` (Boolean INT), and standard metadata.
*   `sync_cursor`: A persistent single-row table storing `global_score` and `updated_at`. Ensures that if a delta fetch spans multiple pages, pagination survives an app restart mid-sync.

**`resource-cache.db`** (Persistent Metadata & Media Cache)
*   `resources`: Global metadata store for thumbnails and general resource data.
*   `feed_session_snapshot`: Persists `_lastSyncTimestamp` (the UNIX time of the last successful complete sync window).

## Relevant Constants (`values.cjs`)
*   `FEED_DELTA_LIMIT = 50`: The maximum number of rows fetched per Turso query.
*   `FEED_LOCAL_CACHE_CAP = 150000`: The hard limit for `session_feed` rows before the eviction reaper triggers.
*   `FEED_COOLDOWN_SECONDS = 9900`: (165 minutes). The strict minimum wait time between full delta sync cycles.

## Full Data Flow
1.  **Boot & Snapshot Check**: `ResourceLibrary.jsx` checks the snapshot. It immediately renders the local cache if data is present.
2.  **Bootstrap (Once)**: On a fresh install, `feed:fetch-delta` triggers `_bootstrapInterestsIfEmpty` to seamlessly pull the user's historic profile from Turso into `localStorage` before proceeding.
3.  **Delta Sync**: `_executeDeltaFetch` pulls remote updates. If updates exceed 50 rows, it caches the `sync_cursor` to continue seamlessly in the background.
4.  **Local Scoring**: The UI queries `feed:get-ranked-page`, passing in its local ephemeral `orbit_pending_interest_delta`. The backend JS engine adds these values dynamically to the `global_score`.
5.  **Prefetch**: At 80% scroll depth, `feed:maybe-prefetch` fires. It hits the cooldown lock or quietly resumes the next pagination page.

## Interest Sync Cycle
*   User actions (views, likes, dislikes) are routed to `interestDelta.js`, which maintains a running mathematical delta buffer in `localStorage`.
*   Incoming signals are hard-clamped `[-100, 100]` to prevent rogue scrolling sessions from destroying the math.
*   Every 40 minutes (via `interestSyncScheduler.js`), the delta buffer is passed to Turso and Supabase.
*   Turso executes `ON CONFLICT DO UPDATE SET weight = (weight * 0.9) + excluded.weight`. This acts as a natural leaky bucket, creating a mathematical limit (asymptote) to how large a tag weight can physically grow.
*   Concurrent double-uploads (e.g. interval overlapping with an app-close flush) are blocked by an `_isSyncing` guard.

## Known Limits & Boundaries
*   **Cache Cap**: 150,000 rows. When exceeded, lowest `global_score` rows are evicted. Interacted rows (`interacted = 1`) are immune.
*   **Cooldown**: 165 minutes. Delta fetches strictly refuse to run faster than this to preserve Turso quota.
*   **Read Limits**: The 165min cooldown and 50-row limit inherently throttle the app to a theoretical maximum of ~250 row reads per active day per user.
