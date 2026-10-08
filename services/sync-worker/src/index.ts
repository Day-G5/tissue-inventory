import { Hono } from "hono";
import { cors } from "hono/cors";
import { sign } from "hono/jwt";
import { jwt } from "hono/jwt";
import {
  PushRequestSchema,
  LoginRequestSchema,
  verifyPassword,
  buildReport,
  salesOrders,
  topProducts,
  isValidReportId,
  type PushResponse,
  type PullResponse,
  type SyncEvent,
  type QueryFn,
} from "@tissue/shared";

type Bindings = {
  DB: D1Database;
  JWT_SECRET: string;
  SYNC_DEVICE_TOKEN: string;
  ENVIRONMENT: string;
};

const app = new Hono<{ Bindings: Bindings }>();

app.use("*", cors({ origin: "*", allowHeaders: ["Content-Type", "Authorization"] }));

app.get("/health", (c) => c.json({ ok: true, service: "tissue-sync-worker" }));

// ---------------------------------------------------------------------------
// Auth (admin dashboard) — verify credentials, issue a short-lived JWT.
// ---------------------------------------------------------------------------
app.post("/auth/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = LoginRequestSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid_request" }, 400);

  const row = await c.env.DB.prepare(
    "SELECT * FROM users WHERE username = ? AND active = 1 LIMIT 1",
  )
    .bind(parsed.data.username)
    .first<Record<string, unknown>>();

  if (!row || row.role !== "admin") return c.json({ error: "invalid_credentials" }, 401);

  const ok = await verifyPassword(parsed.data.password, String(row.pin_hash));
  if (!ok) return c.json({ error: "invalid_credentials" }, 401);

  const token = await sign(
    { sub: String(row.id), role: String(row.role), exp: Math.floor(Date.now() / 1000) + 60 * 60 * 12 },
    c.env.JWT_SECRET,
  );
  const { pin_hash: _omit, ...user } = row;
  return c.json({ token, user });
});

// ---------------------------------------------------------------------------
// Sync — device-token authenticated (shop <-> cloud).
// ---------------------------------------------------------------------------
const sync = new Hono<{ Bindings: Bindings }>();
sync.use("*", async (c, next) => {
  const auth = c.req.header("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token || token !== c.env.SYNC_DEVICE_TOKEN) {
    return c.json({ error: "unauthorized_device" }, 401);
  }
  await next();
});

sync.post("/push", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = PushRequestSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid_request", issues: parsed.error.issues }, 400);

  const accepted: string[] = [];
  const rejected: { id: string; reason: string }[] = [];

  // Apply in dependency order (users/products before the rows that reference
  // them) so a batch is self-consistent regardless of the client's send order.
  const events = [...parsed.data.events].sort((a, b) => entityRank(a.entity) - entityRank(b.entity));

  for (const ev of events) {
    try {
      const changes = await insertEvent(c.env.DB, ev);
      // Keep the cloud's cached qty_on_hand in step with movements (cloud qty
      // is derived purely from movements; product upserts never touch it).
      if (changes > 0 && ev.entity === "stock_movement") {
        await c.env.DB.prepare(
          "UPDATE products SET qty_on_hand = qty_on_hand + ? WHERE id = ?",
        )
          .bind(ev.data.qty_delta, ev.data.product_id)
          .run();
      }
      accepted.push(ev.data.id);
    } catch (err) {
      rejected.push({ id: ev.data.id, reason: (err as Error).message });
    }
  }

  const res: PushResponse = { accepted, ...(rejected.length ? { rejected } : {}) };
  return c.json(res);
});

