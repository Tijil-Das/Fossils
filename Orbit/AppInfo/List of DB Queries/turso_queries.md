# Turso Database Queries Index

This document catalogs every Turso (libSQL) database query used in the Orbit application stack, segregated by the logical database context defined inside the vault configuration.

---

## 1. Directory Database (`turso_users`)

Used for the social settings directories, user discover grids, and publisher detail cards.

### `publisher:browse` (Browse All Publishers)
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Purpose:** Loading the top active publishers to populate the Resource Library onboarding forms.
- **Query:**
  ```sql
  SELECT publisher_id, name, short_code FROM publishers ORDER BY publisher_id ASC LIMIT 50
  ```

### `publisher:search` (Smart Search Publishers — UID Leg)
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Purpose:** 12-read index-leg B-tree search to suggest UID matches around a specific short_code.
- **Query:**
  ```sql
  SELECT publisher_id, name, short_code FROM (
      SELECT * FROM (
          SELECT publisher_id, name, short_code
          FROM publishers WHERE short_code >= ?
          ORDER BY short_code ASC LIMIT 12
      )
      UNION ALL
      SELECT * FROM (
          SELECT publisher_id, name, short_code
          FROM publishers WHERE short_code < ?
          ORDER BY short_code DESC LIMIT 12
      )
  )
  ORDER BY ABS(CAST(short_code AS INTEGER) - CAST(? AS INTEGER)) ASC
  LIMIT 12
  ```

### `publisher:search` (FTS Publishers)
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Purpose:** Fuzzy name matching via trigram-based Full-Text Search.
- **Query:**
  ```sql
  SELECT publisher_id, name, short_code
  FROM publishers_fts
  WHERE publishers_fts MATCH ?
  ORDER BY rank
  LIMIT 12
  ```

### `user:browse` (Browse User Directory)
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Purpose:** Fetching directories to populate the "Find Friends" social settings grid.
- **Query:**
  ```sql
  SELECT id, name, short_code FROM profiles ORDER BY id ASC LIMIT 50
  ```

### `user:search` (Smart Search Users — UID Leg)
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Purpose:** B-Tree Bidirectional Short Code lookups for specific user numeric IDs.
- **Query:**
  ```sql
  SELECT id, name, short_code FROM (
      SELECT * FROM (
          SELECT id, name, short_code
          FROM profiles WHERE short_code >= ?
          ORDER BY short_code ASC LIMIT 12
      )
      UNION ALL
      SELECT * FROM (
          SELECT id, name, short_code
          FROM profiles WHERE short_code < ?
          ORDER BY short_code DESC LIMIT 12
      )
  )
  ORDER BY ABS(CAST(short_code AS INTEGER) - CAST(? AS INTEGER)) ASC
  LIMIT 12
  ```

### `user:search` (FTS Users)
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Purpose:** Smart fuzzy Full-Text searching of user profiles.
- **Query:**
  ```sql
  SELECT id, name, short_code
  FROM profiles_fts
  WHERE profiles_fts MATCH ?
  ORDER BY rank
  LIMIT 12
  ```

---

## 2. Resource Discovery Feed Database (`turso_feed`)

Serves cold-start lists, category affinities, interest synchronizations, and tailored personalized discovery feeds.

### `feed:fetch-page` (Page 1 Cold Start Feed)
- **File:** [feedEngine.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/feedEngine.cjs)
- **Purpose:** Highly-optimized query selecting specific column bounds with recent date filters.
- **Query:**
  ```sql
  SELECT * FROM (
      SELECT
          r.id, r.title, r.description, r.category,
          r.publisher_id, r.drive_id, r.tags,
          r.likes, r.dislikes, r.views, r.created_at,
          (COALESCE(tc.trending_score, 0) * (1.0 + (CAST(COALESCE(r.likes, 0) AS REAL) - COALESCE(r.dislikes, 0)) / (COALESCE(r.likes, 0) + COALESCE(r.dislikes, 0) + 10)) / (LOG10(ABS(JULIANDAY('now') - JULIANDAY(r.created_at)) + 1.1) * 2.3025)) as final_score
      FROM resources r
      LEFT JOIN trending_cache tc ON r.id = tc.resource_id
      WHERE r.created_at >= date('now', '-' || ? || ' days')
  ) scored_results
  WHERE (
      ? IS NULL 
      OR (final_score < ?) 
      OR (final_score = ? AND created_at < ?)
  )
  ORDER BY final_score DESC, created_at DESC
  LIMIT 50;
  ```

