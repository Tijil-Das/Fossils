-- Step 1: Add the new drive_id column
ALTER TABLE resources ADD COLUMN drive_id TEXT;

-- Step 2: Migrate existing data — extract ID from existing drive_url values
UPDATE resources
SET drive_id = (
  REGEXP_MATCH(drive_url, 'https://drive\.google\.com/file/d/([^/]+)/')
)[1]
WHERE drive_url IS NOT NULL AND drive_id IS NULL;

-- Step 3: Unique index on drive_id
CREATE UNIQUE INDEX idx_resources_drive_id ON resources (drive_id)
WHERE drive_id IS NOT NULL;

-- Step 4: Drop drive_url entirely
ALTER TABLE resources DROP COLUMN drive_url;
