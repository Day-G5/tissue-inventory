-- 0004_order_updated_at.sql
-- Orders become mutable across devices (raise -> release/cancel), so they need
-- an updated_at for last-write-wins replication in full-mirror sync.
ALTER TABLE orders ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
