import type { Database } from "./db.js";
import { enqueue } from "./outbox.js";
import {
  hashPassword,
  uuidv7,
  nairaToKobo,
  DEFAULT_LOCATION_ID,
  type Role,
} from "@tissue/shared";

// ---------------------------------------------------------------------------
// DEFAULT LOGIN PINs — CHANGE THESE BEFORE HANDOVER TO TIMSUR FARMS.
// (A "change PIN" screen is a planned upgrade; for now edit here and re-seed,
//  or update the users row directly.)
// ---------------------------------------------------------------------------
const SEED_USERS: { full_name: string; username: string; role: Role; pin: string }[] = [
  { full_name: "Mr. Timchang Gambo", username: "timchang", role: "admin", pin: "4821" },
  { full_name: "Nanna Lipdo", username: "nanna", role: "salesperson", pin: "1750" },
];

// Illustrative products so the app is usable on first run — replace with the
// real Timsur Farms catalogue (names end in "(sample)" to flag them).
const SAMPLE_PRODUCTS = [
  { name: "Crate of Eggs (sample)", category: "Poultry", sell: 4500, cost: 3600, low: 10, stock: 40 },
  { name: "Bag of Feed 25kg (sample)", category: "Feed", sell: 18500, cost: 16000, low: 5, stock: 25 },
  { name: "Broiler, live (sample)", category: "Poultry", sell: 6500, cost: 5200, low: 8, stock: 30 },
];

/** Seed staff accounts and sample products the first time the app runs. */
export async function seedIfEmpty(db: Database): Promise<void> {
  const existing = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM users");
  if ((existing[0]?.n ?? 0) > 0) return;

  const now = new Date().toISOString();
  let adminId = "";

  for (const u of SEED_USERS) {
    const id = uuidv7();
    if (u.role === "admin") adminId = id;
    const pin_hash = await hashPassword(u.pin);
    const row = {
      id,
      location_id: DEFAULT_LOCATION_ID,
      full_name: u.full_name,
      username: u.username,
      role: u.role,
      pin_hash,
      active: 1 as const,
      created_at: now,
      updated_at: now,
    };
    await db.execute(
      "INSERT INTO users (id, location_id, full_name, username, role, pin_hash, active, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [row.id, row.location_id, row.full_name, row.username, row.role, row.pin_hash, row.active, row.created_at, row.updated_at],
    );
    await enqueue(db, "user", row);
  }

  for (const p of SAMPLE_PRODUCTS) {
    const productId = uuidv7();
    const product = {
      id: productId,
      location_id: DEFAULT_LOCATION_ID,
      name: p.name,
      category: p.category,
      sku: null as string | null,
      cost_price_kobo: nairaToKobo(p.cost),
      sell_price_kobo: nairaToKobo(p.sell),
      low_stock_level: p.low,
      qty_on_hand: p.stock,
      active: 1 as const,
      created_at: now,
      updated_at: now,
    };
    await db.execute(
      "INSERT INTO products (id, location_id, name, category, sku, cost_price_kobo, sell_price_kobo, low_stock_level, qty_on_hand, active, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [product.id, product.location_id, product.name, product.category, product.sku, product.cost_price_kobo, product.sell_price_kobo, product.low_stock_level, product.qty_on_hand, product.active, product.created_at, product.updated_at],
    );
    // Opening-stock movement so the ledger explains the quantity on hand.
    const movement = {
      id: uuidv7(),
      location_id: DEFAULT_LOCATION_ID,
      product_id: productId,
      type: "in" as const,
      qty_delta: p.stock,
      unit_cost_kobo: nairaToKobo(p.cost),
      reason: "opening stock",
      order_id: null as string | null,
      user_id: adminId,
      created_at: now,
    };
    await db.execute(
      "INSERT INTO stock_movements (id, location_id, product_id, type, qty_delta, unit_cost_kobo, reason, order_id, user_id, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [movement.id, movement.location_id, movement.product_id, movement.type, movement.qty_delta, movement.unit_cost_kobo, movement.reason, null, movement.user_id, movement.created_at],
    );
    await enqueue(db, "product", product);
    await enqueue(db, "stock_movement", movement);
  }
}
