import type { Database } from "./db.js";
import type { Order } from "@tissue/shared";

// The admin report suite now lives in @tissue/shared (shared with the cloud
// dashboard). This file keeps only the salesperson's own daily view.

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
  vat_kobo: number;
  cash_kobo: number;
  transfer_kobo: number;
  pos_kobo: number;
  orders: Order[];
}

/** Daily sales report: released orders for the given day.
 *  Pass userId to scope to one salesperson (their own sales / cash handover). */
export async function dailySales(db: Database, date: Date, userId?: string): Promise<DailySales> {
  const { start, end } = dayBounds(date);
  const where = userId
    ? "status = 'released' AND released_at BETWEEN ? AND ? AND user_id = ?"
    : "status = 'released' AND released_at BETWEEN ? AND ?";
  const params = userId ? [start, end, userId] : [start, end];
  const orders = await db.select<Order[]>(
    `SELECT * FROM orders WHERE ${where} ORDER BY released_at DESC`,
    params,
  );
  let revenue_kobo = 0, vat_kobo = 0, cash_kobo = 0, transfer_kobo = 0, pos_kobo = 0;
  for (const o of orders) {
    revenue_kobo += o.total_kobo;
    vat_kobo += o.vat_kobo;
    if (o.payment_method === "transfer") transfer_kobo += o.total_kobo;
    else if (o.payment_method === "pos") pos_kobo += o.total_kobo;
    else cash_kobo += o.total_kobo; // cash or unspecified
  }
  return { count: orders.length, revenue_kobo, vat_kobo, cash_kobo, transfer_kobo, pos_kobo, orders };
}
