-- D1 Migration: Add thumbnail_index to orbit-resources
--
-- Architecture:
--   orbit-resources D1:  id = UUID (TEXT),  thumbnail_index = INTEGER shard key
--   DB1, DB2, DB3, DB4, DB5:  each has a `thumbnails` table with id = INTEGER
--   thumbnail_index in orbit-resources == id in each shard's `thumbnails` table
--
-- Run once against the orbit-resources database:
--   wrangler d1 execute <orbit-resources-db-name> --remote \
--     --file=./d1_migrations/add_thumbnail_index_to_orbit_resources.sql
--
-- After running, existing rows will have thumbnail_index = NULL.
-- Those resources will be sentinelled automatically and cleared
-- once their thumbnail_index is populated via the Supabase -> D1 sync.

ALTER TABLE "orbit-resources" ADD COLUMN IF NOT EXISTS thumbnail_index INTEGER;
