import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  reportToHtml, rangeFromDates, todayStr, reportUsesRange,
  REPORT_GROUPS, REPORT_LABELS, type ReportId, type ReportTable,
} from "@tissue/shared";
import { login, fetchReportTable } from "./api.js";

const BUSINESS = "Timsur Farms";
const SESSION_KEY = "tissue_admin_session";
const REFRESH_MS = 20_000;

interface Session { token: string; name: string }

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    return s && s.token ? s : null;
  } catch { return null; }
}
function saveSession(s: Session): void {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
function clearSession(): void {
  try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
}

export function App() {
  const [session, setSession] = useState<Session | null>(loadSession);

  function onLogin(token: string, name: string) {
    const s = { token, name };
    saveSession(s);
    setSession(s);
  }
  function onLogout() {
    clearSession();
    setSession(null);
  }

  if (!session) return <Login onLogin={onLogin} />;
  return <Dashboard session={session} onLogout={onLogout} />;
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

function Dashboard({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const { token, name } = session;
  const [reportId, setReportId] = useState<ReportId>("sales_summary");
  const [from, setFrom] = useState(todayStr());
  const [to, setTo] = useState(todayStr());
  const [table, setTable] = useState<ReportTable | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const usesRange = reportUsesRange(reportId);
  const rangeLabel = from === to ? from : `${from} → ${to}`;
  const range = useMemo(() => rangeFromDates(from, to), [from, to]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const t = await fetchReportTable(token, reportId, range.start, range.end);
      setTable(t);
      setUpdatedAt(new Date());
      setError(null);
    } catch (e) {
      const msg = (e as Error).message;
      // Token expired or invalid -> drop back to the sign-in screen.
      if (/expired|401/i.test(msg)) { onLogout(); return; }
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [token, reportId, range, onLogout]);

  // Load on change, then keep it live on a light interval (no page reload needed).
  useEffect(() => {
    let cancelled = false;
    void load();
    const id = setInterval(() => { if (!cancelled) void load(); }, REFRESH_MS);
    return () => { cancelled = true; clearInterval(id); };
  }, [load]);

  function quick(kind: "today" | "week" | "month" | "all") {
    const now = new Date();
    const t = todayStr();
    if (kind === "today") { setFrom(t); setTo(t); return; }
    if (kind === "all") { setFrom("2020-01-01"); setTo(t); return; }
    if (kind === "month") { setFrom(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`); setTo(t); return; }
    const day = (now.getDay() + 6) % 7;
    const mon = new Date(now); mon.setDate(now.getDate() - day);
    setFrom(`${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, "0")}-${String(mon.getDate()).padStart(2, "0")}`);
    setTo(t);
  }

  function doPrint() {
    if (!table) return;
    const html = reportToHtml(BUSINESS, REPORT_LABELS[reportId], `${BUSINESS} · ${usesRange ? rangeLabel : "snapshot"}`, table);
    const w = window.open("", "_blank", "width=900,height=700");
    if (!w) return;
    w.document.open(); w.document.write(html); w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  }

  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-brand">{BUSINESS} — Admin</h1>
          <p className="text-sm text-gray-500">Signed in as {name}</p>
        </div>
        <button onClick={onLogout} className="text-sm text-brand underline">Sign out</button>
      </header>

      {/* Controls */}
      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl bg-white p-4 shadow">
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
          <input type="date" className="rounded border px-3 py-2 disabled:bg-gray-100 disabled:text-gray-400" value={to} min={from} max={todayStr()} disabled={!usesRange} onChange={(e) => setTo(e.target.value)} />
        </label>
        <div className="flex gap-1">
          {([["today", "Today"], ["week", "This week"], ["month", "This month"], ["all", "All"]] as const).map(([k, lbl]) => (
            <button key={k} onClick={() => quick(k)} disabled={!usesRange} className="rounded border px-2 py-2 text-xs hover:bg-gray-50 disabled:opacity-40">{lbl}</button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={() => void load()} className="rounded border border-brand px-3 py-2 text-sm text-brand hover:bg-brand hover:text-white">
            {loading ? "Refreshing…" : "Refresh"}
          </button>
          <button onClick={doPrint} disabled={!table} className="rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light disabled:opacity-50">
            Print
          </button>
        </div>
      </div>

      <div className="mb-2 flex items-center gap-3 text-xs text-gray-400">
        {!usesRange && <span>This report is a live snapshot — the date range doesn&apos;t apply.</span>}
        <span className="ml-auto">{updatedAt ? `Updated ${updatedAt.toLocaleTimeString("en-NG")} · auto-refreshes` : "—"}</span>
      </div>

      {error && <p className="mb-4 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="overflow-hidden rounded-xl bg-white shadow">
        <div className="border-b px-4 py-3 font-semibold text-brand-light">{REPORT_LABELS[reportId]}{usesRange ? ` · ${rangeLabel}` : ""}</div>
        {!table && loading ? <p className="px-4 py-10 text-center text-gray-400">Loading…</p> : table ? <ReportView table={table} /> : null}
      </div>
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
