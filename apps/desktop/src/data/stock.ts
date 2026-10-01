import type { Database } from "./db.js";
import type { SessionUser } from "./auth.js";
import { enqueue } from "./outbox.js";
import { writeAudit } from "./audit.js";
import { uuidv7, DEFAULT_LOCATION_ID, type StockMovement } from "@tissue/shared";

export interface ReceiveStockInput {
  product_id: string;
  qty: number;
  unit_cost_kobo?: number | null;
}

/** Receive stock (data-entry). Writes an 'in' movement and bumps qty on hand. */
export async function receiveStock(db: Database, user: SessionUser, input: ReceiveStockInput): Promise<void> {
  if (input.qty <= 0) throw new Error("Quantity must be greater than zero.");

  const movement: StockMovement = {
    id: uuidv7(),
    location_id: DEFAULT_LOCATION_ID,
    product_id: input.product_id,
    type: "in",
    qty_delta: input.qty,
    unit_cost_kobo: input.unit_cost_kobo ?? null,
    reason: null,
    order_id: null,
    user_id: user.id,
    created_at: new Date().toISOString(),
  };
  await db.execute(
    "INSERT INTO stock_movements (id, location_id, product_id, type, qty_delta, unit_cost_kobo, reason, order_id, user_id, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [movement.id, movement.location_id, movement.product_id, movement.type, movement.qty_delta, movement.unit_cost_kobo, null, null, movement.user_id, movement.created_at],
  );
  await db.execute("UPDATE products SET qty_on_hand = qty_on_hand + ? WHERE id = ?", [
    movement.qty_delta,
    input.product_id,
  ]);
  await enqueue(db, "stock_movement", movement);
  await writeAudit(db, user.id, "stock.in", "products", `${input.product_id} +${input.qty}`);
}

export interface RemoveStockInput {
  product_id: string;
  qty: number;
  reason: string; // damage / return / correction / etc.
}

/** Non-sale removal (damage, returns, corrections). Writes an 'out' movement. */
export async function removeStock(db: Database, user: SessionUser, input: RemoveStockInput): Promise<void> {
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

  const movement: StockMovement = {
    id: uuidv7(),
    location_id: DEFAULT_LOCATION_ID,
    product_id: input.product_id,
    type: "out",
    qty_delta: -input.qty,
    unit_cost_kobo: null,
    reason: input.reason.trim(),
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
  await writeAudit(db, user.id, "stock.out", "products", `${input.product_id} -${input.qty} (${input.reason})`);
}
