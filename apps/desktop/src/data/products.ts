import type { Database } from "./db.js";
import { enqueue } from "./outbox.js";
import { writeAudit } from "./audit.js";
import { nextUpdatedAt } from "../lib/time.js";
import { uuidv7, DEFAULT_LOCATION_ID, DEFAULT_VAT_BPS, formatNaira, type Product } from "@tissue/shared";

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
  sell_price_kobo: number; // flat bundle selling price
  cost_price_kobo: number;
  vat_rate_bps?: number;
  low_stock_level: number;
}

export async function createProduct(db: Database, actorId: string, input: NewProduct): Promise<Product> {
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
  await writeAudit(db, actorId, "product.create", "products",
    `${product.name} — sell ${formatNaira(product.sell_price_kobo)}, cost ${formatNaira(product.cost_price_kobo)}`);
  return product;
}

/** Insert a fully-formed product row (used by createProduct and the seeder). */
export async function insertProduct(db: Database, p: Product): Promise<void> {
  await db.execute(
    "INSERT INTO products (id, location_id, name, category, sku, brand, item_code, barcode, unit_in_bundle, vat_rate_bps, cost_price_kobo, sell_price_kobo, low_stock_level, qty_on_hand, active, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      p.id, p.location_id, p.name, p.category ?? null, p.sku ?? null, p.brand ?? null,
      p.item_code ?? null, p.barcode ?? null, p.unit_in_bundle ?? null,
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
  sell_price_kobo: number; // flat bundle selling price
  cost_price_kobo: number;
  low_stock_level: number;
}

/** Edit catalogue fields (e.g. update a price as prices change). Every edit is
 *  recorded in the audit log with before→after values for accountability. */
export async function updateProduct(db: Database, actorId: string, id: string, edit: ProductEdit): Promise<void> {
  const before = (await db.select<Product[]>("SELECT * FROM products WHERE id = ?", [id]))[0];
  const now = nextUpdatedAt(before?.updated_at);
  await db.execute(
    "UPDATE products SET name = ?, brand = ?, category = ?, unit_in_bundle = ?, sell_price_kobo = ?, cost_price_kobo = ?, low_stock_level = ?, updated_at = ? WHERE id = ?",
    [
      edit.name.trim(), edit.brand?.trim() || null, edit.category?.trim() || null,
      edit.unit_in_bundle ?? null, edit.sell_price_kobo, edit.cost_price_kobo,
      edit.low_stock_level, now, id,
    ],
  );
  const rows = await db.select<Product[]>("SELECT * FROM products WHERE id = ?", [id]);
  if (rows[0]) await enqueue(db, "product", rows[0]);

  // Audit the change, spelling out what actually changed (prices especially).
  const changes: string[] = [];
  if (before) {
    const money = (a: number, b: number, label: string) => {
      if (a !== b) changes.push(`${label} ${formatNaira(a)}→${formatNaira(b)}`);
    };
    const text = (a: unknown, b: unknown, label: string) => {
      if ((a ?? "") !== (b ?? "")) changes.push(`${label} “${a ?? "—"}”→“${b ?? "—"}”`);
    };
    text(before.name, edit.name.trim(), "name");
    text(before.brand, edit.brand?.trim() || null, "brand");
    text(before.category, edit.category?.trim() || null, "category");
    money(before.sell_price_kobo, edit.sell_price_kobo, "sell");
    money(before.cost_price_kobo, edit.cost_price_kobo, "cost");
    if ((before.unit_in_bundle ?? null) !== (edit.unit_in_bundle ?? null)) changes.push(`bundle ${before.unit_in_bundle ?? "—"}→${edit.unit_in_bundle ?? "—"}`);
    if (before.low_stock_level !== edit.low_stock_level) changes.push(`reorder ${before.low_stock_level}→${edit.low_stock_level}`);
  }
  const name = edit.name.trim();
  await writeAudit(db, actorId, "product.edit", "products",
    changes.length ? `${name}: ${changes.join("; ")}` : `${name}: saved (no value changes)`);
}
