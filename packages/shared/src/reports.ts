// Shared reporting logic used by BOTH the desktop app (local SQLite) and the
// cloud Worker (D1). The queries are standard SQLite and run on either store;
// each caller injects a `QueryFn` that runs SQL + params against its database.
// One source of truth, so the shop app and the cloud dashboard never drift.
import { formatNaira } from "./money.js";
import type { Product } from "./schemas.js";

/** Runs a SQL statement with positional params, returning the rows. */
export type QueryFn = (sql: string, params?: unknown[]) => Promise<any[]>;

export interface Range { start: string; end: string }

// ---- report catalogue (shared by both UIs) ----
export type ReportId =
  | "sales_summary" | "best_sellers" | "sales_by_staff" | "sales_by_category" | "sales_by_brand"
  | "sales_trend" | "staff_product" | "profit_margin" | "modified_prices"
  | "debtors" | "credit_payments"
  | "stock_balance" | "low_stock" | "stock_movements" | "stock_received" | "removals"
  | "vat_report" | "audit_log";

export const REPORT_GROUPS: { group: string; items: { id: ReportId; label: string }[] }[] = [
  { group: "Sales", items: [
    { id: "sales_summary", label: "Sales summary" },
    { id: "best_sellers", label: "Best sellers" },
    { id: "sales_by_staff", label: "Sales by staff" },
    { id: "sales_by_category", label: "Sales by category" },
    { id: "sales_by_brand", label: "Sales by brand" },
    { id: "sales_trend", label: "Sales trend (per day)" },
    { id: "staff_product", label: "Staff × product (detailed)" },
  ]},
  { group: "Profit & pricing", items: [
    { id: "profit_margin", label: "Profit & margin" },
    { id: "modified_prices", label: "Modified-price / discount" },
  ]},
  { group: "Credit", items: [
    { id: "debtors", label: "Debtors (outstanding credit)" },
    { id: "credit_payments", label: "Credit payments received" },
  ]},
  { group: "Stock", items: [
    { id: "stock_balance", label: "Stock balance" },
    { id: "low_stock", label: "Low-stock / reorder list" },
    { id: "stock_movements", label: "Stock movements log" },
    { id: "stock_received", label: "Stock received (purchases)" },
    { id: "removals", label: "Removals / shrinkage" },
  ]},
  { group: "Compliance", items: [
    { id: "vat_report", label: "VAT report" },
    { id: "audit_log", label: "Staff activity / audit log" },
  ]},
];

export const REPORT_LABELS: Record<ReportId, string> = Object.fromEntries(
  REPORT_GROUPS.flatMap((g) => g.items.map((i) => [i.id, i.label])),
) as Record<ReportId, string>;

export function isValidReportId(id: string): id is ReportId {
  return id in REPORT_LABELS;
}

/** Stock balance, low-stock and debtors are live snapshots; no date range. */
export function reportUsesRange(id: ReportId): boolean {
  return id !== "stock_balance" && id !== "low_stock" && id !== "debtors";
}

// ---- data queries (one source of truth; SALES = released orders in range) ----
const SALES = "status = 'released' AND released_at BETWEEN ? AND ?";

interface SalesSummaryRow { n: number; total: number; sub: number; vat: number; cash: number; transfer: number; pos: number; credit: number }
async function salesSummary(q: QueryFn, r: Range): Promise<SalesSummaryRow> {
  const rows = await q(
    `SELECT COUNT(*) AS n,
            COALESCE(SUM(total_kobo),0) AS total,
            COALESCE(SUM(subtotal_ex_vat_kobo),0) AS sub,
            COALESCE(SUM(vat_kobo),0) AS vat,
            COALESCE(SUM(CASE WHEN is_credit=0 AND (payment_method IS NULL OR payment_method='cash') THEN total_kobo END),0) AS cash,
            COALESCE(SUM(CASE WHEN is_credit=0 AND payment_method='transfer' THEN total_kobo END),0) AS transfer,
            COALESCE(SUM(CASE WHEN is_credit=0 AND payment_method='pos' THEN total_kobo END),0) AS pos,
            COALESCE(SUM(CASE WHEN is_credit=1 THEN total_kobo END),0) AS credit
     FROM orders WHERE ${SALES}`,
    [r.start, r.end],
  );
  return rows[0] ?? { n: 0, total: 0, sub: 0, vat: 0, cash: 0, transfer: 0, pos: 0, credit: 0 };
}

