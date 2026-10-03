import { useEffect, useMemo, useState } from "react";
import type { Database } from "../data/db.js";
import type { SessionUser } from "../data/auth.js";
import { listReceipts, getOrderWithItems, type ReceiptRow } from "../data/orders.js";
import { buildReceiptHtml } from "../lib/receipt.js";
import { ReceiptModal } from "../components/ReceiptModal.js";
import { OrderStatusBadge } from "../components/OrderStatusBadge.js";
import { onDataChanged } from "../data/events.js";
import { errorText } from "../lib/err.js";
import { formatNaira, rangeFromDates, todayStr } from "@tissue/shared";

type Filter = "all" | "pending" | "released";
const PAGE = 100;

export function Receipts({ db, user }: { db: Database; user: SessionUser }) {
  const isAdmin = user.role === "admin";
  const [rows, setRows] = useState<ReceiptRow[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [from, setFrom] = useState(weekAgo());
  const [to, setTo] = useState(todayStr());
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [receiptHtml, setReceiptHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(() => rangeFromDates(from, to), [from, to]);

  // Fetch a page. reset=true replaces the list (new filters); else appends ("load more").
  async function loadPage(reset: boolean) {
    setLoading(true);
    try {
      const offset = reset ? 0 : rows.length;
      const page = await listReceipts(db, {
        userId: isAdmin ? undefined : user.id,
        from: range.start, to: range.end, limit: PAGE, offset,
      });
      setRows((prev) => (reset ? page : [...prev, ...page]));
      setHasMore(page.length === PAGE);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }

  // Reload first page whenever the date range changes, and on incoming sync.
  useEffect(() => {
    loadPage(true).catch(() => {});
    return onDataChanged(() => { loadPage(true).catch(() => {}); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.start, range.end]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter !== "all" && r.status !== filter) return false;
      if (!q) return true;
      return `${r.order_no} ${r.customer_name ?? ""} ${r.raised_by_name ?? ""}`.toLowerCase().includes(q);
    });
  }, [rows, query, filter]);

  async function openReceipt(id: string) {
    try {
      const full = await getOrderWithItems(db, id);
      if (full) setReceiptHtml(buildReceiptHtml(full.order, full.items, full.raisedByName ?? "—", full.releasedByName));
    } catch (e) {
      setError(errorText(e));
    }
  }

  function quick(kind: "today" | "week" | "month" | "all") {
    const t = todayStr();
    if (kind === "today") { setFrom(t); setTo(t); return; }
    if (kind === "all") { setFrom("2020-01-01"); setTo(t); return; }
    if (kind === "month") { const d = new Date(); setFrom(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`); setTo(t); return; }
    setFrom(weekAgo()); setTo(t);
  }

  function when(iso: string): string {
    return new Date(iso).toLocaleString("en-NG", { dateStyle: "short", timeStyle: "short" });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold text-brand">{isAdmin ? "Receipts — all sales" : "My receipts"}</h2>
        <div className="flex gap-1 rounded-lg border bg-white p-0.5 text-sm">
          {(["all", "pending", "released"] as Filter[]).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={"rounded px-3 py-1 " + (filter === f ? "bg-brand text-white" : "text-gray-500 hover:text-brand")}>
              {f === "all" ? "All" : f === "pending" ? "Pending" : "Approved"}
            </button>
          ))}
        </div>
      </div>

      {/* Date range */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl bg-white p-4 shadow">
        <label className="text-sm">
          <span className="mb-1 block font-medium text-gray-600">From</span>
          <input type="date" className="rounded border px-3 py-2" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium text-gray-600">To</span>
          <input type="date" className="rounded border px-3 py-2" value={to} min={from} max={todayStr()} onChange={(e) => setTo(e.target.value)} />
        </label>
        <div className="flex gap-1">
          {([["today", "Today"], ["week", "7 days"], ["month", "This month"], ["all", "All"]] as const).map(([k, lbl]) => (
            <button key={k} onClick={() => quick(k)} className="rounded border px-2 py-2 text-xs hover:bg-gray-50">{lbl}</button>
          ))}
        </div>
      </div>

      <input
        className="w-full rounded border px-3 py-2"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={isAdmin ? "Search loaded rows by order no, customer or salesperson…" : "Search loaded rows by order no or customer…"}
        autoComplete="off"
        spellCheck={false}
      />

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="overflow-hidden rounded-xl bg-white shadow">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500">
            <tr>
              <th className="px-3 py-2">Order</th>
              <th className="px-3 py-2">When</th>
              <th className="px-3 py-2">Customer</th>
              {isAdmin && <th className="px-3 py-2">Salesperson</th>}
              <th className="px-3 py-2 text-right">Total</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="border-t align-middle">
                <td className="px-3 py-2 font-medium">{r.order_no}</td>
                <td className="px-3 py-2 text-gray-500">{when(r.created_at)}</td>
                <td className="px-3 py-2 text-gray-500">{r.customer_name ?? "—"}</td>
                {isAdmin && <td className="px-3 py-2 text-gray-500">{r.raised_by_name ?? "—"}</td>}
                <td className="px-3 py-2 text-right font-medium">{formatNaira(r.total_kobo)}</td>
                <td className="px-3 py-2"><OrderStatusBadge status={r.status} /></td>
                <td className="px-3 py-2 text-right">
                  <button onClick={() => openReceipt(r.id)} className="rounded border px-3 py-1 text-xs text-brand hover:bg-brand hover:text-white">
                    Open / print
                  </button>
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr><td colSpan={isAdmin ? 7 : 6} className="py-10 text-center text-gray-400">{loading ? "Loading…" : "No receipts in this range."}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-center gap-3 text-sm text-gray-400">
        <span>{rows.length} loaded</span>
        {hasMore && (
          <button onClick={() => loadPage(false)} disabled={loading} className="rounded border border-brand px-4 py-1.5 text-brand hover:bg-brand hover:text-white disabled:opacity-50">
            {loading ? "Loading…" : "Load more"}
          </button>
        )}
      </div>

      {receiptHtml && <ReceiptModal html={receiptHtml} onClose={() => setReceiptHtml(null)} />}
    </div>
  );
}

function weekAgo(): string {
  const d = new Date();
  d.setDate(d.getDate() - 6); // last 7 days inclusive of today
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
