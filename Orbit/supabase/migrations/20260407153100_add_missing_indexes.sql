-- Fetching all resources by a specific publisher (publisher profile page)
CREATE INDEX IF NOT EXISTS idx_resources_publisher_id ON resources(publisher_id);

-- Sorting resources by newest globally (browse/explore feed)
CREATE INDEX IF NOT EXISTS idx_resources_created_at ON resources(created_at DESC);

-- Fetching publisher_profile by publisher_id (public profile lookups)
-- Note: publisher_id is the primary key for publisher_profile, so it already has an implicit unique index.
-- However, creating it explicitly if needed (PostgreSQL handles PK index automatically).
-- We'll add it safely using IF NOT EXISTS anyway, though it might be redundant.
CREATE INDEX IF NOT EXISTS idx_publisher_profile_publisher_id ON publisher_profile(publisher_id);

-- GIN index on tags for tag-based scoring and filtering (add now before resource_events grows further)
CREATE INDEX IF NOT EXISTS idx_resources_tags ON resources USING GIN(tags);