sync.get("/pull", async (c) => {
  const since = c.req.query("since") ?? "1970-01-01T00:00:00.000Z";

  const products = await c.env.DB.prepare(
    "SELECT * FROM products WHERE updated_at > ? ORDER BY updated_at",
  )
    .bind(since)
    .all();

  const users = await c.env.DB.prepare(
    "SELECT * FROM users WHERE updated_at > ? ORDER BY updated_at",
  )
    .bind(since)
    .all();

  // Full-mirror: transactions replicate down too. Orders by updated_at (mutable
  // status), their items alongside, movements by created_at (append-only).
  const orders = await c.env.DB.prepare(
    "SELECT * FROM orders WHERE updated_at > ? ORDER BY updated_at",
  ).bind(since).all();

  const orderItems = await c.env.DB.prepare(
    "SELECT oi.* FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.updated_at > ?",
  ).bind(since).all();

  const movements = await c.env.DB.prepare(
    "SELECT * FROM stock_movements WHERE created_at > ? ORDER BY created_at",
  ).bind(since).all();

  const payments = await c.env.DB.prepare(
    "SELECT * FROM order_payments WHERE created_at > ? ORDER BY created_at",
  ).bind(since).all();

  const res: PullResponse = {
    products: (products.results ?? []) as PullResponse["products"],
    users: (users.results ?? []) as PullResponse["users"],
    orders: (orders.results ?? []) as PullResponse["orders"],
    order_items: (orderItems.results ?? []) as PullResponse["order_items"],
    stock_movements: (movements.results ?? []) as PullResponse["stock_movements"],
    order_payments: (payments.results ?? []) as PullResponse["order_payments"],
    server_time: new Date().toISOString(),
  };
  return c.json(res);
});

app.route("/sync", sync);

// ---------------------------------------------------------------------------
// Reports — JWT authenticated (admin dashboard reads).
// ---------------------------------------------------------------------------
const reports = new Hono<{ Bindings: Bindings }>();
reports.use("*", (c, next) => jwt({ secret: c.env.JWT_SECRET, alg: "HS256" })(c, next));

// Daily sales summary (released orders).
reports.get("/summary", async (c) => {
  const from = c.req.query("from") ?? "1970-01-01T00:00:00.000Z";
  const to = c.req.query("to") ?? new Date().toISOString();

  const sales = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count, COALESCE(SUM(total_kobo), 0) AS revenue_kobo, COALESCE(SUM(vat_kobo), 0) AS vat_kobo " +
      "FROM orders WHERE status = 'released' AND released_at BETWEEN ? AND ?",
  )
    .bind(from, to)
    .first<{ count: number; revenue_kobo: number; vat_kobo: number }>();

  const lowStock = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM products WHERE active = 1 AND qty_on_hand <= low_stock_level",
  ).first<{ count: number }>();

  return c.json({
    from,
    to,
    sales_count: sales?.count ?? 0,
    revenue_kobo: sales?.revenue_kobo ?? 0,
    vat_kobo: sales?.vat_kobo ?? 0,
    low_stock_count: lowStock?.count ?? 0,
  });
});

reports.get("/top-products", async (c) => {
  const from = c.req.query("from") ?? "1970-01-01T00:00:00.000Z";
  const to = c.req.query("to") ?? new Date().toISOString();
  const limit = Math.min(Number(c.req.query("limit") ?? 10), 100);

  const rows = await c.env.DB.prepare(
    `SELECT p.id, p.name,
            SUM(oi.qty) AS qty_sold,
            SUM(oi.line_total_kobo) AS revenue_kobo
     FROM order_items oi
     JOIN orders o   ON o.id = oi.order_id AND o.status = 'released'
     JOIN products p ON p.id = oi.product_id
     WHERE o.released_at BETWEEN ? AND ?
     GROUP BY p.id, p.name
     ORDER BY qty_sold DESC
     LIMIT ?`,
  )
    .bind(from, to, limit)
    .all();

  return c.json({ from, to, products: rows.results ?? [] });
});

// Full report suite — mirrors the desktop Reports page. The report logic is
// shared (@tissue/shared buildReport); here we just run it against D1 and return
// the finished printable table so the dashboard stays a thin renderer.
reports.get("/table/:id", async (c) => {
  const id = c.req.param("id");
  if (!isValidReportId(id)) return c.json({ error: "unknown_report" }, 400);
  const from = c.req.query("from") ?? "1970-01-01T00:00:00.000Z";
  const to = c.req.query("to") ?? new Date().toISOString();
  const query: QueryFn = async (sql, params = []) => {
    const stmt = c.env.DB.prepare(sql);
    const bound = params.length ? stmt.bind(...(params as unknown[])) : stmt;
    const res = await bound.all();
    return (res.results ?? []) as Record<string, unknown>[];
  };
  const table = await buildReport(query, id, { start: from, end: to });
  return c.json(table);
});

