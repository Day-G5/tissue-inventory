import { useState } from "react";
import { formatNaira } from "@tissue/shared";
import { login, fetchSummary, type Summary } from "./api.js";

export function App() {
  const [token, setToken] = useState<string | null>(null);
  const [name, setName] = useState<string>("");

  if (!token) {
    return <Login onLogin={(t, n) => { setToken(t); setName(n); }} />;
  }
  return <Dashboard token={token} name={name} onLogout={() => setToken(null)} />;
}

function Login({ onLogin }: { onLogin: (token: string, name: string) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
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
        <h1 className="mb-1 text-2xl font-bold text-brand">Tissue Inventory</h1>
        <p className="mb-6 text-sm text-gray-500">Admin dashboard</p>

        <label className="mb-1 block text-sm font-medium">Username</label>
        <input
          className="mb-4 w-full rounded border border-gray-300 px-3 py-2"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoFocus
        />

        <label className="mb-1 block text-sm font-medium">Password</label>
        <input
          type="password"
          className="mb-4 w-full rounded border border-gray-300 px-3 py-2"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded bg-brand py-2 font-medium text-white hover:bg-brand-light disabled:opacity-60"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}

function Dashboard({ token, name, onLogout }: { token: string; name: string; onLogout: () => void }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setError(null);
    try {
      setSummary(await fetchSummary(token));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="mx-auto max-w-4xl p-6">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-brand">Dashboard</h1>
          <p className="text-sm text-gray-500">Signed in as {name}</p>
        </div>
        <button onClick={onLogout} className="text-sm text-brand underline">
          Sign out
        </button>
      </header>

      <button onClick={load} className="mb-6 rounded bg-brand px-4 py-2 text-white hover:bg-brand-light">
        Load today&apos;s summary
      </button>

      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

      {summary && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Stat label="Sales" value={String(summary.sales_count)} />
          <Stat label="Revenue" value={formatNaira(summary.revenue_kobo, false)} />
          <Stat label="Low-stock items" value={String(summary.low_stock_count)} />
        </div>
      )}

      <p className="mt-10 text-xs text-gray-400">
        Scaffold dashboard. Full reports (best/worst sellers, staff performance, stock ledger) land in milestone M4.
      </p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white p-5 shadow">
      <div className="text-sm text-gray-500">{label}</div>
      <div className="mt-1 text-2xl font-bold text-brand">{value}</div>
    </div>
  );
}