interface DebtorReportRow { customer_name: string | null; customer_phone: string | null; order_no: string; created_at: string; total_kobo: number; paid_kobo: number; outstanding_kobo: number; staff: string | null }
async function debtors(q: QueryFn): Promise<DebtorReportRow[]> {
  const paid = "COALESCE((SELECT SUM(amount_kobo) FROM order_payments p WHERE p.order_id = o.id),0)";
  return q(
    `SELECT o.customer_name, o.customer_phone, o.order_no, o.created_at, o.total_kobo,
            u.full_name AS staff,
            ${paid} AS paid_kobo,
            (o.total_kobo - ${paid}) AS outstanding_kobo
     FROM orders o LEFT JOIN users u ON u.id = o.user_id
     WHERE o.is_credit = 1 AND o.status = 'released' AND (o.total_kobo - ${paid}) > 0
     ORDER BY outstanding_kobo DESC`,
  );
}

interface CreditPaymentRow { created_at: string; order_no: string; customer_name: string | null; amount_kobo: number; method: string; staff: string | null }
async function creditPayments(q: QueryFn, r: Range): Promise<CreditPaymentRow[]> {
  return q(
    `SELECT p.created_at, o.order_no, o.customer_name, p.amount_kobo, p.method, u.full_name AS staff
     FROM order_payments p
     JOIN orders o ON o.id = p.order_id
     LEFT JOIN users u ON u.id = p.user_id
     WHERE p.created_at BETWEEN ? AND ?
     ORDER BY p.created_at DESC`,
    [r.start, r.end],
  );
}

