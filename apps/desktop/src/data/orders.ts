import type { Database } from "./db.js";
import type { SessionUser } from "./auth.js";
import { enqueue } from "./outbox.js";
import { writeAudit } from "./audit.js";
import { nextUpdatedAt } from "../lib/time.js";
import { avgPurchaseCost } from "./costing.js";
import { getState, setState } from "./settings.js";
import {
  uuidv7,
  DEFAULT_LOCATION_ID,
  orderVatTotals,
  lineTotalKobo,
  type Order,
  type OrderItem,
  type StockMovement,
  type PaymentMethod,
} from "@tissue/shared";

export interface CartLine {
  product_id: string;
  name: string;
  qty: number; // bundles
  unit_price_kobo: number; // flat selling price per bundle
  vat_rate_bps: number;
}

export interface RaiseOrderInput {
  customer_name?: string | null;
  customer_phone?: string | null;
  payment_method?: PaymentMethod | null;
  is_credit?: boolean; // sold on credit (paid down via order_payments)
  note?: string | null;
  lines: CartLine[];
}

export interface OrderWithItems {
  order: Order;
  items: (OrderItem & { name: string })[];
  raisedByName: string | null;   // salesperson who raised the order
  releasedByName: string | null; // admin who approved/released it (null until released)
}

// A short code unique to this device, so order numbers don't collide between
// laptops that both number orders locally (and offline). Generated once and
// kept in sync_state. Unambiguous alphabet (no 0/O/1/I).
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
async function deviceCode(db: Database): Promise<string> {
  let code = await getState(db, "device_code");
  if (!code) {
    code = Array.from({ length: 2 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("");
    await setState(db, "device_code", code);
  }
  return code;
}

/** Next order number for today, e.g. TMS-20261001-A7-0003. The device code keeps
 *  numbers unique across laptops; the sequence is per-device per-day. */
async function nextOrderNo(db: Database): Promise<string> {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const prefix = `TMS-${ymd}-${await deviceCode(db)}-`;
  const rows = await db.select<{ n: number }[]>(
    "SELECT COUNT(*) AS n FROM orders WHERE order_no LIKE ?",
    [`${prefix}%`],
  );
  const next = (rows[0]?.n ?? 0) + 1;
  return `${prefix}${String(next).padStart(4, "0")}`;
}

/** Raise an order (status 'pending'). Stock is NOT moved yet — it waits for release. */
export async function raiseOrder(
  db: Database,
  user: SessionUser,
  input: RaiseOrderInput,
): Promise<OrderWithItems> {
  if (input.lines.length === 0) throw new Error("Add at least one item to the order.");

  const now = new Date().toISOString();
  const orderId = uuidv7();
  const orderNo = await nextOrderNo(db);
  const totals = orderVatTotals(input.lines);

  const order: Order = {
    id: orderId,
    location_id: DEFAULT_LOCATION_ID,
    order_no: orderNo,
    customer_name: input.customer_name?.trim() || null,
    customer_phone: input.customer_phone?.trim() || null,
    is_credit: input.is_credit ? 1 : 0,
    user_id: user.id,
    status: "pending",
    subtotal_ex_vat_kobo: totals.subtotalExKobo,
    vat_kobo: totals.vatKobo,
    total_kobo: totals.totalKobo,
    payment_method: input.payment_method ?? null,
    note: input.note?.trim() || null,
    created_at: now,
    released_at: null,
    released_by: null,
    updated_at: now,
  };

  await db.execute(
    "INSERT INTO orders (id, location_id, order_no, customer_name, customer_phone, is_credit, user_id, status, subtotal_ex_vat_kobo, vat_kobo, total_kobo, payment_method, note, created_at, released_at, released_by, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      order.id, order.location_id, order.order_no, order.customer_name, order.customer_phone, order.is_credit, order.user_id, order.status,
      order.subtotal_ex_vat_kobo, order.vat_kobo, order.total_kobo,
      order.payment_method, order.note, order.created_at, null, null, order.updated_at,
    ],
  );

  const items: (OrderItem & { name: string })[] = [];
  for (const line of input.lines) {
    const item: OrderItem = {
      id: uuidv7(),
      order_id: orderId,
      product_id: line.product_id,
      qty: line.qty,
      unit_price_kobo: line.unit_price_kobo,
      line_total_kobo: lineTotalKobo(line.unit_price_kobo, line.qty),
    };
    await db.execute(
      "INSERT INTO order_items (id, order_id, product_id, qty, unit_price_kobo, line_total_kobo) VALUES (?, ?, ?, ?, ?, ?)",
      [item.id, item.order_id, item.product_id, item.qty, item.unit_price_kobo, item.line_total_kobo],
    );
    await enqueue(db, "order_item", item);
    items.push({ ...item, name: line.name });
  }

  // Full-mirror: pending orders replicate so an admin on another device can
  // approve them. (Stock still only moves at release.)
  await enqueue(db, "order", order);
  await writeAudit(db, user.id, "order.raise", "orders", order.order_no);
  return { order, items, raisedByName: user.full_name, releasedByName: null };
}

/** Items on an order whose quantity exceeds the stock currently on hand.
 *  Returned as human-readable strings; empty when everything is in stock. */
export async function orderShortfalls(db: Database, orderId: string): Promise<string[]> {
  const items = await db.select<OrderItem[]>("SELECT * FROM order_items WHERE order_id = ?", [orderId]);
  const shortfalls: string[] = [];
  for (const item of items) {
    const p = await db.select<{ name: string; qty_on_hand: number }[]>(
      "SELECT name, qty_on_hand FROM products WHERE id = ?",
      [item.product_id],
    );
    if (!p[0] || p[0].qty_on_hand < item.qty) {
      shortfalls.push(`${p[0]?.name ?? item.product_id} (have ${p[0]?.qty_on_hand ?? 0}, need ${item.qty})`);
    }
  }
  return shortfalls;
}

/**
 * Release stock for a pending order: decrement inventory, write 'sale' movements,
 * mark the order released, and queue everything for sync. Stock short of the
 * order is only a warning the caller must opt past with `allowShortfall`.
 */
export async function releaseOrder(
  db: Database,
  user: SessionUser,
  orderId: string,
  allowShortfall = false,
): Promise<Order> {
  const orders = await db.select<Order[]>("SELECT * FROM orders WHERE id = ?", [orderId]);
  const order = orders[0];
  if (!order) throw new Error("Order not found.");
  if (user.role !== "admin" && !user.can_approve) throw new Error("You're not allowed to approve orders — ask the admin.");
  if (order.status !== "pending") throw new Error(`Order is already ${order.status}.`);

  const items = await db.select<OrderItem[]>("SELECT * FROM order_items WHERE order_id = ?", [orderId]);

  if (!allowShortfall) {
    const shortfalls = await orderShortfalls(db, orderId);
    if (shortfalls.length > 0) {
      throw new Error(`Not enough stock to release: ${shortfalls.join("; ")}`);
    }
  }

  const now = new Date().toISOString();
  // Monotonic so the approval always wins last-write-wins over the raise, even
  // when this device's clock lags the one that raised the order.
  const updatedAt = nextUpdatedAt(order.updated_at);

  for (const item of items) {
    // Lock in the cost of goods sold: the weighted-average purchase cost at this
    // moment. Stored on the sale so profit never shifts when prices change later.
    const cogs = await avgPurchaseCost(db, item.product_id, now);
    const movement: StockMovement = {
      id: uuidv7(),
      location_id: DEFAULT_LOCATION_ID,
      product_id: item.product_id,
      type: "sale",
      qty_delta: -item.qty,
      unit_cost_kobo: cogs,
      reason: null,
      order_id: order.id,
      user_id: user.id,
      created_at: now,
    };
    await db.execute(
      "INSERT INTO stock_movements (id, location_id, product_id, type, qty_delta, unit_cost_kobo, reason, order_id, user_id, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [movement.id, movement.location_id, movement.product_id, movement.type, movement.qty_delta, cogs, null, movement.order_id, movement.user_id, movement.created_at],
    );
    await db.execute("UPDATE products SET qty_on_hand = qty_on_hand + ? WHERE id = ?", [
      movement.qty_delta,
      item.product_id,
    ]);
    await enqueue(db, "order_item", item);
    await enqueue(db, "stock_movement", movement);
  }

  const released: Order = { ...order, status: "released", released_at: now, released_by: user.id, updated_at: updatedAt };
  await db.execute(
    "UPDATE orders SET status = 'released', released_at = ?, released_by = ?, updated_at = ? WHERE id = ?",
    [now, user.id, updatedAt, order.id],
  );
  await enqueue(db, "order", released);
  await writeAudit(db, user.id, "order.release", "orders", order.order_no);

  return released;
}

export async function cancelOrder(db: Database, user: SessionUser, orderId: string): Promise<void> {
  const orders = await db.select<Order[]>("SELECT * FROM orders WHERE id = ?", [orderId]);
  const order = orders[0];
  if (!order) throw new Error("Order not found.");
  if (order.status !== "pending") throw new Error("Only pending orders can be cancelled.");
  const updatedAt = nextUpdatedAt(order.updated_at);
  const cancelled: Order = { ...order, status: "cancelled", updated_at: updatedAt };
  await db.execute("UPDATE orders SET status = 'cancelled', updated_at = ? WHERE id = ?", [updatedAt, orderId]);
  await enqueue(db, "order", cancelled);
  await writeAudit(db, user.id, "order.cancel", "orders", order.order_no);
}

/** Orders raised today (any status), newest first. Pass userId to scope to one
 *  salesperson (so people sharing a laptop don't see each other's orders). */
export async function listTodayOrders(db: Database, userId?: string): Promise<Order[]> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (userId) {
    return db.select<Order[]>(
      "SELECT * FROM orders WHERE created_at >= ? AND user_id = ? ORDER BY created_at DESC",
      [start.toISOString(), userId],
    );
  }
  return db.select<Order[]>(
    "SELECT * FROM orders WHERE created_at >= ? ORDER BY created_at DESC",
    [start.toISOString()],
  );
}

