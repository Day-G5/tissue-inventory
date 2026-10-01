import type { Database } from "./db.js";
import { enqueue } from "./outbox.js";
import { uuidv7, DEFAULT_LOCATION_ID, type Product } from "@tissue/shared";

export async function listProducts(db: Database, includeInactive = false): Promise<Product[]> {
  const where = includeInactive ? "" : "WHERE active = 1";
  return db.select<Product[]>(`SELECT * FROM products ${where} ORDER BY name`);
}

export interface NewProduct {
  name: string;
  category?: string | null;
  sell_price_kobo: number;
  cost_price_kobo: number;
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
    cost_price_kobo: input.cost_price_kobo,
    sell_price_kobo: input.sell_price_kobo,
    low_stock_level: input.low_stock_level,
    qty_on_hand: 0,
    active: 1,
    created_at: now,
    updated_at: now,
  };
  await db.execute(
    "INSERT INTO products (id, location_id, name, category, sku, cost_price_kobo, sell_price_kobo, low_stock_level, qty_on_hand, active, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      product.id, product.location_id, product.name, product.category, product.sku,
      product.cost_price_kobo, product.sell_price_kobo, product.low_stock_level,
      product.qty_on_hand, product.active, product.created_at, product.updated_at,
    ],
  );
  await enqueue(db, "product", product);
  return product;
}

export interface ProductEdit {
  name: string;
  category?: string | null;
  sell_price_kobo: number;
  cost_price_kobo: number;
  low_stock_level: number;
}

/** Edit catalogue fields (e.g. update a price as prices change). */
export async function updateProduct(db: Database, id: string, edit: ProductEdit): Promise<void> {
  const now = new Date().toISOString();
  await db.execute(
    "UPDATE products SET name = ?, category = ?, sell_price_kobo = ?, cost_price_kobo = ?, low_stock_level = ?, updated_at = ? WHERE id = ?",
    [edit.name.trim(), edit.category?.trim() || null, edit.sell_price_kobo, edit.cost_price_kobo, edit.low_stock_level, now, id],
  );
  const rows = await db.select<Product[]>("SELECT * FROM products WHERE id = ?", [id]);
  if (rows[0]) await enqueue(db, "product", rows[0]);
}