interface StaffSalesRow { user_id: string; full_name: string; n: number; total: number; cash: number; transfer: number; pos: number }
async function salesByStaff(q: QueryFn, r: Range): Promise<StaffSalesRow[]> {
  return q(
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

export interface ProductSalesRow { id: string; name: string; brand: string | null; qty: number; revenue: number }
/** Products ranked by revenue (ex-VAT) over a range. Shared by the dashboards' top-seller cards + mix chart. */
export async function topProducts(q: QueryFn, r: Range): Promise<ProductSalesRow[]> {
  return q(
    `SELECT p.id, p.name, p.brand, COALESCE(SUM(oi.qty),0) AS qty, COALESCE(SUM(oi.line_total_kobo),0) AS revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
     WHERE o.${SALES}
     GROUP BY p.id ORDER BY revenue DESC`,
    [r.start, r.end],
  );
}

// ---- order-grouped sales detail (one checkout = one real order, with its lines) ----
export interface SalesOrderLine { product: string; qty: number; unit_price_kobo: number; line_total_kobo: number; modified: boolean }
export interface SalesOrder {
  order_no: string;
  released_at: string;
  staff: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  payment_method: string | null;
  is_credit: boolean;
  total_kobo: number;
  subtotal_ex_vat_kobo: number;
  vat_kobo: number;
  lines: SalesOrderLine[];
}

/**
 * Released orders in range, each with its line items — the detailed sales log.
 * Unlike a time-gap heuristic, these are the shop's real checkouts (order_no +
 * order_items), so the grouping is exact. Newest first.
 */
export async function salesOrders(q: QueryFn, r: Range): Promise<SalesOrder[]> {
  const orders = await q(
    `SELECT o.id, o.order_no, o.released_at, o.customer_name, o.customer_phone,
            o.payment_method, o.is_credit, o.total_kobo, o.subtotal_ex_vat_kobo, o.vat_kobo,
            u.full_name AS staff
     FROM orders o LEFT JOIN users u ON u.id = o.user_id
     WHERE o.${SALES}
     ORDER BY o.released_at DESC`,
    [r.start, r.end],
  );
  if (orders.length === 0) return [];
  const items = await q(
    `SELECT oi.order_id, p.name AS product, oi.qty, oi.unit_price_kobo, oi.line_total_kobo,
            p.sell_price_kobo
     FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN products p ON p.id = oi.product_id
     WHERE o.${SALES}`,
    [r.start, r.end],
  );
  const byOrder = new Map<string, SalesOrderLine[]>();
  for (const it of items) {
    const list = byOrder.get(it.order_id) ?? [];
    list.push({
      product: it.product,
      qty: it.qty,
      unit_price_kobo: it.unit_price_kobo,
      line_total_kobo: it.line_total_kobo,
      modified: it.unit_price_kobo !== it.sell_price_kobo,
    });
    byOrder.set(it.order_id, list);
  }
  return orders.map((o) => ({
    order_no: o.order_no,
    released_at: o.released_at,
    staff: o.staff ?? null,
    customer_name: o.customer_name ?? null,
    customer_phone: o.customer_phone ?? null,
    payment_method: o.payment_method ?? null,
    is_credit: !!o.is_credit,
    total_kobo: o.total_kobo,
    subtotal_ex_vat_kobo: o.subtotal_ex_vat_kobo,
    vat_kobo: o.vat_kobo,
    lines: byOrder.get(o.id) ?? [],
  }));
}

/** Human label for how an order was paid (credit shows as such). */
export function orderPaymentLabel(o: Pick<SalesOrder, "is_credit" | "payment_method">): string {
  if (o.is_credit) return "Credit";
  const m = (o.payment_method ?? "cash").toLowerCase();
  if (m === "pos") return "POS";
  if (m === "transfer") return "Transfer";
  return "Cash";
}

interface GroupSalesRow { label: string; qty: number; revenue: number }
async function salesByGroup(q: QueryFn, r: Range, col: "category" | "brand"): Promise<GroupSalesRow[]> {
  const fallback = col === "category" ? "'Uncategorised'" : "'—'";
  return q(
    `SELECT COALESCE(NULLIF(TRIM(p.${col}),''),${fallback}) AS label,
            COALESCE(SUM(oi.qty),0) AS qty, COALESCE(SUM(oi.line_total_kobo),0) AS revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
     WHERE o.${SALES}
     GROUP BY label ORDER BY revenue DESC`,
    [r.start, r.end],
  );
}

interface TrendRow { day: string; n: number; total: number; vat: number }
async function salesTrend(q: QueryFn, r: Range): Promise<TrendRow[]> {
  return q(
    `SELECT substr(released_at,1,10) AS day, COUNT(*) AS n,
            COALESCE(SUM(total_kobo),0) AS total, COALESCE(SUM(vat_kobo),0) AS vat
     FROM orders WHERE ${SALES}
     GROUP BY day ORDER BY day`,
    [r.start, r.end],
  );
}

interface StaffProductRow { staff: string; product: string; qty: number; revenue: number }
async function staffProduct(q: QueryFn, r: Range): Promise<StaffProductRow[]> {
  return q(
    `SELECT u.full_name AS staff, p.name AS product,
            COALESCE(SUM(oi.qty),0) AS qty, COALESCE(SUM(oi.line_total_kobo),0) AS revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
       JOIN users u ON u.id = o.user_id JOIN products p ON p.id = oi.product_id
     WHERE o.${SALES}
     GROUP BY u.id, p.id ORDER BY u.full_name, revenue DESC`,
    [r.start, r.end],
  );
}

interface ProfitRow { id: string; name: string; qty: number; revenue: number; cost: number }
// Cost of goods sold is the weighted-average purchase cost LOCKED onto each sale
// movement at release; older sales with no snapshot fall back to current cost.
async function profitMargin(q: QueryFn, r: Range): Promise<ProfitRow[]> {
  return q(
    `WITH rev AS (
       SELECT oi.product_id AS pid, SUM(oi.qty) AS qty, SUM(oi.line_total_kobo) AS revenue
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
     SELECT p.id, p.name, rev.qty AS qty, rev.revenue AS revenue, COALESCE(cogs.cost, 0) AS cost
     FROM rev JOIN products p ON p.id = rev.pid
     LEFT JOIN cogs ON cogs.pid = rev.pid
     ORDER BY (rev.revenue - COALESCE(cogs.cost, 0)) DESC`,
    [r.start, r.end, r.start, r.end],
  );
}

interface ModifiedPriceRow { order_no: string; released_at: string; staff: string | null; product: string; qty: number; actual: number; standard: number }
async function modifiedPrices(q: QueryFn, r: Range): Promise<ModifiedPriceRow[]> {
  return q(
    `SELECT o.order_no, o.released_at, u.full_name AS staff, p.name AS product,
            oi.qty, oi.unit_price_kobo AS actual, p.sell_price_kobo AS standard
     FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
       LEFT JOIN users u ON u.id = o.user_id
     WHERE o.${SALES} AND oi.unit_price_kobo <> p.sell_price_kobo
     ORDER BY o.released_at DESC`,
    [r.start, r.end],
  );
}

export interface StockBalanceRow extends Product { low: boolean; avg_cost_kobo: number }
async function stockBalance(q: QueryFn): Promise<StockBalanceRow[]> {
  const rows = await q(
    `SELECT p.*,
            (SELECT SUM(m.qty_delta * m.unit_cost_kobo) * 1.0 / NULLIF(SUM(m.qty_delta), 0)
             FROM stock_movements m
             WHERE m.product_id = p.id AND m.type = 'in' AND m.unit_cost_kobo IS NOT NULL) AS avg_cost_raw
     FROM products p WHERE p.active = 1 ORDER BY p.name`,
  );
  return rows.map(({ avg_cost_raw, ...p }) => ({
    ...p,
    low: p.qty_on_hand <= p.low_stock_level,
    avg_cost_kobo: avg_cost_raw != null ? Math.round(avg_cost_raw) : p.cost_price_kobo,
  }));
}

interface MovementRow { created_at: string; type: string; qty_delta: number; reason: string | null; unit_cost_kobo: number | null; product: string; staff: string | null; cost_price_kobo: number }
async function stockMovements(q: QueryFn, r: Range, type?: "in" | "out" | "sale"): Promise<MovementRow[]> {
  const typeClause = type ? "AND m.type = ?" : "";
  const params = type ? [r.start, r.end, type] : [r.start, r.end];
  return q(
    `SELECT m.created_at, m.type, m.qty_delta, m.reason, m.unit_cost_kobo,
            p.name AS product, p.cost_price_kobo, u.full_name AS staff
     FROM stock_movements m JOIN products p ON p.id = m.product_id
       LEFT JOIN users u ON u.id = m.user_id
     WHERE m.created_at BETWEEN ? AND ? ${typeClause}
     ORDER BY m.created_at DESC`,
    params,
  );
}

interface AuditRow { created_at: string; action: string; entity: string | null; detail: string | null; actor: string | null }
async function auditLog(q: QueryFn, r: Range): Promise<AuditRow[]> {
  return q(
    `SELECT a.created_at, a.action, a.entity, a.detail, u.full_name AS actor
     FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.created_at BETWEEN ? AND ?
     ORDER BY a.created_at DESC`,
    [r.start, r.end],
  );
}

// ---- generic table shape + formatting ----
export interface Col { label: string; right?: boolean }
export interface ReportTable { columns: Col[]; rows: string[][]; footer?: string[]; note?: string }

const naira = (k: number) => formatNaira(k);
const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "—");
function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-NG", { dateStyle: "short", timeStyle: "short" });
}

