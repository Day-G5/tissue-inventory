import { errorText } from "../lib/err.js";
import { useEffect, useState } from "react";
import type { Database } from "../data/db.js";
import type { SessionUser } from "../data/auth.js";
import { dailySales, type DailySales } from "../data/reports.js";
import { formatNaira } from "@tissue/shared";

function todayInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function MyReport({ db, user }: { db: Database; user: SessionUser }) {
  const [date, setDate] = useState(todayInput());
  const [data, setData] = useState<DailySales | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(d: string) {
    setError(null);
    try {
      const [y, m, day] = d.split("-").map(Number);
      setData(await dailySales(db, new Date(y, m - 1, day), user.id));
    } catch (err) {
      setError(errorText(err));
    }
  }
  useEffect(() => { load(date); }, []);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold text-brand">My sales</h2>
        <input type="date" className="rounded border px-3 py-1.5" value={date} onChange={(e) => { setDate(e.target.value); load(e.target.value); }} />
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            <Stat label="Sales" value={String(data.count)} />
            <Stat label="Total taken" value={formatNaira(data.revenue_kobo, false)} />
            <Stat label="Cash" value={formatNaira(data.cash_kobo, false)} />
            <Stat label="Transfer" value={formatNaira(data.transfer_kobo, false)} />
            <Stat label="POS" value={formatNaira(data.pos_kobo, false)} />
          </div>

          <div className="rounded-xl bg-white p-5 shadow">
            <h3 className="mb-3 font-semibold text-brand-light">My orders</h3>
            <table className="w-full text-sm">
              <thead className="text-left text-gray-500">
                <tr><th className="py-1">Order</th><th className="py-1">Customer</th><th className="py-1">Pay</th><th className="py-1 text-right">Amount</th></tr>
              </thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={o.id} className="border-t">
                    <td className="py-2">{o.order_no}</td>
                    <td className="py-2 text-gray-500">{o.customer_name ?? "—"}</td>
                    <td className="py-2 text-gray-500">{o.payment_method ?? "cash"}</td>
                    <td className="py-2 text-right font-medium">{formatNaira(o.total_kobo)}</td>
                  </tr>
                ))}
                {data.orders.length === 0 && (
                  <tr><td colSpan={4} className="py-6 text-center text-gray-400">No sales on this day.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white p-4 shadow">
      <div className="text-sm text-gray-500">{label}</div>
      <div className="mt-1 text-xl font-bold text-brand">{value}</div>
    </div>
  );
}
