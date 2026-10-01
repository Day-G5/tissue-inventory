-- 0001_sync.sql  (LOCAL / desktop only — never applied to the cloud D1)
-- Bookkeeping for the offline-first sync loop.

-- Outbox: append-only events waiting to be pushed to the cloud.
-- `id` matches the source record's UUID so re-pushing is idempotent.
CREATE TABLE IF NOT EXISTS sync_outbox (
  id         TEXT PRIMARY KEY,
  entity     TEXT NOT NULL CHECK (entity IN ('sale', 'sale_item', 'stock_movement', 'audit')),
  payload    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_outbox_created_at ON sync_outbox (created_at);

-- Key/value store for sync watermarks, device token, etc.
CREATE TABLE IF NOT EXISTS sync_state (
  key   TEXT PRIMARY KEY,
  value TEXT
);
