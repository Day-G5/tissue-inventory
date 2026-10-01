import { Hono } from "hono";
import { cors } from "hono/cors";
import { sign } from "hono/jwt";
import { jwt } from "hono/jwt";
import {
  PushRequestSchema,
  LoginRequestSchema,
  type PushResponse,
  type PullResponse,
  type SyncEvent,
} from "@tissue/shared";
import { verifyPassword } from "./crypto.js";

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

// Push append-only events up. Idempotent: inserting a known id is a no-op.
sync.post("/push", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = PushRequestSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid_request", issues: parsed.error.issues }, 400);

  const accepted: string[] = [];
  const rejected: { id: string; reason: string }[] = [];

  for (const ev of parsed.data.events) {
    try {
      const inserted = await insertEvent(c.env.DB, ev);
      if (inserted && ev.entity === "stock_movement") {
        // Keep the cloud's cached qty_on_hand in step (idempotent: only on first insert).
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

// Pull admin-owned catalogue & staff changed since the watermark.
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

  const res: PullResponse = {
    products: (products.results ?? []) as PullResponse["products"],
    users: (users.results ?? []) as PullResponse["users"],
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

reports.get("/summary", async (c) => {
  const from = c.req.query("from") ?? "1970-01-01T00:00:00.000Z";
  const to = c.req.query("to") ?? new Date().toISOString();

  const sales = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count, COALESCE(SUM(total_kobo), 0) AS revenue_kobo " +
      "FROM sales WHERE created_at BETWEEN ? AND ?",
  )
    .bind(from, to)
    .first<{ count: number; revenue_kobo: number }>();

  const lowStock = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM products WHERE active = 1 AND qty_on_hand <= low_stock_level",
  ).first<{ count: number }>();

  return c.json({
    from,
    to,
    sales_count: sales?.count ?? 0,
    revenue_kobo: sales?.revenue_kobo ?? 0,
    low_stock_count: lowStock?.count ?? 0,
  });
});

reports.get("/top-products", async (c) => {
  const from = c.req.query("from") ?? "1970-01-01T00:00:00.000Z";
  const to = c.req.query("to") ?? new Date().toISOString();
  const limit = Math.min(Number(c.req.query("limit") ?? 10), 100);

  const rows = await c.env.DB.prepare(
    `SELECT p.id, p.name,
            SUM(si.qty) AS qty_sold,
            SUM(si.line_total_kobo) AS revenue_kobo
     FROM sale_items si
     JOIN sales s   ON s.id = si.sale_id
     JOIN products p ON p.id = si.product_id
     WHERE s.created_at BETWEEN ? AND ?
     GROUP BY p.id, p.name
     ORDER BY qty_sold DESC
     LIMIT ?`,
  )
    .bind(from, to, limit)
    .all();

  return c.json({ from, to, products: rows.results ?? [] });
});

app.route("/reports", reports);

// ---------------------------------------------------------------------------
// Idempotent inserts for append-only events.
// ---------------------------------------------------------------------------
async function insertEvent(db: D1Database, ev: SyncEvent): Promise<boolean> {
  let stmt: D1PreparedStatement;
  switch (ev.entity) {
    case "sale": {
      const d = ev.data;
      stmt = db
        .prepare(
          "INSERT OR IGNORE INTO sales " +
            "(id, location_id, user_id, total_kobo, payment_method, note, receipt_no, created_at) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(d.id, d.location_id, d.user_id, d.total_kobo, d.payment_method ?? null, d.note ?? null, d.receipt_no, d.created_at);
      break;
    }
    case "sale_item": {
      const d = ev.data;
      stmt = db
        .prepare(
          "INSERT OR IGNORE INTO sale_items " +
            "(id, sale_id, product_id, qty, unit_price_kobo, line_total_kobo) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(d.id, d.sale_id, d.product_id, d.qty, d.unit_price_kobo, d.line_total_kobo);
      break;
    }
    case "stock_movement": {
      const d = ev.data;
      stmt = db
        .prepare(
          "INSERT OR IGNORE INTO stock_movements " +
            "(id, location_id, product_id, type, qty_delta, unit_cost_kobo, reason, sale_id, user_id, created_at) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(d.id, d.location_id, d.product_id, d.type, d.qty_delta, d.unit_cost_kobo ?? null, d.reason ?? null, d.sale_id ?? null, d.user_id, d.created_at);
      break;
    }
    case "audit": {
      const d = ev.data;
      stmt = db
        .prepare(
          "INSERT OR IGNORE INTO audit_log " +
            "(id, location_id, user_id, action, entity, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(d.id, d.location_id, d.user_id ?? null, d.action, d.entity ?? null, d.detail ?? null, d.created_at);
      break;
    }
  }
  const result = await stmt.run();
  return (result.meta.changes ?? 0) > 0;
}

export default app;
