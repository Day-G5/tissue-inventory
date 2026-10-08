import type { Database } from "./db.js";
import { getSyncConfig, getState, setState } from "./settings.js";
import { errorText } from "../lib/err.js";
import { emitDataChanged } from "./events.js";
import {
  PushResponseSchema,
  SYNC_INTERVAL_MS,
  SYNC_PUSH_BATCH_SIZE,
  OrderSchema,
  OrderItemSchema,
  ProductSchema,
  StockMovementSchema,
  OrderPaymentSchema,
  UserSchema,
  type SyncEvent,
  type Product,
  type User,
  type Order,
  type OrderItem,
  type StockMovement,
  type OrderPayment,
} from "@tissue/shared";

export type SyncStatus = "idle" | "syncing" | "synced" | "offline" | "error";

interface OutboxRow {
  id: string;
  entity: string;
  payload: string;
}

export interface Rejection {
  id: string;
  reason: string;
}
export interface PushResult {
  accepted: number;
  rejected: Rejection[];
}

/** Push one batch of queued events. Deletes the ones the hub accepted and
 *  records why any were rejected (so a stuck queue is explainable, not silent). */
export async function pushOnce(db: Database): Promise<PushResult> {
  const rows = await db.select<OutboxRow[]>(
    "SELECT id, entity, payload FROM sync_outbox ORDER BY created_at LIMIT ?",
    [SYNC_PUSH_BATCH_SIZE],
  );
  if (rows.length === 0) return { accepted: 0, rejected: [] };

  const { apiUrl, deviceToken } = await getSyncConfig(db);
  const events = rows.map((r) => ({
    entity: r.entity,
    data: JSON.parse(r.payload),
  })) as unknown as SyncEvent[];

  const res = await fetch(`${apiUrl}/sync/push`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${deviceToken}` },
    body: JSON.stringify({ device_token: deviceToken, events }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`push failed: HTTP ${res.status}${body ? ` — ${body.slice(0, 300)}` : ""}`);
  }

  const parsed = PushResponseSchema.parse(await res.json());
  for (const id of parsed.accepted) {
    await db.execute("DELETE FROM sync_outbox WHERE id = ?", [id]);
  }
  const rejected = parsed.rejected ?? [];
  for (const r of rejected) {
    await db.execute("UPDATE sync_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?", [r.reason, r.id]);
  }
  return { accepted: parsed.accepted.length, rejected };
}

// A validator with the shape of a zod schema's .safeParse — lets us reuse the
// shared entity schemas here without pulling zod into the desktop package.
interface Parser<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false; error: { issues: unknown } };
}

export interface PullResult {
  skipped: number;
  changed: number; // rows actually inserted/updated locally (drives UI refresh)
}

// How far BEFORE the last watermark to re-pull each cycle. Rows are timestamped
// by the device that created them, but the watermark is the hub's clock, so a
// laptop whose clock runs behind can stamp a row just before the watermark and
// have it skipped forever. Re-pulling a window of recent rows (idempotent) makes
// sync tolerant of clock skew up to this amount and of in-flight races. (The
// shop's laptop clocks are known to differ; set generously. Re-pulling is cheap
// because it only ever covers this window, not the whole history.)
const PULL_OVERLAP_MS = 60 * 60 * 1000;

function overlapSince(last: string): string {
  const t = Date.parse(last);
  if (Number.isNaN(t)) return "1970-01-01T00:00:00.000Z";
  return new Date(Math.max(0, t - PULL_OVERLAP_MS)).toISOString();
}

/** Pull catalogue, staff and transactions since the last watermark. Each row is
 *  validated and applied on its own: a single malformed or FK-violating row is
 *  logged and skipped, never blocking the rest (stock must keep converging). */
export async function pullOnce(db: Database): Promise<PullResult> {
  const { apiUrl, deviceToken } = await getSyncConfig(db);
  // Re-pull a window before the last watermark so clock skew can't drop a row.
  const since = overlapSince((await getState(db, "last_pull_at")) ?? "1970-01-01T00:00:00.000Z");

  const res = await fetch(`${apiUrl}/sync/pull?since=${encodeURIComponent(since)}`, {
    headers: { Authorization: `Bearer ${deviceToken}` },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`pull failed: HTTP ${res.status}${body ? ` — ${body.slice(0, 300)}` : ""}`);
  }

  const raw = (await res.json()) as Record<string, unknown>;
  const arr = (k: string): unknown[] => (Array.isArray(raw[k]) ? (raw[k] as unknown[]) : []);
  const serverTime = typeof raw.server_time === "string" ? raw.server_time : null;
  if (!serverTime) throw new Error("pull response missing server_time");

  const totals = { skipped: 0, changed: 0 };
  const add = (r: { skipped: number; changed: number }) => { totals.skipped += r.skipped; totals.changed += r.changed; };
  // Order matters for FKs: users/products before the rows that reference them.
  add(await applyEach(arr("users"), UserSchema, (u) => upsertUser(db, u), "user"));
  add(await applyEach(arr("products"), ProductSchema, (p) => upsertProduct(db, p), "product"));
  add(await applyEach(arr("orders"), OrderSchema, (o) => upsertOrder(db, o), "order"));
  add(await applyEach(arr("order_items"), OrderItemSchema, (it) => insertOrderItem(db, it), "order_item"));
  add(await applyEach(arr("stock_movements"), StockMovementSchema, (m) => applyPulledMovement(db, m), "stock_movement"));
  add(await applyEach(arr("order_payments"), OrderPaymentSchema, (p) => insertOrderPayment(db, p), "order_payment"));

  await setState(db, "last_pull_at", serverTime);
  return totals;
}

/** Validate+apply each row independently; count and log the ones that fail. */
async function applyEach<T>(
  rows: unknown[],
  schema: Parser<T>,
  apply: (row: T) => Promise<number>,
  label: string,
): Promise<{ skipped: number; changed: number }> {
  let skipped = 0;
  let changed = 0;
  for (const row of rows) {
    const parsed = schema.safeParse(row);
    if (!parsed.success) {
      skipped++;
      console.error(`sync pull: skipped a ${label} row (bad shape):`, parsed.error.issues, row);
      continue;
    }
    try {
      changed += await apply(parsed.data);
    } catch (e) {
      skipped++;
      console.error(`sync pull: skipped a ${label} row (${errorText(e)}):`, row);
    }
  }
  return { skipped, changed };
}

// Orders: last-write-wins on updated_at (status flows pending -> released/cancelled).
async function upsertOrder(db: Database, o: Order): Promise<number> {
  const res = await db.execute(
    "INSERT INTO orders (id, location_id, order_no, customer_name, customer_phone, is_credit, user_id, status, subtotal_ex_vat_kobo, vat_kobo, total_kobo, payment_method, note, created_at, released_at, released_by, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET status=excluded.status, customer_name=excluded.customer_name, " +
      "customer_phone=excluded.customer_phone, is_credit=excluded.is_credit, " +
      "payment_method=excluded.payment_method, note=excluded.note, released_at=excluded.released_at, " +
      "released_by=excluded.released_by, updated_at=excluded.updated_at " +
      "WHERE (orders.status = 'pending' AND excluded.status <> 'pending') " +
      "OR (excluded.updated_at > orders.updated_at AND NOT (excluded.status = 'pending' AND orders.status <> 'pending'))",
    [o.id, o.location_id, o.order_no, o.customer_name ?? null, o.customer_phone ?? null, o.is_credit ?? 0, o.user_id, o.status, o.subtotal_ex_vat_kobo, o.vat_kobo, o.total_kobo, o.payment_method ?? null, o.note ?? null, o.created_at, o.released_at ?? null, o.released_by ?? null, o.updated_at ?? ""],
  );
  return res.rowsAffected ?? 0;
}

// Order payments are append-only; insert-or-ignore is idempotent.
async function insertOrderPayment(db: Database, p: OrderPayment): Promise<number> {
  const res = await db.execute(
    "INSERT OR IGNORE INTO order_payments (id, location_id, order_id, amount_kobo, method, user_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [p.id, p.location_id, p.order_id, p.amount_kobo, p.method, p.user_id, p.note ?? null, p.created_at],
  );
  return res.rowsAffected ?? 0;
}

// Order items are immutable; insert-or-ignore is idempotent.
async function insertOrderItem(db: Database, it: OrderItem): Promise<number> {
  const res = await db.execute(
    "INSERT OR IGNORE INTO order_items (id, order_id, product_id, qty, unit_price_kobo, line_total_kobo) VALUES (?, ?, ?, ?, ?, ?)",
    [it.id, it.order_id, it.product_id, it.qty, it.unit_price_kobo, it.line_total_kobo],
  );
  return res.rowsAffected ?? 0;
}

// Movements are append-only. qty_on_hand is the running sum of movements, each
// applied exactly once: only bump qty when the movement row is newly inserted
// (locally-made movements already exist, so they are not double-counted).
async function applyPulledMovement(db: Database, m: StockMovement): Promise<number> {
  const res = await db.execute(
    "INSERT OR IGNORE INTO stock_movements (id, location_id, product_id, type, qty_delta, unit_cost_kobo, reason, order_id, user_id, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [m.id, m.location_id, m.product_id, m.type, m.qty_delta, m.unit_cost_kobo ?? null, m.reason ?? null, m.order_id ?? null, m.user_id, m.created_at],
  );
  const changed = res.rowsAffected ?? 0;
  if (changed > 0) {
    await db.execute("UPDATE products SET qty_on_hand = qty_on_hand + ? WHERE id = ?", [m.qty_delta, m.product_id]);
  }
  return changed;
}

// Catalogue rows: last-write-wins on updated_at. qty_on_hand stays local.
async function upsertProduct(db: Database, p: Product): Promise<number> {
  const res = await db.execute(
    "INSERT INTO products (id, location_id, name, category, sku, cost_price_kobo, sell_price_kobo, low_stock_level, qty_on_hand, active, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET name=excluded.name, category=excluded.category, sku=excluded.sku, " +
      "cost_price_kobo=excluded.cost_price_kobo, sell_price_kobo=excluded.sell_price_kobo, " +
      "low_stock_level=excluded.low_stock_level, active=excluded.active, updated_at=excluded.updated_at " +
      "WHERE excluded.updated_at > products.updated_at",
    [p.id, p.location_id, p.name, p.category ?? null, p.sku ?? null, p.cost_price_kobo, p.sell_price_kobo, p.low_stock_level, p.active, p.created_at, p.updated_at],
  );
  return res.rowsAffected ?? 0;
}

async function upsertUser(db: Database, u: User): Promise<number> {
  const res = await db.execute(
    "INSERT INTO users (id, location_id, full_name, username, role, pin_hash, active, can_approve, can_stock, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET full_name=excluded.full_name, username=excluded.username, role=excluded.role, " +
      "pin_hash=excluded.pin_hash, active=excluded.active, can_approve=excluded.can_approve, can_stock=excluded.can_stock, updated_at=excluded.updated_at " +
      "WHERE excluded.updated_at > users.updated_at",
    [u.id, u.location_id, u.full_name, u.username, u.role, u.pin_hash, u.active, u.can_approve, u.can_stock, u.created_at, u.updated_at],
  );
  return res.rowsAffected ?? 0;
}

export async function pendingCount(db: Database): Promise<number> {
  const rows = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM sync_outbox");
  return rows[0]?.n ?? 0;
}

/** The last sync problem, for display in Settings. Empty string = all clear. */
export async function lastSyncError(db: Database): Promise<string> {
  return (await getState(db, "last_sync_error")) ?? "";
}

/** The reasons rows are currently stuck in the outbox (hub rejections). */
export async function stuckReasons(db: Database, limit = 10): Promise<{ entity: string; reason: string; attempts: number }[]> {
  return db.select<{ entity: string; reason: string; attempts: number }[]>(
    "SELECT entity, COALESCE(last_error, '') AS reason, attempts FROM sync_outbox WHERE attempts > 0 ORDER BY attempts DESC LIMIT ?",
    [limit],
  );
}

// Group rejections so the badge/settings can show a short, useful reason.
function summarizeRejections(rejected: Rejection[]): string {
  const counts = new Map<string, number>();
  for (const r of rejected) {
    const reason = r.reason?.trim() || "unknown error";
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const n = rejected.length;
  return `${n} item${n > 1 ? "s" : ""} not accepted by hub: ${top?.[0] ?? "unknown error"}`;
}

// Lets UI actions ask for an immediate sync (e.g. right after raising or
// approving an order), instead of waiting for the next interval tick.
let kick: (() => void) | null = null;

/** Trigger an immediate sync cycle, if the loop is running. Safe to call often. */
export function requestSync(): void {
  kick?.();
}

export type StatusFn = (status: SyncStatus, pending: number, detail?: string) => void;

/**
 * Start the background sync loop: sync now, then on a short interval, whenever
 * the connection returns, and on demand (requestSync). Cycles are single-flight
 * and coalesced so overlapping requests don't pile up.
 *
 * Note: we do NOT skip on navigator.onLine. The shop runs offline most of the
 * time and syncs over the LAN to the hub, where "online" (internet) is false
 * but the hub is perfectly reachable. We just try, and surface any failure.
 */
export function startSync(db: Database, onStatus: StatusFn): () => void {
  let stopped = false;
  let inFlight = false;
  let queued = false;

  async function cycle() {
    if (stopped) return;
    if (inFlight) { queued = true; return; } // coalesce concurrent requests
    inFlight = true;
    try {
      onStatus("syncing", await pendingCount(db));
      const push = await pushOnce(db);
      const pull = await pullOnce(db);
      const pending = await pendingCount(db);
      // Refresh the open screen after every cycle. We can't rely on this device's
      // own pull reporting changes: when this device is the hub, its embedded
      // server writes peer data straight into the shared DB file, so the app's
      // pull sees the rows as already-present (0 changed) even though they're new
      // to the UI. A blanket refresh keeps every device (hub included) in step.
      void pull.changed;
      emitDataChanged();
      if (push.rejected.length > 0) {
        const detail = summarizeRejections(push.rejected);
        await setState(db, "last_sync_error", detail).catch(() => {});
        onStatus("error", pending, detail);
      } else {
        const detail = pull.skipped > 0 ? `${pull.skipped} incoming row(s) skipped — see logs` : "";
        await setState(db, "last_sync_error", detail).catch(() => {});
        onStatus("synced", pending, detail || undefined);
      }
    } catch (e) {
      const msg = errorText(e);
      console.error("sync cycle failed:", msg);
      await setState(db, "last_sync_error", msg).catch(() => {});
      const offline = typeof navigator !== "undefined" && !navigator.onLine;
      onStatus(offline ? "offline" : "error", await pendingCount(db).catch(() => 0), msg);
    } finally {
      inFlight = false;
      if (queued && !stopped) { queued = false; void cycle(); }
    }
  }

  kick = () => void cycle();
  void cycle();
  const timer = setInterval(() => void cycle(), SYNC_INTERVAL_MS);
  const onOnline = () => void cycle();
  if (typeof window !== "undefined") window.addEventListener("online", onOnline);

  return () => {
    stopped = true;
    kick = null;
    clearInterval(timer);
    if (typeof window !== "undefined") window.removeEventListener("online", onOnline);
  };
}