/** Build any report into a generic printable table. */
export async function buildReport(q: QueryFn, id: ReportId, r: Range): Promise<ReportTable> {
  switch (id) {
    case "sales_summary": {
      const s = await salesSummary(q, r);
      return {
        columns: [{ label: "Metric" }, { label: "Amount", right: true }, { label: "Share", right: true }],
        rows: [
          ["Sales (count)", String(s.n), ""],
          ["Gross (incl. VAT)", naira(s.total), ""],
          ["Subtotal (ex-VAT)", naira(s.sub), ""],
          ["VAT (7.5%)", naira(s.vat), ""],
          ["— Cash", naira(s.cash), pct(s.cash, s.total)],
          ["— Transfer", naira(s.transfer), pct(s.transfer, s.total)],
          ["— POS", naira(s.pos), pct(s.pos, s.total)],
          ["— Credit (on account)", naira(s.credit), pct(s.credit, s.total)],
        ],
        note: s.credit > 0 ? "Credit = goods sold on account this period; money collected shows in 'Credit payments received'." : undefined,
      };
    }
    case "vat_report": {
      const s = await salesSummary(q, r);
      return {
        columns: [{ label: "Metric" }, { label: "Amount", right: true }],
        rows: [
          ["Sales (count)", String(s.n)],
          ["Taxable sales (ex-VAT)", naira(s.sub)],
          ["Output VAT collected (7.5%)", naira(s.vat)],
          ["Gross (incl. VAT)", naira(s.total)],
        ],
      };
    }
    case "best_sellers": {
      const rows = await topProducts(q, r);
      const totRev = rows.reduce((a, x) => a + x.revenue, 0);
      const totQty = rows.reduce((a, x) => a + x.qty, 0);
      return {
        columns: [{ label: "#" }, { label: "Product" }, { label: "Brand" }, { label: "Bundles", right: true }, { label: "Revenue ex-VAT", right: true }, { label: "Share", right: true }],
        rows: rows.map((x, i) => [String(i + 1), x.name, x.brand ?? "—", String(x.qty), naira(x.revenue), pct(x.revenue, totRev)]),
        footer: ["", "Total", "", String(totQty), naira(totRev), "100%"],
      };
    }
    case "sales_by_staff": {
      const rows = await salesByStaff(q, r);
      const tot = rows.reduce((a, x) => a + x.total, 0);
      return {
        columns: [{ label: "Staff" }, { label: "Sales", right: true }, { label: "Total", right: true }, { label: "Share", right: true }, { label: "Cash", right: true }, { label: "Transfer", right: true }, { label: "POS", right: true }],
        rows: rows.map((x) => [x.full_name, String(x.n), naira(x.total), pct(x.total, tot), naira(x.cash), naira(x.transfer), naira(x.pos)]),
        footer: ["Total", String(rows.reduce((a, x) => a + x.n, 0)), naira(tot), "100%", "", "", ""],
      };
    }
    case "sales_by_category":
    case "sales_by_brand": {
      const rows = await salesByGroup(q, r, id === "sales_by_category" ? "category" : "brand");
      const totRev = rows.reduce((a, x) => a + x.revenue, 0);
      const totQty = rows.reduce((a, x) => a + x.qty, 0);
      return {
        columns: [{ label: id === "sales_by_category" ? "Category" : "Brand" }, { label: "Bundles", right: true }, { label: "Revenue ex-VAT", right: true }, { label: "Share", right: true }],
        rows: rows.map((x) => [x.label, String(x.qty), naira(x.revenue), pct(x.revenue, totRev)]),
        footer: ["Total", String(totQty), naira(totRev), "100%"],
      };
    }
    case "sales_trend": {
      const rows = await salesTrend(q, r);
      return {
        columns: [{ label: "Day" }, { label: "Sales", right: true }, { label: "Total", right: true }, { label: "VAT", right: true }],
        rows: rows.map((x) => [x.day, String(x.n), naira(x.total), naira(x.vat)]),
        footer: ["Total", String(rows.reduce((a, x) => a + x.n, 0)), naira(rows.reduce((a, x) => a + x.total, 0)), naira(rows.reduce((a, x) => a + x.vat, 0))],
      };
    }
    case "staff_product": {
      const rows = await staffProduct(q, r);
      return {
        columns: [{ label: "Staff" }, { label: "Product" }, { label: "Bundles", right: true }, { label: "Revenue ex-VAT", right: true }],
        rows: rows.map((x) => [x.staff, x.product, String(x.qty), naira(x.revenue)]),
      };
    }
    case "profit_margin": {
      const rows = await profitMargin(q, r);
      const totRev = rows.reduce((a, x) => a + x.revenue, 0);
      const totCost = rows.reduce((a, x) => a + x.cost, 0);
      const totProfit = totRev - totCost;
      return {
        columns: [{ label: "Product" }, { label: "Bundles", right: true }, { label: "Revenue ex-VAT", right: true }, { label: "Cost", right: true }, { label: "Profit", right: true }, { label: "Margin", right: true }],
        rows: rows.map((x) => {
          const profit = x.revenue - x.cost;
          return [x.name, String(x.qty), naira(x.revenue), naira(x.cost), naira(profit), pct(profit, x.revenue)];
        }),
        footer: ["Total", "", naira(totRev), naira(totCost), naira(totProfit), pct(totProfit, totRev)],
        note: "Cost is the weighted-average purchase cost locked onto each sale when it was approved, so these profits don't change when you rebuy at a new price.",
      };
    }
    case "debtors": {
      const rows = await debtors(q);
      const tot = rows.reduce((a, x) => a + x.outstanding_kobo, 0);
      return {
        columns: [{ label: "Customer" }, { label: "Phone" }, { label: "Order" }, { label: "Total", right: true }, { label: "Paid", right: true }, { label: "Owing", right: true }, { label: "Staff" }],
        rows: rows.map((x) => [x.customer_name ?? "—", x.customer_phone ?? "—", x.order_no, naira(x.total_kobo), naira(x.paid_kobo), naira(x.outstanding_kobo), x.staff ?? "—"]),
        footer: ["Total owing", "", "", "", "", naira(tot), ""],
        note: rows.length === 0 ? "No outstanding credit — everyone's cleared." : undefined,
      };
    }
    case "credit_payments": {
      const rows = await creditPayments(q, r);
      const tot = rows.reduce((a, x) => a + x.amount_kobo, 0);
      return {
        columns: [{ label: "Date" }, { label: "Order" }, { label: "Customer" }, { label: "Amount", right: true }, { label: "Method" }, { label: "Taken by" }],
        rows: rows.map((x) => [fmtDateTime(x.created_at), x.order_no, x.customer_name ?? "—", naira(x.amount_kobo), x.method, x.staff ?? "—"]),
        footer: ["Total received", "", "", naira(tot), "", ""],
        note: rows.length === 0 ? "No credit payments in this range." : undefined,
      };
    }
    case "modified_prices": {
      const rows = await modifiedPrices(q, r);
      return {
        columns: [{ label: "Date" }, { label: "Order" }, { label: "Staff" }, { label: "Product" }, { label: "Qty", right: true }, { label: "Sold @", right: true }, { label: "Standard", right: true }, { label: "Diff/unit", right: true }],
        rows: rows.map((x) => {
          const diff = x.actual - x.standard;
          return [fmtDateTime(x.released_at), x.order_no, x.staff ?? "—", x.product, String(x.qty), naira(x.actual), naira(x.standard), `${diff >= 0 ? "+" : "−"}${naira(Math.abs(diff))}`];
        }),
        note: rows.length === 0 ? "No sales at a modified price in this range." : undefined,
      };
    }
    case "stock_balance": {
      const rows = await stockBalance(q);
      const totAvg = rows.reduce((a, p) => a + p.qty_on_hand * p.avg_cost_kobo, 0);
      const totLast = rows.reduce((a, p) => a + p.qty_on_hand * p.cost_price_kobo, 0);
      const totSell = rows.reduce((a, p) => a + p.qty_on_hand * p.sell_price_kobo, 0);
      return {
        columns: [{ label: "Product" }, { label: "On hand", right: true }, { label: "Value @ avg cost", right: true }, { label: "Value @ last cost", right: true }, { label: "Sell value ex-VAT", right: true }, { label: "Status" }],
        rows: rows.map((p) => [p.name, String(p.qty_on_hand), naira(p.qty_on_hand * p.avg_cost_kobo), naira(p.qty_on_hand * p.cost_price_kobo), naira(p.qty_on_hand * p.sell_price_kobo), p.low ? "LOW" : ""]),
        footer: ["Total", "", naira(totAvg), naira(totLast), naira(totSell), ""],
        note: "Value @ avg cost is your book value (weighted-average purchase price); value @ last cost is the replacement value at today's price.",
      };
    }
    case "low_stock": {
      const rows = (await stockBalance(q)).filter((p) => p.low);
      return {
        columns: [{ label: "Product" }, { label: "Brand" }, { label: "On hand", right: true }, { label: "Reorder at", right: true }],
        rows: rows.map((p) => [p.name, p.brand ?? "—", String(p.qty_on_hand), String(p.low_stock_level)]),
        note: rows.length === 0 ? "Nothing is at or below its reorder level — all good." : undefined,
      };
    }
    case "stock_movements": {
      const rows = await stockMovements(q, r);
      const typeLabel: Record<string, string> = { in: "Received", out: "Removed", sale: "Sold" };
      return {
        columns: [{ label: "Date" }, { label: "Type" }, { label: "Product" }, { label: "Qty", right: true }, { label: "Note / reason" }, { label: "Staff" }],
        rows: rows.map((m) => [fmtDateTime(m.created_at), typeLabel[m.type] ?? m.type, m.product, `${m.qty_delta > 0 ? "+" : ""}${m.qty_delta}`, m.reason ?? "—", m.staff ?? "—"]),
      };
    }
    case "stock_received": {
      const rows = await stockMovements(q, r, "in");
      let totVal = 0;
      const out = rows.map((m) => {
        const val = m.unit_cost_kobo != null ? m.qty_delta * m.unit_cost_kobo : 0;
        totVal += val;
        return [fmtDateTime(m.created_at), m.product, `+${m.qty_delta}`, m.unit_cost_kobo != null ? naira(m.unit_cost_kobo) : "—", m.unit_cost_kobo != null ? naira(val) : "—", m.staff ?? "—"];
      });
      return {
        columns: [{ label: "Date" }, { label: "Product" }, { label: "Qty", right: true }, { label: "Unit cost", right: true }, { label: "Value", right: true }, { label: "Staff" }],
        rows: out,
        footer: ["Total", "", "", "", naira(totVal), ""],
      };
    }
    case "removals": {
      const rows = await stockMovements(q, r, "out");
      let totVal = 0;
      const out = rows.map((m) => {
        const units = Math.abs(m.qty_delta);
        const val = units * m.cost_price_kobo;
        totVal += val;
        return [fmtDateTime(m.created_at), m.product, String(units), m.reason ?? "—", naira(val), m.staff ?? "—"];
      });
      return {
        columns: [{ label: "Date" }, { label: "Product" }, { label: "Qty", right: true }, { label: "Reason" }, { label: "Cost value", right: true }, { label: "Staff" }],
        rows: out,
        footer: ["Total", "", "", "", naira(totVal), ""],
      };
    }
    case "audit_log": {
      const rows = await auditLog(q, r);
      return {
        columns: [{ label: "Date" }, { label: "Who" }, { label: "Action" }, { label: "Details" }],
        rows: rows.map((a) => [fmtDateTime(a.created_at), a.actor ?? "—", a.action, a.detail ?? ""]),
      };
    }
  }
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;"));
}

