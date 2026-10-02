-- 0003_can_approve.sql
-- Per-salesperson capability. When set (by the admin, via the Staff screen),
-- the salesperson may approve/release their own orders in one step instead of
-- leaving them pending for admin approval. Syncs like any other user field.
ALTER TABLE users ADD COLUMN can_approve INTEGER NOT NULL DEFAULT 0;
