-- Supabase Migration: Fix thumbnail_index identity sequence + backfill NULLs
--
-- thumbnail_index ALREADY EXISTS as a GENERATED ALWAYS AS IDENTITY column.
-- We only need to:
--   1. Raise the sequence MAXVALUE to 60 crore (600,000,000)
--   2. Backfill any existing rows that still have NULL (published before the column existed)
--
-- Sharding rule: dbIndex = Math.floor((id - 1) / 12000) + 1
-- Each shard DB holds 12,000 thumbnails. Add DB6, DB7, ... as the library grows.
-- 60 crore max supports up to 50,000 shard databases.

-- 1. Raise the maxvalue of the underlying identity sequence
DO $$
DECLARE
    seq_name text;
BEGIN
    seq_name := pg_get_serial_sequence('public.resources', 'thumbnail_index');
    EXECUTE format('ALTER SEQUENCE %s MAXVALUE 600000000', seq_name);
    RAISE NOTICE 'Updated sequence % maxvalue to 600000000', seq_name;
END $$;

-- 2. Backfill rows that have NULL thumbnail_index
--    GENERATED ALWAYS identity columns only accept DEFAULT in UPDATE statements.
UPDATE public.resources
SET    thumbnail_index = DEFAULT
WHERE  thumbnail_index IS NULL;