### `feed:fetch-page` (Page 1 Personalized Feed)
- **File:** [feedEngine.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/feedEngine.cjs)
- **Purpose:** Returns resources weighted on specific tag interests, followed authors, and categories.
- **Query:**
  ```sql
  WITH 
  mem_tags(tag, weight) AS (
      VALUES (?, ?) [, (?, ?)...]
  ),
  mem_follows(pub_id) AS (
      VALUES (?) [, (?)...]
  ),
  mem_categories(cat, score) AS (
      VALUES (?, ?) [, (?, ?)...]
  )

  SELECT * FROM (
      SELECT 
          r.id, r.title, r.description, r.category,
          r.publisher_id, r.drive_id, r.tags,
          r.likes, r.dislikes, r.views, r.created_at,
          (
              (
                  (COALESCE(tag_scores.total_weight, 0) + COALESCE(cat_prefs.score, 0)) 
                  * CASE WHEN f.pub_id IS NOT NULL THEN 1.5 ELSE 1.0 END
              ) 
              * (1.0 + (COALESCE(tc.trending_score, 0) * 0.1)) 
              * (1.0 + (CAST(COALESCE(r.likes, 0) AS REAL) - COALESCE(r.dislikes, 0)) / (COALESCE(r.likes, 0) + COALESCE(r.dislikes, 0) + 10))
              / (LOG10(ABS(JULIANDAY('now') - JULIANDAY(r.created_at)) + 1.1) * 2.3025) 
          ) as final_score
      FROM resources r
      INNER JOIN (
          SELECT resource_id, SUM(weight) as total_weight
          FROM resource_tags
          JOIN mem_tags ON resource_tags.tag = mem_tags.tag
          GROUP BY resource_id
      ) tag_scores ON r.id = tag_scores.resource_id
      LEFT JOIN mem_categories cat_prefs ON r.category = cat_prefs.cat
      LEFT JOIN mem_follows f ON r.publisher_id = f.pub_id
      LEFT JOIN trending_cache tc ON r.id = tc.resource_id
      WHERE r.created_at >= date('now', '-' || ? || ' days')
  ) scored_results
  WHERE (
      ? IS NULL 
      OR (final_score < ?) 
      OR (final_score = ? AND created_at < ?)
  )
  ORDER BY final_score DESC, created_at DESC
  LIMIT 50;
  ```

### `feed:fetch-page` (Personalized Fill Leg)
- **File:** [feedEngine.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/feedEngine.cjs)
- **Purpose:** Fills empty slots with trending content while using an index-efficient `LEFT JOIN ... IS NULL` pattern to exclude already matching items.
- **Query:**
  ```sql
  SELECT * FROM (
      SELECT
          r.id, r.title, r.description, r.category,
          r.publisher_id, r.drive_id, r.tags,
          r.likes, r.dislikes, r.views, r.created_at,
          (COALESCE(tc.trending_score, 0) / (LOG10(ABS(JULIANDAY('now') - JULIANDAY(r.created_at)) + 1.1) * 2.3025)) as final_score
      FROM resources r
      LEFT JOIN trending_cache tc ON r.id = tc.resource_id
      LEFT JOIN (
          SELECT DISTINCT resource_id FROM resource_tags WHERE tag IN (${tagPlaceholders})
      ) already_shown ON r.id = already_shown.resource_id
      WHERE already_shown.resource_id IS NULL
      AND r.created_at >= date('now', '-' || ? || ' days')
  ) scored_results
  WHERE (
      ? IS NULL 
      OR (final_score < ?) 
      OR (final_score = ? AND created_at < ?)
  )
  ORDER BY final_score DESC, created_at DESC
  LIMIT ?;
  ```