// Order-grouped sales detail (real checkouts with their line items) — powers
// the dashboard's expandable Sales-detail view + its printable detailed log.
reports.get("/sales-orders", async (c) => {
  const from = c.req.query("from") ?? "1970-01-01T00:00:00.000Z";
  const to = c.req.query("to") ?? new Date().toISOString();
  const query: QueryFn = async (sql, params = []) => {
    const stmt = c.env.DB.prepare(sql);
    const bound = params.length ? stmt.bind(...(params as unknown[])) : stmt;
    const res = await bound.all();
    return (res.results ?? []) as Record<string, unknown>[];
  };
  const orders = await salesOrders(query, { start: from, end: to });
  return c.json({ from, to, orders });
});

// Top-selling products (structured) — powers the dashboard's top-seller cards,
// compare-periods and mix chart.
reports.get("/top-sellers", async (c) => {
  const from = c.req.query("from") ?? "1970-01-01T00:00:00.000Z";
  const to = c.req.query("to") ?? new Date().toISOString();
  const query: QueryFn = async (sql, params = []) => {
    const stmt = c.env.DB.prepare(sql);
    const bound = params.length ? stmt.bind(...(params as unknown[])) : stmt;
    const res = await bound.all();
    return (res.results ?? []) as Record<string, unknown>[];
  };
  const products = await topProducts(query, { start: from, end: to });
  return c.json({ from, to, products });
});

// Daily stock-balance report.
reports.get("/stock-balance", async (c) => {
  const rows = await c.env.DB.prepare(
    "SELECT id, name, category, qty_on_hand, low_stock_level, sell_price_kobo " +
      "FROM products WHERE active = 1 ORDER BY name",
  ).all();
  return c.json({ as_of: new Date().toISOString(), products: rows.results ?? [] });
});

app.route("/reports", reports);

// ---------------------------------------------------------------------------
// Inserts. Append-only entities use INSERT OR IGNORE (idempotent). Catalogue
// rows (product/user) use last-write-wins on updated_at. Returns rows changed.
// ---------------------------------------------------------------------------
// Dependency order for applying a push batch (mirrors the LAN hub).
function entityRank(entity: SyncEvent["entity"]): number {
  const order: Record<SyncEvent["entity"], number> = {
    user: 0, product: 1, order: 2, order_item: 3, stock_movement: 4, order_payment: 5, audit: 6,
  };
  return order[entity] ?? 9;
}

