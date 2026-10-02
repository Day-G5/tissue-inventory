import { useEffect, useMemo, useState } from "react";
import type { Database } from "../data/db.js";
import type { SessionUser } from "../data/auth.js";
import { listReceipts, getOrderWithItems, type ReceiptRow } from "../data/orders.js";
import { buildReceiptHtml } from "../lib/receipt.js";
import { ReceiptModal } from "../components/ReceiptModal.js";
import { OrderStatusBadge } from "../components/OrderStatusBadge.js";
import { onDataChanged } from "../data/events.js";
import { errorText } from "../lib/err.js";
import { formatNaira } from "@tissue/shared";

type Filter = "all" | "pending" | "released";

export function Receipts({ db, user }: { db: Database; user: SessionUser }) {
  const isAdmin = user.role === "admin";
  const [rows, setRows] = useState<ReceiptRow[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [receiptHtml, setReceiptHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    // Admin sees every device's receipts; a salesperson sees only their own.
    setRows(await listReceipts(db, isAdmin ? {} : { userId: user.id }));
  }
  useEffect(() => {
    reload().catch((e) => setError(errorText(e)));
    return onDataChanged(() => { reload().catch(() => {}); }); // live update on sync
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter !== "all" && r.status !== filter) return false;
      if (!q) return true;
      const hay = `${r.order_no} ${r.customer_name ?? ""} ${r.raised_by_name ?? ""}`.toLowerCase();
      return hay.includes(q);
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

  function when(iso: string): string {
    return new Date(iso).toLocaleString("en-NG", { dateStyle: "short", timeStyle: "short" });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold text-brand">{isAdmin ? "Receipts — all sales" : "My receipts"}</h2>
        <div className="flex gap-1 rounded-lg border bg-white p-0.5 text-sm">
          {(["all", "pending", "released"] as Filter[]).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={"rounded px-3 py-1 " + (filter === f ? "bg-brand text-white" : "text-gray-500 hover:text-brand")}
            >
              {f === "all" ? "All" : f === "pending" ? "Pending" : "Approved"}
            </button>
          ))}
        </div>
      </div>

      <input
        className="w-full rounded border px-3 py-2"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={isAdmin ? "Search by order no, customer or salesperson…" : "Search by order no or customer…"}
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
              <tr><td colSpan={isAdmin ? 7 : 6} className="py-10 text-center text-gray-400">No receipts yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {receiptHtml && <ReceiptModal html={receiptHtml} onClose={() => setReceiptHtml(null)} />}
    </div>
  );
}