export interface ReceiptRow extends Order {
  raised_by_name: string | null;
}

export interface ReceiptQuery {
  userId?: string;   // scope to one salesperson (omit for admin = everyone)
  from?: string;     // ISO lower bound on created_at (inclusive)
  to?: string;       // ISO upper bound on created_at (inclusive)
  limit?: number;    // page size
  offset?: number;   // rows to skip (for "load more")
}

/** Receipts archive: released + pending orders, newest first, within an optional
 *  date range and paged via limit/offset. Admin (no userId) sees every device's;
 *  a salesperson passes their own id. Cancelled orders are excluded. */
export async function listReceipts(db: Database, opts: ReceiptQuery = {}): Promise<ReceiptRow[]> {
  const limit = opts.limit ?? 100;
  const offset = opts.offset ?? 0;
  const clauses = ["o.status IN ('pending', 'released')"];
  const params: unknown[] = [];
  if (opts.from) { clauses.push("o.created_at >= ?"); params.push(opts.from); }
  if (opts.to) { clauses.push("o.created_at <= ?"); params.push(opts.to); }
  if (opts.userId) { clauses.push("o.user_id = ?"); params.push(opts.userId); }
  params.push(limit, offset);
  return db.select<ReceiptRow[]>(
    `SELECT o.*, u.full_name AS raised_by_name
     FROM orders o
     LEFT JOIN users u ON u.id = o.user_id
     WHERE ${clauses.join(" AND ")}
     ORDER BY o.created_at DESC
     LIMIT ? OFFSET ?`,
    params,
  );
}

export async function getOrderWithItems(db: Database, orderId: string): Promise<OrderWithItems | null> {
  const orders = await db.select<Order[]>("SELECT * FROM orders WHERE id = ?", [orderId]);
  if (!orders[0]) return null;
  const items = await db.select<(OrderItem & { name: string })[]>(
    "SELECT oi.*, p.name AS name FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?",
    [orderId],
  );
  const names = await db.select<{ raised: string | null; released: string | null }[]>(
    "SELECT ru.full_name AS raised, lu.full_name AS released FROM orders o " +
      "LEFT JOIN users ru ON ru.id = o.user_id LEFT JOIN users lu ON lu.id = o.released_by WHERE o.id = ?",
    [orderId],
  );
  return {
    order: orders[0],
    items,
    raisedByName: names[0]?.raised ?? null,
    releasedByName: names[0]?.released ?? null,
  };
}