/** Brand accent used across printed documents (Timsur Farms deep blue). */
export const REPORT_BRAND = "#0b3d5c";

/** Shared print stylesheet so every report document reads as one system. */
function docCss(): string {
  return `
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", system-ui, sans-serif; color:#111; margin:0; padding:20px; font-size:11pt; line-height:1.45; }
  .doc-head { border-bottom:3px solid ${REPORT_BRAND}; padding-bottom:10px; margin-bottom:14px; }
  .doc-head .brand { color:${REPORT_BRAND}; font-size:13pt; font-weight:700; letter-spacing:.3px; }
  h1 { font-size:17pt; margin:4px 0 2px; }
  .meta { color:#444; font-size:9.5pt; margin:2px 0; }
  h2 { font-size:12pt; margin:20px 0 8px; padding-bottom:4px; border-bottom:2px solid ${REPORT_BRAND}; color:${REPORT_BRAND}; }
  h3 { font-size:11pt; margin:14px 0 6px; }
  table { width:100%; border-collapse:collapse; font-size:10pt; margin:8px 0 16px; }
  th, td { padding:6px 8px; border:1px solid #cfd8dd; text-align:left; vertical-align:top; }
  th { background:#eaf1f5; font-weight:600; }
  th.num, td.num { text-align:right; font-variant-numeric:tabular-nums; }
  thead th { border-bottom:2px solid ${REPORT_BRAND}; }
  tfoot td { border-top:2px solid ${REPORT_BRAND}; font-weight:bold; background:#f6fafc; }
  .summary-box { margin:10px 0 4px; padding:4px 0; }
  .summary-box table { margin:0; }
  .tx-block { page-break-inside:avoid; margin-bottom:16px; }
  .tx-meta { font-size:9pt; color:#444; margin:0 0 6px; }
  .pill { display:inline-block; border-radius:999px; padding:1px 7px; font-size:8pt; font-weight:700; text-transform:uppercase; background:#fef3c7; color:#92400e; }
  .note { color:#666; font-size:9pt; margin-top:8px; }
  .foot { margin-top:22px; padding-top:10px; border-top:1px solid #bbb; text-align:center; color:#888; font-size:8.5pt; }
  @media print { body { padding:10mm; } .tx-block { page-break-inside:avoid; } }`;
}

