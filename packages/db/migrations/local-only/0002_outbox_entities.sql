-- 0002_outbox_entities.sql  (LOCAL / desktop only)
-- Rebuild sync_outbox to DROP the stale entity CHECK, which only allowed
-- ('sale','sale_item','stock_movement','audit') and rejected the current
-- entities ('user','product','order','order_item'). This broke releasing an
-- order (it enqueues 'order'/'order_item') and receiving stock with a cost
-- (enqueues 'product'). sync_outbox is a leaf table (no FKs), so a plain
-- rebuild is safe; queued rows are carried over.

CREATE TABLE IF NOT EXISTS sync_outbox_new (
  id         TEXT PRIMARY KEY,
  entity     TEXT NOT NULL,
  payload    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);
INSERT OR IGNORE INTO sync_outbox_new (id, entity, payload, created_at, attempts, last_error)
  SELECT id, entity, payload, created_at, attempts, last_error FROM sync_outbox;
DROP TABLE sync_outbox;
ALTER TABLE sync_outbox_new RENAME TO sync_outbox;
CREATE INDEX IF NOT EXISTS idx_outbox_created_at ON sync_outbox (created_at);
