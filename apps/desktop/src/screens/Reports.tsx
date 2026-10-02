import { errorText } from "../lib/err.js";
import { useEffect, useMemo, useState } from "react";
import type { Database } from "../data/db.js";
import {
  stockBalance, salesSummary, salesByStaff, topProducts, salesByCategory, salesByBrand,
  salesTrend, staffProduct, profitMargin, modifiedPrices, stockMovements, auditLog,
  type Range,
} from "../data/reports.js";
import { exportBackup } from "../data/backup.js";
import { ReceiptModal } from "../components/ReceiptModal.js";
import { useToasts, ToastHost } from "../components/Toast.js";
import { BUSINESS_NAME } from "../config.js";
import { formatNaira } from "@tissue/shared";

type ReportId =
  | "sales_summary" | "best_sellers" | "sales_by_staff" | "sales_by_category" | "sales_by_brand"
  | "sales_trend" | "staff_product" | "profit_margin" | "modified_prices"
  | "stock_balance" | "low_stock" | "stock_movements" | "stock_received" | "removals"
  | "vat_report" | "audit_log";

const REPORT_GROUPS: { group: string; items: { id: ReportId; label: string }[] }[] = [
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

const LABELS: Record<ReportId, string> = Object.fromEntries(
  REPORT_GROUPS.flatMap((g) => g.items.map((i) => [i.id, i.label])),
) as Record<ReportId, string>;

interface Col { label: string; right?: boolean }
interface ReportTable { columns: Col[]; rows: string[][]; footer?: string[]; note?: string }

// ---- formatting helpers ----
const naira = (k: number) => formatNaira(k);
const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "—");
function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-NG", { dateStyle: "short", timeStyle: "short" });
}
function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;"));
}

// ---- build the chosen report into a generic table ----
async function buildReport(db: Database, id: ReportId, r: Range): Promise<ReportTable> {
  switch (id) {
    case "sales_summary": {
      const s = await salesSummary(db, r);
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
        ],
      };
    }
    case "vat_report": {
      const s = await salesSummary(db, r);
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
      const rows = await topProducts(db, r);
      const totRev = rows.reduce((a, x) => a + x.revenue, 0);
      const totQty = rows.reduce((a, x) => a + x.qty, 0);
      return {
        columns: [{ label: "#" }, { label: "Product" }, { label: "Brand" }, { label: "Bundles", right: true }, { label: "Revenue ex-VAT", right: true }, { label: "Share", right: true }],
        rows: rows.map((x, i) => [String(i + 1), x.name, x.brand ?? "—", String(x.qty), naira(x.revenue), pct(x.revenue, totRev)]),
        footer: ["", "Total", "", String(totQty), naira(totRev), "100%"],
      };
    }
    case "sales_by_staff": {
      const rows = await salesByStaff(db, r);
      const tot = rows.reduce((a, x) => a + x.total, 0);
      return {
        columns: [{ label: "Staff" }, { label: "Sales", right: true }, { label: "Total", right: true }, { label: "Share", right: true }, { label: "Cash", right: true }, { label: "Transfer", right: true }, { label: "POS", right: true }],
        rows: rows.map((x) => [x.full_name, String(x.n), naira(x.total), pct(x.total, tot), naira(x.cash), naira(x.transfer), naira(x.pos)]),
        footer: ["Total", String(rows.reduce((a, x) => a + x.n, 0)), naira(tot), "100%", "", "", ""],
      };
    }
    case "sales_by_category":
    case "sales_by_brand": {
      const rows = id === "sales_by_category" ? await salesByCategory(db, r) : await salesByBrand(db, r);
      const totRev = rows.reduce((a, x) => a + x.revenue, 0);
      const totQty = rows.reduce((a, x) => a + x.qty, 0);
      return {
        columns: [{ label: id === "sales_by_category" ? "Category" : "Brand" }, { label: "Bundles", right: true }, { label: "Revenue ex-VAT", right: true }, { label: "Share", right: true }],
        rows: rows.map((x) => [x.label, String(x.qty), naira(x.revenue), pct(x.revenue, totRev)]),
        footer: ["Total", String(totQty), naira(totRev), "100%"],
      };
    }
    case "sales_trend": {
      const rows = await salesTrend(db, r);
      return {
        columns: [{ label: "Day" }, { label: "Sales", right: true }, { label: "Total", right: true }, { label: "VAT", right: true }],
        rows: rows.map((x) => [x.day, String(x.n), naira(x.total), naira(x.vat)]),
        footer: ["Total", String(rows.reduce((a, x) => a + x.n, 0)), naira(rows.reduce((a, x) => a + x.total, 0)), naira(rows.reduce((a, x) => a + x.vat, 0))],
      };
    }
    case "staff_product": {
      const rows = await staffProduct(db, r);
      return {
        columns: [{ label: "Staff" }, { label: "Product" }, { label: "Bundles", right: true }, { label: "Revenue ex-VAT", right: true }],
        rows: rows.map((x) => [x.staff, x.product, String(x.qty), naira(x.revenue)]),
      };
    }
    case "profit_margin": {
      const rows = await profitMargin(db, r);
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
    case "modified_prices": {
      const rows = await modifiedPrices(db, r);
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
      const rows = await stockBalance(db);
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
      const rows = (await stockBalance(db)).filter((p) => p.low);
      return {
        columns: [{ label: "Product" }, { label: "Brand" }, { label: "On hand", right: true }, { label: "Reorder at", right: true }],
        rows: rows.map((p) => [p.name, p.brand ?? "—", String(p.qty_on_hand), String(p.low_stock_level)]),
        note: rows.length === 0 ? "Nothing is at or below its reorder level — all good." : undefined,
      };
    }
    case "stock_movements": {
      const rows = await stockMovements(db, r);
      const typeLabel: Record<string, string> = { in: "Received", out: "Removed", sale: "Sold" };
      return {
        columns: [{ label: "Date" }, { label: "Type" }, { label: "Product" }, { label: "Qty", right: true }, { label: "Note / reason" }, { label: "Staff" }],
        rows: rows.map((m) => [fmtDateTime(m.created_at), typeLabel[m.type] ?? m.type, m.product, `${m.qty_delta > 0 ? "+" : ""}${m.qty_delta}`, m.reason ?? "—", m.staff ?? "—"]),
      };
    }
    case "stock_received": {
      const rows = await stockMovements(db, r, "in");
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
      const rows = await stockMovements(db, r, "out");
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
      const rows = await auditLog(db, r);
      return {
        columns: [{ label: "Date" }, { label: "Who" }, { label: "Action" }, { label: "Details" }],
        rows: rows.map((a) => [fmtDateTime(a.created_at), a.actor ?? "—", a.action, a.detail ?? ""]),
      };
    }
  }
}

