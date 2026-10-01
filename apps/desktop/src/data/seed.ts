import type { Database } from "./db.js";
import { enqueue } from "./outbox.js";
import { insertProduct } from "./products.js";
import { CATALOGUE } from "./catalogue.js";
import {
  hashPassword,
  uuidv7,
  nairaToKobo,
  DEFAULT_LOCATION_ID,
  DEFAULT_VAT_BPS,
  type Role,
  type Product,
} from "@tissue/shared";

// ---------------------------------------------------------------------------
// DEFAULT LOGIN PINs — CHANGE THESE BEFORE HANDOVER TO TIMSUR FARMS.
// ---------------------------------------------------------------------------
const SEED_USERS: { full_name: string; username: string; role: Role; pin: string }[] = [
  { full_name: "Mr. Timchang Gambo", username: "timchang", role: "admin", pin: "4821" },
  { full_name: "Nanna Lipdo", username: "nanna", role: "salesperson", pin: "1750" },
];

const DEFAULT_LOW_STOCK = 5;

/** Seed staff accounts and the Boulos/Belimpex catalogue on first run. */
export async function seedIfEmpty(db: Database): Promise<void> {
  const existing = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM users");
  if ((existing[0]?.n ?? 0) > 0) return;

  const now = new Date().toISOString();

  for (const u of SEED_USERS) {
    const row = {
      id: uuidv7(),
      location_id: DEFAULT_LOCATION_ID,
      full_name: u.full_name,
      username: u.username,
      role: u.role,
      pin_hash: await hashPassword(u.pin),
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

  // Load the real catalogue. Prices from the lists are naira; stored ex-VAT.
  // Opening stock is 0 — quantities are entered via Stock-In.
  for (const item of CATALOGUE) {
    const product: Product = {
      id: uuidv7(),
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
      cost_price_kobo: 0, // Timsur's purchase cost — set later if known
      sell_price_kobo: item.bundle_ex_vat != null ? nairaToKobo(item.bundle_ex_vat) : 0,
      low_stock_level: DEFAULT_LOW_STOCK,
      qty_on_hand: 0,
      active: 1,
      created_at: now,
      updated_at: now,
    };
    await insertProduct(db, product);
    await enqueue(db, "product", product);
  }
}
