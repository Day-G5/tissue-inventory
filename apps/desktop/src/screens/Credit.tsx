import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { Database } from "../data/db.js";
import type { SessionUser } from "../data/auth.js";
import {
  listDebtors, recordPayment, listOrderPayments,
  type DebtorRow, type PaymentRow,
} from "../data/payments.js";
import { onDataChanged } from "../data/events.js";
import { useToasts, ToastHost } from "../components/Toast.js";
import { errorText } from "../lib/err.js";
import { formatNaira, nairaToKobo, rangeFromDates, todayStr, type PaymentMethod } from "@tissue/shared";

const PAGE = 100;

export function Credit({ db, user }: { db: Database; user: SessionUser }) {
  const isAdmin = user.role === "admin";
  const [rows, setRows] = useState<DebtorRow[]>([]);
  const [query, setQuery] = useState("");
  const [onlyOutstanding, setOnlyOutstanding] = useState(true);
  const [from, setFrom] = useState("2020-01-01");
  const [to, setTo] = useState(todayStr());
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState<DebtorRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { toasts, push, dismiss } = useToasts();

  const range = useMemo(() => rangeFromDates(from, to), [from, to]);

  async function loadPage(reset: boolean) {
    setLoading(true);
    try {
      const offset = reset ? 0 : rows.length;
      const page = await listDebtors(db, {
        userId: isAdmin ? undefined : user.id,
        from: range.start, to: range.end, onlyOutstanding, limit: PAGE, offset,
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

  useEffect(() => {
    loadPage(true).catch(() => {});
    return onDataChanged(() => { loadPage(true).catch(() => {}); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.start, range.end, onlyOutstanding]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => `${r.order_no} ${r.customer_name ?? ""} ${r.customer_phone ?? ""}`.toLowerCase().includes(q));
  }, [rows, query]);

  const totalOutstanding = useMemo(() => rows.reduce((a, r) => a + Math.max(0, r.outstanding_kobo), 0), [rows]);

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold text-brand">{isAdmin ? "Credit — debtors" : "My credit sales"}</h2>
        <div className="text-sm">
          <span className="text-gray-500">Outstanding (loaded): </span>
          <span className="font-semibold text-red-600">{formatNaira(totalOutstanding)}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl bg-white p-4 shadow">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyOutstanding} onChange={(e) => setOnlyOutstanding(e.target.checked)} />
          Only owing
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium text-gray-600">From</span>
          <input type="date" className="rounded border px-3 py-2" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium text-gray-600">To</span>
          <input type="date" className="rounded border px-3 py-2" value={to} min={from} max={todayStr()} onChange={(e) => setTo(e.target.value)} />
        </label>
        <input
          className="min-w-[12rem] flex-1 rounded border px-3 py-2 text-sm"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, phone or order no…"
          spellCheck={false}
        />
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="overflow-hidden rounded-xl bg-white shadow">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500">
            <tr>
              <th className="px-3 py-2">Customer</th>
              <th className="px-3 py-2">Order</th>
              <th className="px-3 py-2 text-right">Total</th>
              <th className="px-3 py-2 text-right">Paid</th>
              <th className="px-3 py-2 text-right">Owing</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.order_id} className="border-t align-middle">
                <td className="px-3 py-2">
                  <div className="font-medium">{r.customer_name ?? "—"}</div>
                  <div className="text-xs text-gray-400">{r.customer_phone ?? "no phone"}</div>
                </td>
                <td className="px-3 py-2 text-gray-500">
                  {r.order_no}
                  <div className="text-xs text-gray-400">{new Date(r.created_at).toLocaleString("en-NG", { dateStyle: "short", timeStyle: "short" })}</div>
                </td>
                <td className="px-3 py-2 text-right">{formatNaira(r.total_kobo)}</td>
                <td className="px-3 py-2 text-right text-gray-500">{formatNaira(r.paid_kobo)}</td>
                <td className={"px-3 py-2 text-right font-semibold " + (r.outstanding_kobo > 0 ? "text-red-600" : "text-green-700")}>
                  {r.outstanding_kobo > 0 ? formatNaira(r.outstanding_kobo) : "Cleared"}
                </td>
                <td className="px-3 py-2 text-right">
                  <button onClick={() => setActive(r)} className="rounded border px-3 py-1 text-xs text-brand hover:bg-brand hover:text-white">
                    {r.outstanding_kobo > 0 ? "Record / history" : "History"}
                  </button>
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr><td colSpan={6} className="py-10 text-center text-gray-400">{loading ? "Loading…" : "No credit sales in this range."}</td></tr>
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

      {active && (
        <CreditModal
          db={db}
          user={user}
          debtor={active}
          onClose={() => setActive(null)}
          onPaid={(msg) => { push("success", msg); setActive(null); loadPage(true).catch(() => {}); }}
          onError={(m) => push("error", m)}
        />
      )}

      <ToastHost toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

function CreditModal({
  db, user, debtor, onClose, onPaid, onError,
}: {
  db: Database;
  user: SessionUser;
  debtor: DebtorRow;
  onClose: () => void;
  onPaid: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [history, setHistory] = useState<PaymentRow[]>([]);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listOrderPayments(db, debtor.order_id).then(setHistory).catch((e) => setError(errorText(e)));
  }, [db, debtor.order_id]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const kobo = nairaToKobo(Number(amount) || 0);
    if (kobo <= 0) { setError("Enter an amount greater than zero."); return; }
    if (kobo > debtor.outstanding_kobo) { setError(`That's more than the ${formatNaira(debtor.outstanding_kobo)} outstanding.`); return; }
    setBusy(true);
    try {
      await recordPayment(db, user, { order_id: debtor.order_id, amount_kobo: kobo, method });
      onPaid(`Recorded ${formatNaira(kobo)} for ${debtor.customer_name ?? debtor.order_no}.`);
    } catch (err) {
      const m = errorText(err);
      setError(m); onError(m);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
        <h3 className="text-lg font-bold text-brand">{debtor.customer_name ?? "Credit customer"}</h3>
        <p className="mb-3 text-sm text-gray-500">
          {debtor.customer_phone ?? "no phone"} · {debtor.order_no}
        </p>

        <div className="mb-4 grid grid-cols-3 gap-2 text-center text-sm">
          <div className="rounded bg-gray-50 p-2"><div className="text-gray-400">Total</div><div className="font-semibold">{formatNaira(debtor.total_kobo)}</div></div>
          <div className="rounded bg-gray-50 p-2"><div className="text-gray-400">Paid</div><div className="font-semibold">{formatNaira(debtor.paid_kobo)}</div></div>
          <div className="rounded bg-gray-50 p-2"><div className="text-gray-400">Owing</div><div className={"font-semibold " + (debtor.outstanding_kobo > 0 ? "text-red-600" : "text-green-700")}>{formatNaira(debtor.outstanding_kobo)}</div></div>
        </div>

        {debtor.outstanding_kobo > 0 && (
          <form onSubmit={submit} className="mb-4">
            <label className="mb-1 block text-sm font-medium">Record a payment</label>
            <div className="flex gap-2">
              <input className="w-full rounded border px-3 py-2" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={`₦ (up to ${formatNaira(debtor.outstanding_kobo)})`} autoFocus />
              <select className="rounded border px-2 py-2 text-sm" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                <option value="cash">Cash</option>
                <option value="transfer">Transfer</option>
                <option value="pos">POS</option>
              </select>
              <button type="submit" disabled={busy} className="shrink-0 rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light disabled:opacity-60">
                {busy ? "…" : "Add"}
              </button>
            </div>
            {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
          </form>
        )}

        <div className="mb-4">
          <p className="mb-1 text-sm font-medium text-gray-600">Payment history</p>
          <div className="max-h-48 space-y-1 overflow-auto">
            {history.map((p) => (
              <div key={p.id} className="flex items-center justify-between border-t py-1.5 text-sm first:border-t-0">
                <span className="font-medium">{formatNaira(p.amount_kobo)} <span className="font-normal text-gray-400">· {p.method}</span></span>
                <span className="text-xs text-gray-400">{p.user_name ?? "—"} · {new Date(p.created_at).toLocaleString("en-NG", { dateStyle: "short", timeStyle: "short" })}</span>
              </div>
            ))}
            {history.length === 0 && <p className="py-3 text-center text-xs text-gray-400">No payments yet.</p>}
          </div>
        </div>

        <div className="flex justify-end">
          <button onClick={onClose} className="rounded border px-4 py-2 text-sm">Close</button>
        </div>
      </div>
    </div>
  );
}
