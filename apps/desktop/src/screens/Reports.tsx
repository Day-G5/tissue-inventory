import { useEffect, useState } from "react";
import type { Database } from "../data/db.js";
import { dailySales, stockBalance, type DailySales, type StockBalanceRow } from "../data/reports.js";
import { exportBackup } from "../data/backup.js";
import { formatNaira } from "@tissue/shared";

function todayInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function Reports({ db }: { db: Database }) {
  const [date, setDate] = useState(todayInput());
  const [sales, setSales] = useState<DailySales | null>(null);
  const [balance, setBalance] = useState<StockBalanceRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  async function backup() {
    setBackupMsg(null); setError(null);
    try {
      const file = await exportBackup(db);
      setBackupMsg(`Backup saved to Downloads/${file}`);
    } catch (err) {
      setError(`Backup failed: ${(err as Error).message}`);
    }
  }

  async function load(d: string) {
    setError(null);
    try {
      const [y, m, day] = d.split("-").map(Number);
      const target = new Date(y, m - 1, day);
      setSales(await dailySales(db, target));
      setBalance(await stockBalance(db));
    } catch (err) {
      setError((err as Error).message);
    }
  }
  useEffect(() => { load(date); }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold text-brand">Reports</h2>
        <input
          type="date"
          className="rounded border px-3 py-1.5"
          value={date}
          onChange={(e) => { setDate(e.target.value); load(e.target.value); }}
        />
        <button onClick={backup} className="ml-auto rounded border border-brand px-3 py-1.5 text-sm text-brand hover:bg-brand hover:text-white">
          Export backup
        </button>
      </div>
      {backupMsg && <p className="text-sm text-green-700">{backupMsg}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}

      {/* Daily sales */}
      <div className="rounded-xl bg-white p-5 shadow">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-semibold text-brand-light">Daily sales report</h3>
          {sales && (
            <div className="text-right">
              <div className="text-sm text-gray-500">{sales.count} sale(s)</div>
              <div className="text-xl font-bold">{formatNaira(sales.revenue_kobo)}</div>
            </div>
          )}
        </div>
        <table className="w-full text-sm">
          <thead className="text-left text-gray-500">
            <tr><th className="py-1">Order</th><th className="py-1">Customer</th><th className="py-1">Time</th><th className="py-1 text-right">Amount</th></tr>
          </thead>
          <tbody>
            {sales?.orders.map((o) => (
              <tr key={o.id} className="border-t">
                <td className="py-2">{o.order_no}</td>
                <td className="py-2 text-gray-500">{o.customer_name ?? "—"}</td>
                <td className="py-2 text-gray-500">{o.released_at ? new Date(o.released_at).toLocaleTimeString("en-NG", { timeStyle: "short" }) : "—"}</td>
                <td className="py-2 text-right font-medium">{formatNaira(o.total_kobo)}</td>
              </tr>
            ))}
            {sales && sales.orders.length === 0 && (
              <tr><td colSpan={4} className="py-6 text-center text-gray-400">No sales on this day.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Stock balance */}
      <div className="rounded-xl bg-white p-5 shadow">
        <h3 className="mb-3 font-semibold text-brand-light">Stock balance report</h3>
        <table className="w-full text-sm">
          <thead className="text-left text-gray-500">
            <tr><th className="py-1">Product</th><th className="py-1">Category</th><th className="py-1 text-right">On hand</th><th className="py-1 text-right">Low-stock</th></tr>
          </thead>
          <tbody>
            {balance.map((p) => (
              <tr key={p.id} className="border-t">
                <td className="py-2 font-medium">{p.name}</td>
                <td className="py-2 text-gray-500">{p.category ?? "—"}</td>
                <td className={"py-2 text-right " + (p.low ? "font-semibold text-red-600" : "")}>{p.qty_on_hand}</td>
                <td className="py-2 text-right text-gray-400">{p.low_stock_level}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
