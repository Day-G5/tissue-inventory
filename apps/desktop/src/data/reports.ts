import type { Database } from "./db.js";
import type { Order, Product } from "@tissue/shared";

function dayBounds(date: Date): { start: string; end: string } {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);
  return { start: start.toISOString(), end: end.toISOString() };
}

export interface DailySales {
  count: number;
  revenue_kobo: number;
  orders: Order[];
}

/** Daily sales report: released orders for the given day. */
export async function dailySales(db: Database, date: Date): Promise<DailySales> {
  const { start, end } = dayBounds(date);
  const orders = await db.select<Order[]>(
    "SELECT * FROM orders WHERE status = 'released' AND released_at BETWEEN ? AND ? ORDER BY released_at DESC",
    [start, end],
  );
  const revenue_kobo = orders.reduce((sum, o) => sum + o.total_kobo, 0);
  return { count: orders.length, revenue_kobo, orders };
}

export interface StockBalanceRow extends Product {
  low: boolean;
}

/** Daily stock-balance report: current quantity on hand per active product. */
export async function stockBalance(db: Database): Promise<StockBalanceRow[]> {
  const products = await db.select<Product[]>(
    "SELECT * FROM products WHERE active = 1 ORDER BY name",
  );
  return products.map((p) => ({ ...p, low: p.qty_on_hand <= p.low_stock_level }));
}