async function insertEvent(db: D1Database, ev: SyncEvent): Promise<number> {
  let stmt: D1PreparedStatement;
  switch (ev.entity) {
    case "user": {
      const d = ev.data;
      stmt = db
        .prepare(
          "INSERT INTO users (id, location_id, full_name, username, role, pin_hash, active, can_approve, can_stock, created_at, updated_at) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
            "ON CONFLICT(id) DO UPDATE SET full_name=excluded.full_name, username=excluded.username, " +
            "role=excluded.role, pin_hash=excluded.pin_hash, active=excluded.active, can_approve=excluded.can_approve, can_stock=excluded.can_stock, updated_at=excluded.updated_at " +
            "WHERE excluded.updated_at > users.updated_at",
        )
        .bind(d.id, d.location_id, d.full_name, d.username, d.role, d.pin_hash, d.active, d.can_approve, d.can_stock, d.created_at, d.updated_at);
      break;
    }
    case "product": {
      const d = ev.data;
      stmt = db
        .prepare(
          "INSERT INTO products (id, location_id, name, category, sku, brand, item_code, barcode, unit_in_bundle, vat_rate_bps, cost_price_kobo, sell_price_kobo, low_stock_level, qty_on_hand, active, created_at, updated_at) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?) " +
            "ON CONFLICT(id) DO UPDATE SET name=excluded.name, category=excluded.category, sku=excluded.sku, " +
            "brand=excluded.brand, item_code=excluded.item_code, barcode=excluded.barcode, unit_in_bundle=excluded.unit_in_bundle, " +
            "vat_rate_bps=excluded.vat_rate_bps, " +
            "cost_price_kobo=excluded.cost_price_kobo, sell_price_kobo=excluded.sell_price_kobo, " +
            "low_stock_level=excluded.low_stock_level, active=excluded.active, updated_at=excluded.updated_at " +
            "WHERE excluded.updated_at > products.updated_at",
        )
        .bind(d.id, d.location_id, d.name, d.category ?? null, d.sku ?? null, d.brand ?? null, d.item_code ?? null, d.barcode ?? null, d.unit_in_bundle ?? null, d.vat_rate_bps, d.cost_price_kobo, d.sell_price_kobo, d.low_stock_level, d.active, d.created_at, d.updated_at);
      break;
    }
    case "order": {
      const d = ev.data;
      stmt = db
        .prepare(
          "INSERT INTO orders " +
            "(id, location_id, order_no, customer_name, customer_phone, is_credit, user_id, status, subtotal_ex_vat_kobo, vat_kobo, total_kobo, payment_method, note, created_at, released_at, released_by, updated_at) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
            "ON CONFLICT(id) DO UPDATE SET status=excluded.status, customer_name=excluded.customer_name, " +
            "customer_phone=excluded.customer_phone, is_credit=excluded.is_credit, " +
            "payment_method=excluded.payment_method, note=excluded.note, released_at=excluded.released_at, " +
            "released_by=excluded.released_by, updated_at=excluded.updated_at " +
            "WHERE (orders.status = 'pending' AND excluded.status <> 'pending') " +
            "OR (excluded.updated_at > orders.updated_at AND NOT (excluded.status = 'pending' AND orders.status <> 'pending'))",
        )
        .bind(d.id, d.location_id, d.order_no, d.customer_name ?? null, d.customer_phone ?? null, d.is_credit ?? 0, d.user_id, d.status, d.subtotal_ex_vat_kobo, d.vat_kobo, d.total_kobo, d.payment_method ?? null, d.note ?? null, d.created_at, d.released_at ?? null, d.released_by ?? null, d.updated_at ?? "");
      break;
    }
    case "order_item": {
      const d = ev.data;
      stmt = db
        .prepare(
          "INSERT OR IGNORE INTO order_items (id, order_id, product_id, qty, unit_price_kobo, line_total_kobo) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(d.id, d.order_id, d.product_id, d.qty, d.unit_price_kobo, d.line_total_kobo);
      break;
    }
    case "stock_movement": {
      const d = ev.data;
      stmt = db
        .prepare(
          "INSERT OR IGNORE INTO stock_movements " +
            "(id, location_id, product_id, type, qty_delta, unit_cost_kobo, reason, order_id, user_id, created_at) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(d.id, d.location_id, d.product_id, d.type, d.qty_delta, d.unit_cost_kobo ?? null, d.reason ?? null, d.order_id ?? null, d.user_id, d.created_at);
      break;
    }
    case "order_payment": {
      const d = ev.data;
      stmt = db
        .prepare(
          "INSERT OR IGNORE INTO order_payments (id, location_id, order_id, amount_kobo, method, user_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(d.id, d.location_id, d.order_id, d.amount_kobo, d.method, d.user_id, d.note ?? null, d.created_at);
      break;
    }
    case "audit": {
      const d = ev.data;
      stmt = db
        .prepare(
          "INSERT OR IGNORE INTO audit_log (id, location_id, user_id, action, entity, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(d.id, d.location_id, d.user_id ?? null, d.action, d.entity ?? null, d.detail ?? null, d.created_at);
      break;
    }
  }
  const result = await stmt.run();
  return result.meta.changes ?? 0;
}

export default app;
