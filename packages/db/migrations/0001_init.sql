-- 0001_init.sql
-- Canonical schema for Tissue Inventory.
-- Shared by the local SQLite DB (desktop) and the cloud D1 DB (worker).
-- Design: transactions (sales, stock movements, audit) are APPEND-ONLY and
-- keyed by UUID, which makes cloud sync idempotent and conflict-free.
--
-- Conventions:
--   * IDs are UUIDv7 text (sortable, generated offline).
--   * Money is stored as INTEGER kobo (1 naira = 100 kobo) to avoid float errors.
--   * Timestamps are UTC ISO-8601 text.
--   * location_id exists from day one; v1 uses a single fixed location.

-- Staff / users. Admin-owned; synced DOWN to the shop for offline login.
CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  location_id TEXT NOT NULL,
  full_name   TEXT NOT NULL,
  username    TEXT NOT NULL UNIQUE,
  role        TEXT NOT NULL CHECK (role IN ('admin', 'salesperson')),
  pin_hash    TEXT NOT NULL,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- Product catalogue. Admin-owned; flows cloud -> shop.
CREATE TABLE IF NOT EXISTS products (
  id              TEXT PRIMARY KEY,
  location_id     TEXT NOT NULL,
  name            TEXT NOT NULL,
  category        TEXT,
  sku             TEXT,
  cost_price_kobo INTEGER NOT NULL DEFAULT 0,
  sell_price_kobo INTEGER NOT NULL DEFAULT 0,
  low_stock_level INTEGER NOT NULL DEFAULT 0,
  qty_on_hand     INTEGER NOT NULL DEFAULT 0,
  active          INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_name     ON products (name);
CREATE INDEX IF NOT EXISTS idx_products_category ON products (category);

-- Orders. An order is raised first (status 'pending'), its receipt is printed
-- for approval, then stock is released (status 'released') which is the sale.
-- Pending orders live only on the shop device; only released orders sync up.
CREATE TABLE IF NOT EXISTS orders (
  id             TEXT PRIMARY KEY,
  location_id    TEXT NOT NULL,
  order_no       TEXT NOT NULL,
  customer_name  TEXT,
  user_id        TEXT NOT NULL,          -- who raised the order
  status         TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'released', 'cancelled')),
  total_kobo     INTEGER NOT NULL,
  payment_method TEXT CHECK (payment_method IN ('cash', 'transfer', 'pos')),
  note           TEXT,
  created_at     TEXT NOT NULL,
  released_at    TEXT,                   -- when stock was released (the sale time)
  released_by    TEXT,                   -- who approved/released
  FOREIGN KEY (user_id) REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at);
CREATE INDEX IF NOT EXISTS idx_orders_released_at ON orders (released_at);
CREATE INDEX IF NOT EXISTS idx_orders_status     ON orders (status);
CREATE INDEX IF NOT EXISTS idx_orders_user       ON orders (user_id);

-- Order line items. unit_price snapshotted when the order is raised.
CREATE TABLE IF NOT EXISTS order_items (
  id              TEXT PRIMARY KEY,
  order_id        TEXT NOT NULL,
  product_id      TEXT NOT NULL,
  qty             INTEGER NOT NULL,
  unit_price_kobo INTEGER NOT NULL,
  line_total_kobo INTEGER NOT NULL,
  FOREIGN KEY (order_id)   REFERENCES orders (id),
  FOREIGN KEY (product_id) REFERENCES products (id)
);
CREATE INDEX IF NOT EXISTS idx_order_items_order   ON order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items (product_id);

-- Stock movements: APPEND-ONLY event log. The heart of inventory tracking.
--   type 'in'   -> stock received       (qty_delta > 0)
--   type 'out'  -> non-sale removal      (qty_delta < 0, reason required)
--   type 'sale' -> released via an order (qty_delta < 0, order_id set)
CREATE TABLE IF NOT EXISTS stock_movements (
  id             TEXT PRIMARY KEY,
  location_id    TEXT NOT NULL,
  product_id     TEXT NOT NULL,
  type           TEXT NOT NULL CHECK (type IN ('in', 'out', 'sale')),
  qty_delta      INTEGER NOT NULL,
  unit_cost_kobo INTEGER,
  reason         TEXT,
  order_id       TEXT,
  user_id        TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  FOREIGN KEY (product_id) REFERENCES products (id),
  FOREIGN KEY (user_id)    REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS idx_movements_product    ON stock_movements (product_id);
CREATE INDEX IF NOT EXISTS idx_movements_created_at ON stock_movements (created_at);
CREATE INDEX IF NOT EXISTS idx_movements_type       ON stock_movements (type);

-- Audit log: key actions, for accountability (append-only).
CREATE TABLE IF NOT EXISTS audit_log (
  id          TEXT PRIMARY KEY,
  location_id TEXT NOT NULL,
  user_id     TEXT,
  action      TEXT NOT NULL,
  entity      TEXT,
  detail      TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_log (created_at);
