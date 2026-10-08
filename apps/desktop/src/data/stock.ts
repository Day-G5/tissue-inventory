import type { Database } from "./db.js";
import type { SessionUser } from "./auth.js";
import { enqueue } from "./outbox.js";
import { writeAudit } from "./audit.js";
import { uuidv7, DEFAULT_LOCATION_ID, type StockMovement, type Product } from "@tissue/shared";

export interface ReceiveStockInput {
  product_id: string;
  qty: number;
  unit_cost_kobo?: number | null; // cost per bundle; captured onto the product
  note?: string | null; // optional free note (e.g. supplier / invoice ref)
}

/** Receive stock (data-entry). Writes an 'in' movement, bumps qty on hand, and
 *  records the cost onto the product (cost is entered when taking stock). */
function assertCanStock(user: SessionUser): void {
  if (user.role !== "admin" && !user.can_stock) {
    throw new Error("You're not allowed to change stock — ask the admin to enable it.");
  }
}

export async function receiveStock(db: Database, user: SessionUser, input: ReceiveStockInput): Promise<void> {
  assertCanStock(user);
  if (input.qty <= 0) throw new Error("Quantity must be greater than zero.");

  const now = new Date().toISOString();
  const note = input.note?.trim() || null;
  const movement: StockMovement = {
    id: uuidv7(),
    location_id: DEFAULT_LOCATION_ID,
    product_id: input.product_id,
    type: "in",
    qty_delta: input.qty,
    unit_cost_kobo: input.unit_cost_kobo ?? null,
    reason: note,
    order_id: null,
    user_id: user.id,
    created_at: now,
  };
  await db.execute(
    "INSERT INTO stock_movements (id, location_id, product_id, type, qty_delta, unit_cost_kobo, reason, order_id, user_id, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [movement.id, movement.location_id, movement.product_id, movement.type, movement.qty_delta, movement.unit_cost_kobo, movement.reason, null, movement.user_id, movement.created_at],
  );
  await db.execute("UPDATE products SET qty_on_hand = qty_on_hand + ? WHERE id = ?", [
    movement.qty_delta,
    input.product_id,
  ]);

  // Capture the latest cost onto the product so margin reporting is accurate.
  if (input.unit_cost_kobo != null) {
    await db.execute("UPDATE products SET cost_price_kobo = ?, updated_at = ? WHERE id = ?", [
      input.unit_cost_kobo, now, input.product_id,
    ]);
    const rows = await db.select<Product[]>("SELECT * FROM products WHERE id = ?", [input.product_id]);
    if (rows[0]) await enqueue(db, "product", rows[0]);
  }

  await enqueue(db, "stock_movement", movement);
  await writeAudit(db, user.id, "stock.in", "products", `${input.product_id} +${input.qty}${note ? ` (${note})` : ""}`);
}

export interface RemoveStockInput {
  product_id: string;
  qty: number;
  reason: string; // damage / return / correction / etc.
  note?: string | null; // optional free note, kept alongside the reason
}

/** Non-sale removal (damage, returns, corrections). Writes an 'out' movement. */
export async function removeStock(db: Database, user: SessionUser, input: RemoveStockInput): Promise<void> {
  assertCanStock(user);
  if (input.qty <= 0) throw new Error("Quantity must be greater than zero.");
  if (!input.reason.trim()) throw new Error("A reason is required for stock-out.");

  const rows = await db.select<{ name: string; qty_on_hand: number }[]>(
    "SELECT name, qty_on_hand FROM products WHERE id = ?",
    [input.product_id],
  );
  if (!rows[0]) throw new Error("Product not found.");
  if (rows[0].qty_on_hand < input.qty) {
    throw new Error(`Only ${rows[0].qty_on_hand} in stock.`);
  }

  const note = input.note?.trim();
  const reason = note ? `${input.reason.trim()} — ${note}` : input.reason.trim();
  const movement: StockMovement = {
    id: uuidv7(),
    location_id: DEFAULT_LOCATION_ID,
    product_id: input.product_id,
    type: "out",
    qty_delta: -input.qty,
    unit_cost_kobo: null,
    reason,
    order_id: null,
    user_id: user.id,
    created_at: new Date().toISOString(),
  };
  await db.execute(
    "INSERT INTO stock_movements (id, location_id, product_id, type, qty_delta, unit_cost_kobo, reason, order_id, user_id, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [movement.id, movement.location_id, movement.product_id, movement.type, movement.qty_delta, null, movement.reason, null, movement.user_id, movement.created_at],
  );
  await db.execute("UPDATE products SET qty_on_hand = qty_on_hand + ? WHERE id = ?", [
    movement.qty_delta,
    input.product_id,
  ]);
  await enqueue(db, "stock_movement", movement);
  await writeAudit(db, user.id, "stock.out", "products", `${input.product_id} -${input.qty} (${reason})`);
}

export interface StockActivityRow {
  id: string;
  type: "in" | "out" | "sale";
  qty_delta: number;
  reason: string | null;
  created_at: string;
  product_name: string;
  user_name: string | null;
  order_no: string | null; // set for 'sale' movements (the order it belongs to)
}

export interface StockActivityQuery {
  userId?: string; // scope to one salesperson (omit for admin = everyone)
  from?: string;   // ISO lower bound on created_at (inclusive)
  to?: string;     // ISO upper bound on created_at (inclusive)
  limit?: number;  // page size
  offset?: number; // rows to skip (for "load more")
}

/** Stock movement activity (receive / remove / sale), newest first, within an
 *  optional date range and paged via limit/offset. Pass userId to scope to one
 *  person's entries. */
export async function recentStockActivity(db: Database, opts: StockActivityQuery = {}): Promise<StockActivityRow[]> {
  const limit = opts.limit ?? 30;
  const offset = opts.offset ?? 0;
  const clauses = ["m.type IN ('in', 'out', 'sale')"];
  const params: unknown[] = [];
  if (opts.userId) { clauses.push("m.user_id = ?"); params.push(opts.userId); }
  if (opts.from) { clauses.push("m.created_at >= ?"); params.push(opts.from); }
  if (opts.to) { clauses.push("m.created_at <= ?"); params.push(opts.to); }
  params.push(limit, offset);
  return db.select<StockActivityRow[]>(
    `SELECT m.id, m.type, m.qty_delta, m.reason, m.created_at,
            p.name AS product_name, u.full_name AS user_name, o.order_no AS order_no
     FROM stock_movements m
     JOIN products p ON p.id = m.product_id
     LEFT JOIN users u ON u.id = m.user_id
     LEFT JOIN orders o ON o.id = m.order_id
     WHERE ${clauses.join(" AND ")}
     ORDER BY m.created_at DESC
     LIMIT ? OFFSET ?`,
    params,
  );
}
