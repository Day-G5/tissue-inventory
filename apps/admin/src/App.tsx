import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { formatNaira } from "@tissue/shared";
import {
  login, fetchSummary, fetchTopProducts, fetchStockBalance, dayRange,
  type Summary, type TopProduct, type StockRow,
} from "./api.js";

const BUSINESS = "Timsur Farms";

export function App() {
  const [token, setToken] = useState<string | null>(null);
  const [name, setName] = useState<string>("");

  if (!token) return <Login onLogin={(t, n) => { setToken(t); setName(n); }} />;
  return <Dashboard token={token} name={name} onLogout={() => setToken(null)} />;
}

function Login({ onLogin }: { onLogin: (token: string, name: string) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const res = await login(username, password);
      onLogin(res.token, res.user.full_name);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl bg-white p-8 shadow">
        <h1 className="mb-1 text-2xl font-bold text-brand">{BUSINESS}</h1>
        <p className="mb-6 text-sm text-gray-500">Admin dashboard</p>
        <label className="mb-1 block text-sm font-medium">Username</label>
        <input className="mb-4 w-full rounded border border-gray-300 px-3 py-2" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
        <label className="mb-1 block text-sm font-medium">Password</label>
        <input type="password" className="mb-4 w-full rounded border border-gray-300 px-3 py-2" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={busy} className="w-full rounded bg-brand py-2 font-medium text-white hover:bg-brand-light disabled:opacity-60">
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}

function todayInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function Dashboard({ token, name, onLogout }: { token: string; name: string; onLogout: () => void }) {
  const [date, setDate] = useState(todayInput());
  const [summary, setSummary] = useState<Summary | null>(null);
  const [top, setTop] = useState<TopProduct[]>([]);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function load(d: string) {
    setLoading(true); setError(null);
    try {
      const { from, to } = dayRange(d);
      const [s, t, b] = await Promise.all([
        fetchSummary(token, from, to),
        fetchTopProducts(token, from, to, 5),
        fetchStockBalance(token),
      ]);
      setSummary(s);
      setTop(t.products);
      setStock(b.products);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(date); /* eslint-disable-next-line */ }, []);

  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-brand">{BUSINESS} — Admin</h1>
          <p className="text-sm text-gray-500">Signed in as {name}</p>
        </div>
        <button onClick={onLogout} className="text-sm text-brand underline">Sign out</button>
      </header>

      <div className="mb-6 flex items-center gap-3">
        <label className="text-sm font-medium">Date</label>
        <input type="date" className="rounded border px-3 py-1.5" value={date} onChange={(e) => { setDate(e.target.value); load(e.target.value); }} />
        {loading && <span className="text-sm text-gray-400">Loading…</span>}
      </div>

      {error && <p className="mb-4 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {summary && (
        <div className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Sales (day)" value={String(summary.sales_count)} />
          <Stat label="Revenue incl. VAT" value={formatNaira(summary.revenue_kobo, false)} />
          <Stat label="VAT (7.5%)" value={formatNaira(summary.vat_kobo, false)} />
          <Stat label="Low-stock items" value={String(summary.low_stock_count)} accent={summary.low_stock_count > 0} />
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Top products (day)">
          <table className="w-full text-sm">
            <thead className="text-left text-gray-500"><tr><th className="py-1">Product</th><th className="py-1 text-right">Qty</th><th className="py-1 text-right">Revenue</th></tr></thead>
            <tbody>
              {top.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="py-2">{p.name}</td>
                  <td className="py-2 text-right">{p.qty_sold}</td>
                  <td className="py-2 text-right font-medium">{formatNaira(p.revenue_kobo)}</td>
                </tr>
              ))}
              {top.length === 0 && <tr><td colSpan={3} className="py-6 text-center text-gray-400">No sales on this day.</td></tr>}
            </tbody>
          </table>
        </Card>

        <Card title="Stock balance">
          <table className="w-full text-sm">
            <thead className="text-left text-gray-500"><tr><th className="py-1">Product</th><th className="py-1 text-right">On hand</th><th className="py-1 text-right">Price</th></tr></thead>
            <tbody>
              {stock.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="py-2">{p.name}</td>
                  <td className={"py-2 text-right " + (p.qty_on_hand <= p.low_stock_level ? "font-semibold text-red-600" : "")}>{p.qty_on_hand}</td>
                  <td className="py-2 text-right text-gray-500">{formatNaira(p.sell_price_kobo)}</td>
                </tr>
              ))}
              {stock.length === 0 && <tr><td colSpan={3} className="py-6 text-center text-gray-400">No products yet.</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl bg-white p-5 shadow">
      <div className="text-sm text-gray-500">{label}</div>
      <div className={"mt-1 text-2xl font-bold " + (accent ? "text-red-600" : "text-brand")}>{value}</div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl bg-white p-5 shadow">
      <h3 className="mb-3 font-semibold text-brand-light">{title}</h3>
      {children}
    </div>
  );
}
