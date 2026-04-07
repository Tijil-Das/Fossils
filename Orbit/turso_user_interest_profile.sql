CREATE TABLE IF NOT EXISTS user_interest_profile (
  user_id          TEXT PRIMARY KEY,
  tag_weights      TEXT NOT NULL DEFAULT '{}',
  pub_affinity     TEXT NOT NULL DEFAULT '{}',
  pref_quality     REAL NOT NULL DEFAULT 0.0,
  pref_freshness   REAL NOT NULL DEFAULT 0.5,
  engagement_depth REAL NOT NULL DEFAULT 0.5,
  session_type     TEXT NOT NULL DEFAULT 'browser',
  last_synced_at   INTEGER NOT NULL DEFAULT 0,
  updated_at       INTEGER NOT NULL DEFAULT 0
);
