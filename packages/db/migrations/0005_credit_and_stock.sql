-- 0005_credit_and_stock.sql  (CORE — applied to local SQLite AND cloud D1)
-- Credit sales (accounts receivable) + a per-salesperson stock permission.
--
--   orders.customer_phone = contact for credit customers
--   orders.is_credit      = 1 when sold on credit (paid down via order_payments)
--   users.can_stock       = admin-granted permission to receive/remove stock
--   order_payments        = append-only payments against a credit order
--
-- payment_method on a credit order stays NULL (not settled at sale); the actual
-- cash/transfer/pos movements are recorded as order_payments rows.

ALTER TABLE orders ADD COLUMN customer_phone TEXT;
ALTER TABLE orders ADD COLUMN is_credit INTEGER NOT NULL DEFAULT 0;

ALTER TABLE users ADD COLUMN can_stock INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS order_payments (
  id          TEXT PRIMARY KEY,
  location_id TEXT NOT NULL,
  order_id    TEXT NOT NULL,
  amount_kobo INTEGER NOT NULL,
  method      TEXT NOT NULL CHECK (method IN ('cash', 'transfer', 'pos')),
  user_id     TEXT NOT NULL,
  note        TEXT,
  created_at  TEXT NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders (id),
  FOREIGN KEY (user_id)  REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS idx_payments_order   ON order_payments (order_id);
CREATE INDEX IF NOT EXISTS idx_payments_created ON order_payments (created_at);
