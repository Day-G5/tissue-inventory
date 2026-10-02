import type { Database } from "./db.js";
import { enqueue } from "./outbox.js";
import { nextUpdatedAt } from "../lib/time.js";
import { uuidv7, DEFAULT_LOCATION_ID, DEFAULT_VAT_BPS, type Product } from "@tissue/shared";

export async function listProducts(db: Database, includeInactive = false): Promise<Product[]> {
  const where = includeInactive ? "" : "WHERE active = 1";
  return db.select<Product[]>(`SELECT * FROM products ${where} ORDER BY name`);
}

export interface NewProduct {
  name: string;
  brand?: string | null;
  category?: string | null;
  item_code?: string | null;
  barcode?: string | null;
  unit_in_bundle?: number | null;
  sell_price_kobo: number; // bundle price EX-VAT
  cost_price_kobo: number;
  rsp_kobo?: number | null;
  vat_rate_bps?: number;
  low_stock_level: number;
}

export async function createProduct(db: Database, input: NewProduct): Promise<Product> {
  const now = new Date().toISOString();
  const product: Product = {
    id: uuidv7(),
    location_id: DEFAULT_LOCATION_ID,
    name: input.name.trim(),
    category: input.category?.trim() || null,
    sku: null,
    brand: input.brand?.trim() || null,
    item_code: input.item_code?.trim() || null,
    barcode: input.barcode?.trim() || null,
    unit_in_bundle: input.unit_in_bundle ?? null,
    rsp_kobo: input.rsp_kobo ?? null,
    vat_rate_bps: input.vat_rate_bps ?? DEFAULT_VAT_BPS,
    cost_price_kobo: input.cost_price_kobo,
    sell_price_kobo: input.sell_price_kobo,
    low_stock_level: input.low_stock_level,
    qty_on_hand: 0,
    active: 1,
    created_at: now,
    updated_at: now,
  };
  await insertProduct(db, product);
  await enqueue(db, "product", product);
  return product;
}

/** Insert a fully-formed product row (used by createProduct and the seeder). */
export async function insertProduct(db: Database, p: Product): Promise<void> {
  await db.execute(
    "INSERT INTO products (id, location_id, name, category, sku, brand, item_code, barcode, unit_in_bundle, rsp_kobo, vat_rate_bps, cost_price_kobo, sell_price_kobo, low_stock_level, qty_on_hand, active, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      p.id, p.location_id, p.name, p.category ?? null, p.sku ?? null, p.brand ?? null,
      p.item_code ?? null, p.barcode ?? null, p.unit_in_bundle ?? null, p.rsp_kobo ?? null,
      p.vat_rate_bps, p.cost_price_kobo, p.sell_price_kobo, p.low_stock_level,
      p.qty_on_hand, p.active, p.created_at, p.updated_at,
    ],
  );
}

export interface ProductEdit {
  name: string;
  brand?: string | null;
  category?: string | null;
  unit_in_bundle?: number | null;
  sell_price_kobo: number; // ex-VAT bundle price
  cost_price_kobo: number;
  rsp_kobo?: number | null;
  low_stock_level: number;
}

/** Edit catalogue fields (e.g. update a price as prices change). */
export async function updateProduct(db: Database, id: string, edit: ProductEdit): Promise<void> {
  const prev = await db.select<{ updated_at: string }[]>("SELECT updated_at FROM products WHERE id = ?", [id]);
  const now = nextUpdatedAt(prev[0]?.updated_at);
  await db.execute(
    "UPDATE products SET name = ?, brand = ?, category = ?, unit_in_bundle = ?, sell_price_kobo = ?, cost_price_kobo = ?, rsp_kobo = ?, low_stock_level = ?, updated_at = ? WHERE id = ?",
    [
      edit.name.trim(), edit.brand?.trim() || null, edit.category?.trim() || null,
      edit.unit_in_bundle ?? null, edit.sell_price_kobo, edit.cost_price_kobo,
      edit.rsp_kobo ?? null, edit.low_stock_level, now, id,
    ],
  );
  const rows = await db.select<Product[]>("SELECT * FROM products WHERE id = ?", [id]);
  if (rows[0]) await enqueue(db, "product", rows[0]);
}