### `resources:fetch-by-ids`
- **File:** [feedEngine.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/feedEngine.cjs)
- **Purpose:** High-performance narrow batch lookup for target resources.
- **Query:**
  ```sql
  SELECT id, title, description, category, publisher_id, drive_id, tags, likes, dislikes, views, created_at FROM resources WHERE id IN (?, ?, ...)
  ```

### `_refreshStaleStats` (Stats Fetch)
- **File:** [feedEngine.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/feedEngine.cjs)
- **Purpose:** Non-blocking stats refetch triggered for stale cache items.
- **Query:**
  ```sql
  SELECT id, likes, dislikes, views FROM resources WHERE id IN (?, ?, ...)
  ```

### `feed:fetch-page` Interest Snapshot Fetch
- **File:** [feedEngine.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/feedEngine.cjs)
- **Purpose:** Pulls an interest snapshot (weights, follows, category preferences) on page 1 fetch.
- **Query:**
  ```sql
  SELECT 'interest' as type, tag, weight, NULL as category, NULL as publisher_id 
  FROM user_interests 
  WHERE user_id = ? 
  ORDER BY weight DESC LIMIT 50

  UNION ALL

  SELECT 'follow' as type, NULL, NULL, NULL, publisher_id 
  FROM user_follows 
  WHERE user_id = ? LIMIT 500

  UNION ALL

  SELECT 'category' as type, NULL, NULL, category, score 
  FROM category_preferences 
  WHERE user_id = ? LIMIT 50;
  ```

### `feed:sync-interests` Batch Synchronization
- **File:** [feedEngine.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/feedEngine.cjs)
- **Purpose:** Performs a high-performance batch upload of tag weights, follows, categories, and resource updates.
- **Queries:**
  ```sql
  -- 1. Tag Weights Upsert
  INSERT INTO user_interests (user_id, tag, weight) 
  VALUES (?, ?, ?) 
  ON CONFLICT(user_id, tag) 
  DO UPDATE SET weight = (user_interests.weight * 0.9) + excluded.weight;

  -- 2. Publisher Follows Upsert
  INSERT INTO user_follows (user_id, publisher_id) 
  VALUES (?, ?) 
  ON CONFLICT(user_id, publisher_id) DO NOTHING;

  -- 3. Category Score Upsert
  INSERT INTO category_preferences (user_id, category, score) 
  VALUES (?, ?, ?) 
  ON CONFLICT(user_id, category) 
  DO UPDATE SET score = (category_preferences.score * 0.9) + excluded.score;

  -- 4. Resource Analytics Stats Increment
  UPDATE resources 
  SET views = COALESCE(views, 0) + ?, 
      likes = COALESCE(likes, 0) + ?, 
      dislikes = COALESCE(dislikes, 0) + ? 
  WHERE id = ?;

  -- 5. Limit Tag Count LRU Clean Up
  DELETE FROM user_interests 
  WHERE user_id = ? 
  AND tag NOT IN (
      SELECT tag FROM user_interests 
      WHERE user_id = ? 
      ORDER BY weight DESC 
      LIMIT 50
  );
  ```

### `feed:get-raw-profile` Metrics Fetch
- **File:** [feedEngine.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/feedEngine.cjs)
- **Purpose:** Fetches raw preference and engagement metrics for profile telemetry.
- **Query:**
  ```sql
  SELECT 'interest' as type, tag as key, weight as val FROM user_interests WHERE user_id = ?
  UNION ALL
  SELECT 'category' as type, category as key, score as val FROM category_preferences WHERE user_id = ?
  UNION ALL
  SELECT 'follow' as type, publisher_id as key, 1.0 as val FROM user_follows WHERE user_id = ?
  ```

---

## 3. Profile Avatar Pictures Database (`turso_dp`)

Stores raw high-resolution user display pictures.

### ensureTable (Picture Schema Migration)
- **File:** [profilePictureManager.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/profilePictureManager.cjs)
- **Query:**
  ```sql
  CREATE TABLE IF NOT EXISTS profile_pictures (
      user_id    TEXT  PRIMARY KEY NOT NULL,
      image_data BLOB  NOT NULL
  )
  ```