function reportToHtml(title: string, subtitle: string, t: ReportTable): string {
  const head = t.columns.map((c) => `<th class="${c.right ? "num" : ""}">${esc(c.label)}</th>`).join("");
  const body = t.rows.length
    ? t.rows.map((row) => `<tr>${row.map((cell, i) => `<td class="${t.columns[i]?.right ? "num" : ""}">${esc(cell)}</td>`).join("")}</tr>`).join("")
    : `<tr><td colspan="${t.columns.length}" style="text-align:center;color:#888">No data.</td></tr>`;
  const foot = t.footer
    ? `<tfoot><tr>${t.footer.map((cell, i) => `<td class="${t.columns[i]?.right ? "num" : ""}">${esc(cell)}</td>`).join("")}</tr></tfoot>`
    : "";
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  body { font-family: "Segoe UI", system-ui, sans-serif; color:#111; margin:0; padding:16px; }
  h1 { font-size:18px; margin:0; } .sub { color:#555; font-size:12px; margin:2px 0 12px; }
  table { width:100%; border-collapse:collapse; font-size:12px; }
  th, td { padding:5px 6px; border-bottom:1px solid #ddd; text-align:left; }
  th.num, td.num { text-align:right; }
  thead th { border-bottom:2px solid #333; }
  tfoot td { border-top:2px solid #333; font-weight:bold; }
  .note { color:#777; font-size:11px; margin-top:10px; }
  .foot { text-align:center; color:#888; font-size:10px; margin-top:16px; }
  @media print { body { padding:0; } }
</style></head><body>
  <h1>${esc(BUSINESS_NAME)} — ${esc(title)}</h1>
  <div class="sub">${esc(subtitle)}</div>
  <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table>
  ${t.note ? `<div class="note">${esc(t.note)}</div>` : ""}
  <div class="foot">Generated ${esc(new Date().toLocaleString("en-NG"))}</div>
</body></html>`;
}

function todayInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function bounds(fromStr: string, toStr: string): Range {
  const [fy, fm, fd] = fromStr.split("-").map(Number);
  const [ty, tm, td] = toStr.split("-").map(Number);
  return {
    start: new Date(fy, fm - 1, fd, 0, 0, 0, 0).toISOString(),
    end: new Date(ty, tm - 1, td, 23, 59, 59, 999).toISOString(),
  };
}

export function Reports({ db }: { db: Database }) {
  const [reportId, setReportId] = useState<ReportId>("sales_summary");
  const [from, setFrom] = useState(todayInput());
  const [to, setTo] = useState(todayInput());
  const [table, setTable] = useState<ReportTable | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [printHtml, setPrintHtml] = useState<string | null>(null);
  const { toasts, push, dismiss } = useToasts();

  const range = useMemo(() => bounds(from, to), [from, to]);
  const rangeLabel = from === to ? from : `${from} → ${to}`;

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(null);
    buildReport(db, reportId, range)
      .then((t) => { if (!cancelled) setTable(t); })
      .catch((e) => { if (!cancelled) setError(errorText(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [db, reportId, range]);

  function quick(kind: "today" | "week" | "month" | "all") {
    const now = new Date();
    const t = todayInput();
    if (kind === "today") { setFrom(t); setTo(t); return; }
    if (kind === "all") { setFrom("2020-01-01"); setTo(t); return; }
    if (kind === "month") {
      setFrom(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`); setTo(t); return;
    }
    // week: Monday of the current week
    const day = (now.getDay() + 6) % 7; // 0 = Monday
    const mon = new Date(now); mon.setDate(now.getDate() - day);
    setFrom(`${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, "0")}-${String(mon.getDate()).padStart(2, "0")}`);
    setTo(t);
  }

  async function backup() {
    setError(null);
    try {
      const file = await exportBackup(db);
      push("success", `Backup saved to Downloads/${file}`);
    } catch (err) {
      push("error", `Backup failed: ${errorText(err)}`);
    }
  }

  function doPrint() {
    if (table) setPrintHtml(reportToHtml(LABELS[reportId], `${BUSINESS_NAME} · ${rangeLabel}`, table));
  }

  const usesRange = reportId !== "stock_balance" && reportId !== "low_stock";

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold text-brand">Reports</h2>
        <button onClick={backup} className="ml-auto rounded border border-brand px-3 py-1.5 text-sm text-brand hover:bg-brand hover:text-white">
          Export backup
        </button>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl bg-white p-4 shadow">
        <label className="text-sm">
          <span className="mb-1 block font-medium text-gray-600">Report</span>
          <select className="rounded border px-3 py-2" value={reportId} onChange={(e) => setReportId(e.target.value as ReportId)}>
            {REPORT_GROUPS.map((g) => (
              <optgroup key={g.group} label={g.group}>
                {g.items.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>

        <label className="text-sm">
          <span className="mb-1 block font-medium text-gray-600">From</span>
          <input type="date" className="rounded border px-3 py-2 disabled:bg-gray-100 disabled:text-gray-400" value={from} max={to} disabled={!usesRange} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium text-gray-600">To</span>
          <input type="date" className="rounded border px-3 py-2 disabled:bg-gray-100 disabled:text-gray-400" value={to} min={from} max={todayInput()} disabled={!usesRange} onChange={(e) => setTo(e.target.value)} />
        </label>

        <div className="flex gap-1">
          {([["today", "Today"], ["week", "This week"], ["month", "This month"], ["all", "All"]] as const).map(([k, lbl]) => (
            <button key={k} onClick={() => quick(k)} disabled={!usesRange} className="rounded border px-2 py-2 text-xs hover:bg-gray-50 disabled:opacity-40">{lbl}</button>
          ))}
        </div>

        <button onClick={doPrint} disabled={!table} className="ml-auto rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light disabled:opacity-50">
          Print
        </button>
      </div>

      {!usesRange && <p className="-mt-1 text-xs text-gray-400">This report is a live snapshot — the date range doesn&apos;t apply.</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}

      {/* Report */}
      <div className="overflow-hidden rounded-xl bg-white shadow">
        <div className="border-b px-4 py-3 font-semibold text-brand-light">{LABELS[reportId]}{usesRange ? ` · ${rangeLabel}` : ""}</div>
        {loading ? (
          <p className="px-4 py-10 text-center text-gray-400">Loading…</p>
        ) : table ? (
          <ReportView table={table} />
        ) : null}
      </div>

      {printHtml && <ReceiptModal title="Print report" html={printHtml} onClose={() => setPrintHtml(null)} />}
      <ToastHost toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

function ReportView({ table }: { table: ReportTable }) {
  return (
    <div className="overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 text-left text-gray-500">
          <tr>{table.columns.map((c, i) => <th key={i} className={"px-4 py-2 " + (c.right ? "text-right" : "")}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.map((row, ri) => (
            <tr key={ri} className="border-t">
              {row.map((cell, ci) => (
                <td key={ci} className={"px-4 py-2 " + (table.columns[ci]?.right ? "text-right tabular-nums" : "") + (cell === "LOW" ? " font-semibold text-red-600" : "")}>{cell}</td>
              ))}
            </tr>
          ))}
          {table.rows.length === 0 && (
            <tr><td colSpan={table.columns.length} className="px-4 py-10 text-center text-gray-400">{table.note ?? "No data for this range."}</td></tr>
          )}
        </tbody>
        {table.footer && (
          <tfoot>
            <tr className="border-t-2 border-gray-300 font-semibold">
              {table.footer.map((cell, i) => <td key={i} className={"px-4 py-2 " + (table.columns[i]?.right ? "text-right tabular-nums" : "")}>{cell}</td>)}
            </tr>
          </tfoot>
        )}
      </table>
      {table.rows.length > 0 && table.note && <p className="px-4 py-3 text-xs text-gray-400">{table.note}</p>}
    </div>
  );
}
