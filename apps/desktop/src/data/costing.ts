import type { Database } from "./db.js";

/**
 * Weighted-average PURCHASE cost of a product, in kobo — the average price paid
 * across all costed stock-in movements (optionally only those up to `asOf`).
 * This is the cost basis used for profit/loss, kept separate from the product's
 * headline `cost_price_kobo` (which tracks the latest/market price for pricing).
 *
 * Falls back to the product's current cost_price_kobo when there's no costed
 * purchase history yet (e.g. seeded opening stock), so a sale never shows zero
 * cost. Stamped onto each sale at release so the sale's cost is locked forever.
 */
export async function avgPurchaseCost(db: Database, productId: string, asOf?: string): Promise<number> {
  const clause = asOf ? "AND created_at <= ?" : "";
  const params = asOf ? [productId, asOf] : [productId];
  const rows = await db.select<{ totqty: number | null; totval: number | null }[]>(
    `SELECT SUM(qty_delta) AS totqty, SUM(qty_delta * unit_cost_kobo) AS totval
     FROM stock_movements
     WHERE product_id = ? AND type = 'in' AND unit_cost_kobo IS NOT NULL ${clause}`,
    params,
  );
  const totqty = rows[0]?.totqty ?? 0;
  const totval = rows[0]?.totval ?? 0;
  if (totqty && totqty > 0) return Math.round(totval / totqty);

  const p = await db.select<{ cost_price_kobo: number }[]>(
    "SELECT cost_price_kobo FROM products WHERE id = ?",
    [productId],
  );
  return p[0]?.cost_price_kobo ?? 0;
}