### `get-publisher-photos` (Batch Photo Download)
- **File:** [userDpFetcher.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/userDpFetcher.cjs)
- **Query:**
  ```sql
  SELECT user_id, image_data FROM profile_pictures WHERE user_id IN (?, ?, ...)
  ```

### `get-profile-picture` (Fetch Single Avatar)
- **File:** [profilePictureManager.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/profilePictureManager.cjs)
- **Query:**
  ```sql
  SELECT image_data FROM profile_pictures WHERE user_id = ? LIMIT 1
  ```

### `save-profile-picture` (Upload Avatar Picture)
- **File:** [profilePictureManager.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/profilePictureManager.cjs)
- **Query:**
  ```sql
  INSERT OR REPLACE INTO profile_pictures (user_id, image_data) VALUES (?, ?)
  ```

---

## 4. Book Thumbnail Covers Database (`turso_thumbnails`)

Manages public and custom book cover pictures.

### ensureTable (Thumbnails Schema Migration)
- **File:** [thumbnailManager.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/thumbnailManager.cjs)
- **Query:**
  ```sql
  CREATE TABLE IF NOT EXISTS thumbnails (
      id   INTEGER PRIMARY KEY,
      data BLOB    NOT NULL
  )
  ```

### `get-resource-thumbnails` (Batch Thumbnail Fetch)
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Query:**
  ```sql
  SELECT id, data FROM thumbnails WHERE id IN (?, ?, ...)
  ```

### Upload Thumbnail Image
- **File:** [thumbnailManager.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/thumbnailManager.cjs)
- **Query:**
  ```sql
  INSERT OR REPLACE INTO thumbnails (id, data) VALUES (?, ?)
  ```

### Delete Thumbnail Image
- **File:** [thumbnailManager.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/thumbnailManager.cjs)
- **Query:**
  ```sql
  DELETE FROM thumbnails WHERE id = ?
  ```

---

## 5. Peer-to-Peer Device Targets Database (`turso_devices`)

Manages Nostr signaling targets to resolve multiple devices registered under single user accounts.

### checkConflict / resolveConflict (Conflict Resolution)
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Queries:**
  ```sql
  -- Check Device Conflict
  SELECT device_id FROM devices WHERE user_id = ?;

  -- Resolve Device Conflict: Step 1 (Prune old user associations)
  DELETE FROM devices WHERE user_id = ?;

  -- Resolve Device Conflict: Step 2 (Register new device)
  INSERT OR REPLACE INTO devices (user_id, device_id) VALUES (?, ?);
  ```

### `get-user-devices`
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Query:**
  ```sql
  SELECT device_id FROM devices WHERE user_id = ?
  ```

### `get-devices-for-users`
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Query:**
  ```sql
  SELECT user_id, device_id FROM devices WHERE user_id IN (?, ?, ...)
  ```

### `set-current-user` / register device
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Query:**
  ```sql
  INSERT OR REPLACE INTO devices (user_id, device_id) VALUES (?, ?)
  ```

### `clear-session` / remove device
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Query:**
  ```sql
  DELETE FROM devices WHERE device_id = ?
  ```

---

## 6. Follow Notification Relaying Database (`turso_followers`)

Resolves follower metrics and follower target IDs to relay live Nostr publication notifications, and handles batch follow syncs.

### `publish-resource` Follower Resolvers
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Queries:**
  ```sql
  -- Get follower count
  SELECT count FROM follower_count WHERE following_id = ?;
  
  -- Get all follower IDs
  SELECT follower_id FROM follows WHERE following_id = ?;
  ```

### `social:sync-batch` Follows Synchronization
- **File:** [feedEngine.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/feedEngine.cjs)
- **Queries:**
  ```sql
  -- Add connection / follow
  INSERT INTO follows (follower_id, following_id) VALUES (?, ?) ON CONFLICT DO NOTHING;

  -- Remove connection / unfollow
  DELETE FROM follows WHERE follower_id = ? AND following_id = ?;
  ```