function generatedStamp(): string {
  return new Date().toLocaleString("en-NG", {
    weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}

/** Render a report table as a standalone printable HTML document (branded). */
export function reportToHtml(businessName: string, title: string, subtitle: string, t: ReportTable): string {
  const head = t.columns.map((c) => `<th class="${c.right ? "num" : ""}">${esc(c.label)}</th>`).join("");
  const body = t.rows.length
    ? t.rows.map((row) => `<tr>${row.map((cell, i) => `<td class="${t.columns[i]?.right ? "num" : ""}">${esc(cell)}</td>`).join("")}</tr>`).join("")
    : `<tr><td colspan="${t.columns.length}" style="text-align:center;color:#888">No data.</td></tr>`;
  const foot = t.footer
    ? `<tfoot><tr>${t.footer.map((cell, i) => `<td class="${t.columns[i]?.right ? "num" : ""}">${esc(cell)}</td>`).join("")}</tr></tfoot>`
    : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(businessName)} — ${esc(title)}</title>
<style>${docCss()}</style></head><body>
  <div class="doc-head">
    <div class="brand">${esc(businessName)}</div>
    <h1>${esc(title)}</h1>
    <p class="meta">${esc(subtitle)}</p>
    <p class="meta">Document generated: ${esc(generatedStamp())}</p>
  </div>
  <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table>
  ${t.note ? `<div class="note">${esc(t.note)}</div>` : ""}
  <div class="foot">${esc(businessName)} · printed report — use your browser's Print → Save as PDF to archive.</div>
</body></html>`;
}

/**
 * Detailed sales log as a printable document: a day/period summary box, a
 * transaction index, then one detail block per real order (page-break-safe).
 * Mirrors the shop's receipts so the admin can file an exact paper trail.
 */
export function salesOrdersToHtml(businessName: string, rangeLabel: string, orders: SalesOrder[]): string {
  const lineRows = orders.reduce((n, o) => n + o.lines.length, 0);
  const units = orders.reduce((n, o) => n + o.lines.reduce((s, l) => s + l.qty, 0), 0);
  const gross = orders.reduce((n, o) => n + o.total_kobo, 0);
  const vat = orders.reduce((n, o) => n + o.vat_kobo, 0);
  const sumBy = (pred: (o: SalesOrder) => boolean) => orders.filter(pred).reduce((n, o) => n + o.total_kobo, 0);
  const cash = sumBy((o) => !o.is_credit && (o.payment_method == null || o.payment_method === "cash"));
  const transfer = sumBy((o) => !o.is_credit && o.payment_method === "transfer");
  const pos = sumBy((o) => !o.is_credit && o.payment_method === "pos");
  const credit = sumBy((o) => o.is_credit);

  const indexRows = orders
    .map((o, i) => `
      <tr>
        <td class="num">${i + 1}</td>
        <td>${esc(o.order_no)}</td>
        <td>${esc(fmtDateTime(o.released_at))}</td>
        <td>${esc(o.staff ?? "—")}</td>
        <td>${esc(orderPaymentLabel(o))}${o.customer_name ? ` · ${esc(o.customer_name)}` : ""}</td>
        <td class="num">${o.lines.length}</td>
        <td class="num">${naira(o.total_kobo)}</td>
      </tr>`)
    .join("");

  const detailBlocks = orders
    .map((o, i) => {
      const rows = o.lines
        .map((l, li) => `
          <tr>
            <td class="num">${li + 1}</td>
            <td>${esc(l.product)}${l.modified ? ' <span class="pill">Mod</span>' : ""}</td>
            <td class="num">${l.qty}</td>
            <td class="num">${naira(l.unit_price_kobo)}</td>
            <td class="num">${naira(l.line_total_kobo)}</td>
          </tr>`)
        .join("");
      const who = [o.staff ? `Sold by ${esc(o.staff)}` : null,
        o.customer_name ? `Customer ${esc(o.customer_name)}${o.customer_phone ? ` (${esc(o.customer_phone)})` : ""}` : null]
        .filter(Boolean).join(" · ");
      return `
        <section class="tx-block">
          <h3>#${i + 1} — Order ${esc(o.order_no)} · ${esc(fmtDateTime(o.released_at))}</h3>
          <p class="tx-meta">${esc(orderPaymentLabel(o))}${who ? ` · ${who}` : ""}
            &nbsp;|&nbsp; Lines: ${o.lines.length} &nbsp;|&nbsp; Order total: <strong>${naira(o.total_kobo)}</strong></p>
          <table>
            <thead><tr><th class="num">#</th><th>Product</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Line total</th></tr></thead>
            <tbody>${rows || `<tr><td colspan="5" style="color:#888">No line items recorded.</td></tr>`}</tbody>
          </table>
        </section>`;
    })
    .join("");

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(businessName)} — Sales detail</title>
<style>${docCss()}</style></head><body>
  <div class="doc-head">
    <div class="brand">${esc(businessName)}</div>
    <h1>Sales — detailed log</h1>
    <p class="meta">Period: ${esc(rangeLabel)}</p>
    <p class="meta">Document generated: ${esc(generatedStamp())}</p>
    <p class="meta">Currency: Nigerian Naira (₦). One section per released order (checkout).</p>
  </div>

  <h2>Summary</h2>
  <div class="summary-box">
    <table><tbody>
      <tr><td>Orders (checkouts)</td><td class="num">${orders.length}</td></tr>
      <tr><td>Line-item rows</td><td class="num">${lineRows}</td></tr>
      <tr><td>Total units (bundles) sold</td><td class="num">${units}</td></tr>
      <tr><td>— Cash</td><td class="num">${naira(cash)}</td></tr>
      <tr><td>— Transfer</td><td class="num">${naira(transfer)}</td></tr>
      <tr><td>— POS</td><td class="num">${naira(pos)}</td></tr>
      <tr><td>— Credit (on account)</td><td class="num">${naira(credit)}</td></tr>
      <tr><td>VAT (7.5%)</td><td class="num">${naira(vat)}</td></tr>
      <tr><td><strong>Gross total (incl. VAT)</strong></td><td class="num"><strong>${naira(gross)}</strong></td></tr>
    </tbody></table>
  </div>

  <h2>Order index</h2>
  <table>
    <thead><tr><th class="num">#</th><th>Order</th><th>Date &amp; time</th><th>Staff</th><th>Paid / customer</th><th class="num">Lines</th><th class="num">Total</th></tr></thead>
    <tbody>${indexRows || '<tr><td colspan="7" style="text-align:center;color:#888">No orders in this period.</td></tr>'}</tbody>
  </table>

  <h2>Order details</h2>
  ${orders.length ? detailBlocks : "<p>No orders to detail.</p>"}

  <div class="foot">${esc(businessName)} · detailed sales log — use your browser's Print → Save as PDF to archive.</div>
</body></html>`;
}

// ---- date-range helpers (shared so both UIs produce identical ranges) ----
export function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function rangeFromDates(fromStr: string, toStr: string): Range {
  const [fy, fm, fd] = fromStr.split("-").map(Number);
  const [ty, tm, td] = toStr.split("-").map(Number);
  return {
    start: new Date(fy, fm - 1, fd, 0, 0, 0, 0).toISOString(),
    end: new Date(ty, tm - 1, td, 23, 59, 59, 999).toISOString(),
  };
}
