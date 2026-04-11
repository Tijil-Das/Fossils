-- ============================================================================
-- D1 Migration: user_feed table redesign
-- Database: orbit-resources (ID: 487da26c-948c-43d1-85c9-7f46bef71c06)
--
-- BEFORE: One row per resource per user (N rows per user).
-- AFTER:  One row per user — a single JSON blob of up to 200 ordered resource UUIDs.
--
-- HOW TO APPLY:
--   Option A (Wrangler CLI):
--     wrangler d1 execute orbit-resources --file=./d1_user_feed_migration.sql
--
--   Option B (Cloudflare API):
--     POST https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/d1/database/{DB_ID}/query
--     Body: { "sql": "<paste each statement separately>" }
-- ============================================================================

-- Step 1: Archive the old table (safe — does not destroy data immediately)
ALTER TABLE user_feed RENAME TO user_feed_legacy;

-- Step 2: Create the new single-blob table
CREATE TABLE user_feed (
    user_id      TEXT PRIMARY KEY,
    resource_ids TEXT NOT NULL DEFAULT '[]', -- JSON array of up to 200 resource UUIDs, ordered by rank (index 0 = highest rank)
    updated_at   INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Step 3: Index on user_id (PRIMARY KEY already creates this, but explicit for clarity)
CREATE INDEX IF NOT EXISTS idx_user_feed_user_id ON user_feed(user_id);

-- Step 4 (OPTIONAL): Migrate existing data from the legacy table.
-- This collapses N rows per user into a single JSON array, ordered by rank ASC.
-- Run this if you want to preserve existing feed data.
--
-- NOTE: SQLite's json_group_array() is available in D1.
--
INSERT OR REPLACE INTO user_feed (user_id, resource_ids, updated_at)
SELECT
    user_id,
    json_group_array(resource_id ORDER BY rank ASC) AS resource_ids,
    unixepoch()
FROM (
    SELECT user_id, resource_id, rank
    FROM user_feed_legacy
    ORDER BY rank ASC
)
GROUP BY user_id;

-- Step 5 (CLEANUP — run after verifying the migration above):
-- DROP TABLE user_feed_legacy;
