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

export interface StockBalanceRow extends Product {
  low: boolean;
  avg_cost_kobo: number; // weighted-average purchase cost (book value basis)
}

/** Daily stock-balance report: quantity on hand per active product, with both
 *  the weighted-average purchase cost (book value) and the latest/current cost
 *  (replacement value) available for valuation. */
export async function stockBalance(db: Database): Promise<StockBalanceRow[]> {
  const products = await db.select<(Product & { avg_cost_raw: number | null })[]>(
    `SELECT p.*,
            (SELECT SUM(m.qty_delta * m.unit_cost_kobo) * 1.0 / NULLIF(SUM(m.qty_delta), 0)
             FROM stock_movements m
             WHERE m.product_id = p.id AND m.type = 'in' AND m.unit_cost_kobo IS NOT NULL) AS avg_cost_raw
     FROM products p WHERE p.active = 1 ORDER BY p.name`,
  );
  return products.map(({ avg_cost_raw, ...p }) => ({
    ...p,
    low: p.qty_on_hand <= p.low_stock_level,
    // Fall back to the current cost price when there's no costed purchase history.
    avg_cost_kobo: avg_cost_raw != null ? Math.round(avg_cost_raw) : p.cost_price_kobo,
  }));
}

// ---------------------------------------------------------------------------
// Date-range reports (admin). `start`/`end` are ISO instants; sales use
// released_at, stock/audit use created_at.
// ---------------------------------------------------------------------------

export interface Range { start: string; end: string }

const SALES = "status = 'released' AND released_at BETWEEN ? AND ?";

export interface SalesSummaryRow {
  n: number; total: number; sub: number; vat: number;
  cash: number; transfer: number; pos: number;
}
export async function salesSummary(db: Database, r: Range): Promise<SalesSummaryRow> {
  const rows = await db.select<SalesSummaryRow[]>(
    `SELECT COUNT(*) AS n,
            COALESCE(SUM(total_kobo),0) AS total,
            COALESCE(SUM(subtotal_ex_vat_kobo),0) AS sub,
            COALESCE(SUM(vat_kobo),0) AS vat,
            COALESCE(SUM(CASE WHEN payment_method IS NULL OR payment_method='cash' THEN total_kobo END),0) AS cash,
            COALESCE(SUM(CASE WHEN payment_method='transfer' THEN total_kobo END),0) AS transfer,
            COALESCE(SUM(CASE WHEN payment_method='pos' THEN total_kobo END),0) AS pos
     FROM orders WHERE ${SALES}`,
    [r.start, r.end],
  );
  return rows[0] ?? { n: 0, total: 0, sub: 0, vat: 0, cash: 0, transfer: 0, pos: 0 };
}

export interface StaffSalesRow {
  user_id: string; full_name: string; n: number; total: number;
  cash: number; transfer: number; pos: number;
}
export async function salesByStaff(db: Database, r: Range): Promise<StaffSalesRow[]> {
  return db.select<StaffSalesRow[]>(
    `SELECT u.id AS user_id, u.full_name, COUNT(o.id) AS n,
            COALESCE(SUM(o.total_kobo),0) AS total,
            COALESCE(SUM(CASE WHEN o.payment_method IS NULL OR o.payment_method='cash' THEN o.total_kobo END),0) AS cash,
            COALESCE(SUM(CASE WHEN o.payment_method='transfer' THEN o.total_kobo END),0) AS transfer,
            COALESCE(SUM(CASE WHEN o.payment_method='pos' THEN o.total_kobo END),0) AS pos
     FROM orders o JOIN users u ON u.id = o.user_id
     WHERE o.${SALES}
     GROUP BY u.id ORDER BY total DESC`,
    [r.start, r.end],
  );
}

export interface ProductSalesRow {
  id: string; name: string; brand: string | null; qty: number; revenue: number;
}
export async function topProducts(db: Database, r: Range): Promise<ProductSalesRow[]> {
  return db.select<ProductSalesRow[]>(
    `SELECT p.id, p.name, p.brand, COALESCE(SUM(oi.qty),0) AS qty, COALESCE(SUM(oi.line_total_kobo),0) AS revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
     WHERE o.${SALES}
     GROUP BY p.id ORDER BY revenue DESC`,
    [r.start, r.end],
  );
}

export interface GroupSalesRow { label: string; qty: number; revenue: number }
export async function salesByCategory(db: Database, r: Range): Promise<GroupSalesRow[]> {
  return db.select<GroupSalesRow[]>(
    `SELECT COALESCE(NULLIF(TRIM(p.category),''),'Uncategorised') AS label,
            COALESCE(SUM(oi.qty),0) AS qty, COALESCE(SUM(oi.line_total_kobo),0) AS revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
     WHERE o.${SALES}
     GROUP BY label ORDER BY revenue DESC`,
    [r.start, r.end],
  );
}
export async function salesByBrand(db: Database, r: Range): Promise<GroupSalesRow[]> {
  return db.select<GroupSalesRow[]>(
    `SELECT COALESCE(NULLIF(TRIM(p.brand),''),'—') AS label,
            COALESCE(SUM(oi.qty),0) AS qty, COALESCE(SUM(oi.line_total_kobo),0) AS revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
     WHERE o.${SALES}
     GROUP BY label ORDER BY revenue DESC`,
    [r.start, r.end],
  );
}

