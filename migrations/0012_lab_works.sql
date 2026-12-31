-- Shared request quotas use rate_limits from 0001_runtime_core.sql.
CREATE TABLE IF NOT EXISTS lab_works (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('scene', 'model', 'bundle')),
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  description TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  created_at TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 1 CHECK (published IN (0, 1))
);

CREATE INDEX IF NOT EXISTS lab_works_public_recent
  ON lab_works (created_at DESC, id DESC) WHERE published = 1;
