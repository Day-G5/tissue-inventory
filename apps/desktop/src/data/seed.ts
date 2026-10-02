import type { Database, StepFn } from "./db.js";
import { CATALOGUE } from "./catalogue.js";
import { getState, setState } from "./settings.js";
import {
  hashPassword,
  seedUserId,
  seedProductId,
  nairaToKobo,
  DEFAULT_LOCATION_ID,
  DEFAULT_VAT_BPS,
  type Role,
  type Product,
  type User,
} from "@tissue/shared";

// ---------------------------------------------------------------------------
// DEFAULT LOGIN PINs — CHANGE THESE BEFORE HANDOVER TO TIMSUR FARMS.
// ---------------------------------------------------------------------------
const SEED_USERS: { full_name: string; username: string; role: Role; pin: string }[] = [
  { full_name: "Mr. Timchang Gambo", username: "timchang", role: "admin", pin: "4821" },
  { full_name: "Nanna Lipdo", username: "nanna", role: "salesperson", pin: "1750" },
];

const DEFAULT_LOW_STOCK = 5;

/** Insert many rows using chunked multi-row INSERTs (few round-trips). */
async function insertMany(
  db: Database,
  table: string,
  columns: string[],
  rows: unknown[][],
  chunk: number,
): Promise<void> {
  if (rows.length === 0) return;
  const rowPlaceholder = `(${columns.map(() => "?").join(", ")})`;
  for (let i = 0; i < rows.length; i += chunk) {
    const slice = rows.slice(i, i + chunk);
    const sql =
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES ` +
      slice.map(() => rowPlaceholder).join(", ");
    await db.execute(sql, slice.flat());
  }
}

const SEED_DONE_KEY = "seed_done";

/**
 * Seed staff accounts and the Boulos/Belimpex catalogue on first run.
 * Gated by a completion marker written LAST, so a run that was interrupted
 * mid-seed is detected and redone cleanly (no half-seeded state, no duplicates).
 */
export async function seedIfEmpty(db: Database, onStep: StepFn = () => {}): Promise<void> {
  onStep("Checking setup…");
  if (await getState(db, SEED_DONE_KEY)) return;

  // Marker absent -> first run or an interrupted seed. Start from a clean slate.
  onStep("Preparing data…");
  for (const t of ["order_items", "stock_movements", "orders", "products", "users"]) {
    await db.execute(`DELETE FROM ${t}`);
  }

  const now = new Date().toISOString();

  // --- Staff ---
  onStep("Setting up staff…");
  const users: User[] = [];
  for (const u of SEED_USERS) {
    users.push({
      id: seedUserId(u.username),
      location_id: DEFAULT_LOCATION_ID,
      full_name: u.full_name,
      username: u.username,
      role: u.role,
      pin_hash: await hashPassword(u.pin),
      active: 1,
      can_approve: 0,
      created_at: now,
      updated_at: now,
    });
  }

  // --- Products (from the real catalogue; opening stock 0) ---
  onStep(`Loading catalogue (${CATALOGUE.length} products)…`);
  const products: Product[] = CATALOGUE.map((item) => ({
    id: seedProductId(item.supplier, item.name),
    location_id: DEFAULT_LOCATION_ID,
    name: item.name,
    category: item.category || null,
    sku: null,
    brand: item.supplier || null,
    item_code: item.code || null,
    barcode: item.barcode || null,
    unit_in_bundle: item.unit_in_bundle ?? null,
    rsp_kobo: item.rsp != null ? nairaToKobo(item.rsp) : null,
    vat_rate_bps: DEFAULT_VAT_BPS,
    cost_price_kobo: 0, // captured at Stock-In
    sell_price_kobo: item.bundle_ex_vat != null ? nairaToKobo(item.bundle_ex_vat) : 0,
    low_stock_level: DEFAULT_LOW_STOCK,
    qty_on_hand: 0,
    active: 1,
    created_at: now,
    updated_at: now,
  }));

  const USER_COLS = ["id", "location_id", "full_name", "username", "role", "pin_hash", "active", "can_approve", "created_at", "updated_at"];
  const PRODUCT_COLS = ["id", "location_id", "name", "category", "sku", "brand", "item_code", "barcode", "unit_in_bundle", "rsp_kobo", "vat_rate_bps", "cost_price_kobo", "sell_price_kobo", "low_stock_level", "qty_on_hand", "active", "created_at", "updated_at"];

  await insertMany(db, "users", USER_COLS, users.map((u) => USER_COLS.map((c) => (u as Record<string, unknown>)[c] ?? null)), 100);
  await insertMany(db, "products", PRODUCT_COLS, products.map((p) => PRODUCT_COLS.map((c) => (p as Record<string, unknown>)[c] ?? null)), 30);

  // NOTE: the seeded catalogue is NOT queued for sync — the cloud is seeded from
  // the same source, so pushing it up would be redundant. Only changes the shop
  // makes from here (sales, stock, price edits, new products) are queued.
  onStep("Finalising setup…");
  await setState(db, SEED_DONE_KEY, now);
}