export interface TrendRow { day: string; n: number; total: number; vat: number }
export async function salesTrend(db: Database, r: Range): Promise<TrendRow[]> {
  return db.select<TrendRow[]>(
    `SELECT substr(released_at,1,10) AS day, COUNT(*) AS n,
            COALESCE(SUM(total_kobo),0) AS total, COALESCE(SUM(vat_kobo),0) AS vat
     FROM orders WHERE ${SALES}
     GROUP BY day ORDER BY day`,
    [r.start, r.end],
  );
}

export interface StaffProductRow { staff: string; product: string; qty: number; revenue: number }
export async function staffProduct(db: Database, r: Range): Promise<StaffProductRow[]> {
  return db.select<StaffProductRow[]>(
    `SELECT u.full_name AS staff, p.name AS product,
            COALESCE(SUM(oi.qty),0) AS qty, COALESCE(SUM(oi.line_total_kobo),0) AS revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
       JOIN users u ON u.id = o.user_id JOIN products p ON p.id = oi.product_id
     WHERE o.${SALES}
     GROUP BY u.id, p.id ORDER BY u.full_name, revenue DESC`,
    [r.start, r.end],
  );
}

export interface ProfitRow { id: string; name: string; qty: number; revenue: number; cost: number }
// Revenue comes from the order lines; cost of goods sold comes from the cost
// LOCKED onto each sale movement at release (weighted-average purchase cost at
// the time of sale). Older sales made before cost-locking shipped have no
// snapshot, so they fall back to the product's current cost price.
export async function profitMargin(db: Database, r: Range): Promise<ProfitRow[]> {
  return db.select<ProfitRow[]>(
    `WITH rev AS (
       SELECT oi.product_id AS pid,
              SUM(oi.qty) AS qty,
              SUM(oi.line_total_kobo) AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.${SALES}
       GROUP BY oi.product_id
     ),
     cogs AS (
       SELECT m.product_id AS pid,
              SUM(-m.qty_delta * COALESCE(m.unit_cost_kobo, p.cost_price_kobo)) AS cost
       FROM stock_movements m
       JOIN orders o ON o.id = m.order_id
       JOIN products p ON p.id = m.product_id
       WHERE m.type = 'sale' AND o.${SALES}
       GROUP BY m.product_id
     )
     SELECT p.id, p.name,
            rev.qty AS qty, rev.revenue AS revenue,
            COALESCE(cogs.cost, 0) AS cost
     FROM rev JOIN products p ON p.id = rev.pid
     LEFT JOIN cogs ON cogs.pid = rev.pid
     ORDER BY (rev.revenue - COALESCE(cogs.cost, 0)) DESC`,
    [r.start, r.end, r.start, r.end],
  );
}

export interface ModifiedPriceRow {
  order_no: string; released_at: string; staff: string | null;
  product: string; qty: number; actual: number; standard: number;
}
export async function modifiedPrices(db: Database, r: Range): Promise<ModifiedPriceRow[]> {
  return db.select<ModifiedPriceRow[]>(
    `SELECT o.order_no, o.released_at, u.full_name AS staff, p.name AS product,
            oi.qty, oi.unit_price_kobo AS actual, p.sell_price_kobo AS standard
     FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
       LEFT JOIN users u ON u.id = o.user_id
     WHERE o.${SALES} AND oi.unit_price_kobo <> p.sell_price_kobo
     ORDER BY o.released_at DESC`,
    [r.start, r.end],
  );
}

export interface MovementRow {
  created_at: string; type: string; qty_delta: number; reason: string | null;
  unit_cost_kobo: number | null; product: string; staff: string | null; cost_price_kobo: number;
}
export async function stockMovements(db: Database, r: Range, type?: "in" | "out" | "sale"): Promise<MovementRow[]> {
  const typeClause = type ? "AND m.type = ?" : "";
  const params = type ? [r.start, r.end, type] : [r.start, r.end];
  return db.select<MovementRow[]>(
    `SELECT m.created_at, m.type, m.qty_delta, m.reason, m.unit_cost_kobo,
            p.name AS product, p.cost_price_kobo, u.full_name AS staff
     FROM stock_movements m JOIN products p ON p.id = m.product_id
       LEFT JOIN users u ON u.id = m.user_id
     WHERE m.created_at BETWEEN ? AND ? ${typeClause}
     ORDER BY m.created_at DESC`,
    params,
  );
}

export interface AuditRow { created_at: string; action: string; entity: string | null; detail: string | null; actor: string | null }
export async function auditLog(db: Database, r: Range): Promise<AuditRow[]> {
  return db.select<AuditRow[]>(
    `SELECT a.created_at, a.action, a.entity, a.detail, u.full_name AS actor
     FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.created_at BETWEEN ? AND ?
     ORDER BY a.created_at DESC`,
    [r.start, r.end],
  );
}
