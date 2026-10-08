import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  reportToHtml, salesOrdersToHtml, orderPaymentLabel, formatNaira,
  rangeFromDates, todayStr, reportUsesRange,
  REPORT_GROUPS, REPORT_LABELS,
  type ReportId, type ReportTable, type SalesOrder, type ProductSalesRow,
} from "@tissue/shared";
import { login, fetchReportTable, fetchSalesOrders, fetchTopSellers } from "./api.js";

const BUSINESS = "Timsur Farms";
const SESSION_KEY = "tissue_admin_session";
const REFRESH_MS = 20_000;

type Tab = "overview" | "sales" | "tables";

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

// ---- date-range helpers ----
function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function weekStartYmd(): string {
  const now = new Date();
  const day = (now.getDay() + 6) % 7;
  const mon = new Date(now); mon.setDate(now.getDate() - day);
  return ymd(mon);
}
function monthStartYmd(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
}

/** Open a printable document in a new window (→ browser Print / Save as PDF). */
function openPrint(html: string): void {
  const w = window.open("", "_blank", "width=900,height=700");
  if (!w) return;
  w.document.open(); w.document.write(html); w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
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
  const [tab, setTab] = useState<Tab>("overview");

  // A 401 anywhere drops back to the sign-in screen.
  const onAuthError = useCallback((msg: string): boolean => {
    if (/expired|401/i.test(msg)) { onLogout(); return true; }
    return false;
  }, [onLogout]);

  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-6 flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold text-brand">{BUSINESS} — Admin</h1>
          <p className="text-sm text-gray-500">Signed in as {session.name}</p>
        </div>
        <div className="ml-auto flex gap-1 rounded-lg bg-gray-100 p-1">
          {([["overview", "Overview"], ["sales", "Sales detail"], ["tables", "Report tables"]] as const).map(([k, lbl]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={"rounded-md px-3 py-1.5 text-sm font-medium transition " + (tab === k ? "bg-white text-brand shadow" : "text-gray-500 hover:text-gray-700")}
            >
              {lbl}
            </button>
          ))}
        </div>
        <button onClick={onLogout} className="text-sm text-brand underline">Sign out</button>
      </header>

      {tab === "overview" && <Overview token={session.token} onAuthError={onAuthError} />}
      {tab === "sales" && <SalesDetail token={session.token} onAuthError={onAuthError} />}
      {tab === "tables" && <ReportTables token={session.token} onAuthError={onAuthError} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------
function Overview({ token, onAuthError }: { token: string; onAuthError: (msg: string) => boolean }) {
  const [today, setToday] = useState<ProductSalesRow[]>([]);
  const [week, setWeek] = useState<ProductSalesRow[]>([]);
  const [month, setMonth] = useState<ProductSalesRow[]>([]);
  const [allTime, setAllTime] = useState<ProductSalesRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const t = todayStr();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [d, w, m, a] = await Promise.all([
        fetchTopSellers(token, rangeFromDates(t, t).start, rangeFromDates(t, t).end),
        fetchTopSellers(token, rangeFromDates(weekStartYmd(), t).start, rangeFromDates(weekStartYmd(), t).end),
        fetchTopSellers(token, rangeFromDates(monthStartYmd(), t).start, rangeFromDates(monthStartYmd(), t).end),
        fetchTopSellers(token, rangeFromDates("2020-01-01", t).start, rangeFromDates("2020-01-01", t).end),
      ]);
      setToday(d); setWeek(w); setMonth(m); setAllTime(a); setError(null);
    } catch (e) {
      const msg = (e as Error).message;
      if (!onAuthError(msg)) setError(msg);
    } finally {
      setLoading(false);
    }
  }, [token, t, onAuthError]);

  useEffect(() => {
    let cancelled = false;
    void load();
    const id = setInterval(() => { if (!cancelled) void load(); }, REFRESH_MS);
    return () => { cancelled = true; clearInterval(id); };
  }, [load]);

  if (error) return <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <TopSellersCard title="Top selling · today" subtitle={t} items={today} loading={loading} />
        <TopSellersCard title="Top selling · this week" subtitle={`since ${weekStartYmd()}`} items={week} loading={loading} />
        <TopSellersCard title="Top selling · this month" subtitle={`since ${monthStartYmd()}`} items={month} loading={loading} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl bg-white p-5 shadow">
          <h3 className="font-semibold text-brand">All-time top selling</h3>
          <p className="mb-3 text-xs text-gray-400">Total revenue (ex-VAT), all dates.</p>
          <TopSellersList items={allTime} loading={loading} max={12} />
        </div>
        <div className="rounded-xl bg-white p-5 shadow">
          <h3 className="font-semibold text-brand">Mix · all-time</h3>
          <p className="mb-3 text-xs text-gray-400">Share of revenue by product.</p>
          <MixDoughnut items={allTime} loading={loading} />
        </div>
      </div>
      <ComparePeriods token={token} onAuthError={onAuthError} />
    </div>
  );
}

function ComparePeriods({ token, onAuthError }: { token: string; onAuthError: (msg: string) => boolean }) {
  const t = todayStr();
  const [aFrom, setAFrom] = useState(weekStartYmd());
  const [aTo, setATo] = useState(t);
  const [bFrom, setBFrom] = useState(monthStartYmd());
  const [bTo, setBTo] = useState(t);
  const [a, setA] = useState<ProductSalesRow[]>([]);
  const [b, setB] = useState<ProductSalesRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const ra = rangeFromDates(aFrom, aTo), rb = rangeFromDates(bFrom, bTo);
    Promise.all([fetchTopSellers(token, ra.start, ra.end), fetchTopSellers(token, rb.start, rb.end)])
      .then(([x, y]) => { if (!cancelled) { setA(x); setB(y); } })
      .catch((e) => { if (!cancelled) onAuthError((e as Error).message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [token, aFrom, aTo, bFrom, bTo, onAuthError]);

  return (
    <div className="rounded-xl bg-white p-5 shadow">
      <h3 className="font-semibold text-brand">Compare periods</h3>
      <p className="mb-4 text-xs text-gray-400">Rankings for the dates you choose — lists update as you change the ranges.</p>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {([["A", aFrom, setAFrom, aTo, setATo, a], ["B", bFrom, setBFrom, bTo, setBTo, b]] as const).map(
          ([label, from, setFrom, to, setTo, items]) => (
            <div key={label}>
              <div className="mb-3 flex flex-wrap items-end gap-2">
                <span className="text-sm font-semibold text-gray-700">Period {label}</span>
                <label className="text-xs text-gray-500">From
                  <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="ml-1 rounded border px-2 py-1 text-sm" />
                </label>
                <label className="text-xs text-gray-500">To
                  <input type="date" value={to} min={from} max={todayStr()} onChange={(e) => setTo(e.target.value)} className="ml-1 rounded border px-2 py-1 text-sm" />
                </label>
              </div>
              <TopSellersList items={items} loading={loading} max={8} />
            </div>
          ),
        )}
      </div>
    </div>
  );
}

function TopSellersCard({ title, subtitle, items, loading }: { title: string; subtitle: string; items: ProductSalesRow[]; loading: boolean }) {
  return (
    <div className="flex min-h-[220px] flex-col rounded-xl bg-white p-5 shadow">
      <h3 className="font-semibold text-brand">{title}</h3>
      <p className="mb-3 text-xs text-gray-400">{subtitle}</p>
      <TopSellersList items={items} loading={loading} max={6} />
    </div>
  );
}

function TopSellersList({ items, loading, max }: { items: ProductSalesRow[]; loading: boolean; max: number }) {
  if (loading) return <p className="py-6 text-center text-sm text-gray-400">Loading…</p>;
  if (items.length === 0) return <p className="py-6 text-sm text-gray-400">No sales in this period.</p>;
  return (
    <div className="max-h-80 overflow-y-auto pr-1">
      {items.slice(0, max).map((x, i) => (
        <div key={x.id} className="flex items-center justify-between gap-3 border-b border-gray-50 py-2 last:border-0">
          <div className="flex min-w-0 items-center gap-2">
            <span className="w-5 shrink-0 text-xs text-gray-400">{i + 1}.</span>
            <div className="min-w-0">
              <p className="truncate text-sm text-gray-800">{x.name}</p>
              <p className="text-xs text-gray-400">{x.brand ?? "—"} · {x.qty} sold</p>
            </div>
          </div>
          <span className="shrink-0 whitespace-nowrap text-sm tabular-nums text-gray-700">{formatNaira(x.revenue)}</span>
        </div>
      ))}
    </div>
  );
}

const MIX_COLORS = ["#0b3d5c", "#1d7fb8", "#38b2ac", "#f6ad55", "#e53e3e", "#805ad5", "#a0aec0"];

function MixDoughnut({ items, loading }: { items: ProductSalesRow[]; loading: boolean }) {
  if (loading) return <p className="py-6 text-center text-sm text-gray-400">Loading…</p>;
  const positive = items.filter((x) => x.revenue > 0);
  if (positive.length === 0) return <p className="py-6 text-sm text-gray-400">No sales data yet.</p>;

  const top = positive.slice(0, 6);
  const othersVal = positive.slice(6).reduce((a, x) => a + x.revenue, 0);
  const slices = [
    ...top.map((x, i) => ({ label: x.name, value: x.revenue, color: MIX_COLORS[i] })),
    ...(othersVal > 0 ? [{ label: "Others", value: othersVal, color: MIX_COLORS[6] }] : []),
  ];
  const total = slices.reduce((a, s) => a + s.value, 0);
  const R = 60, CIRC = 2 * Math.PI * R;
  let offset = 0;

  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg viewBox="0 0 160 160" className="h-40 w-40 shrink-0">
        <g transform="rotate(-90 80 80)">
          {slices.map((s, i) => {
            const len = (s.value / total) * CIRC;
            const el = (
              <circle
                key={i} cx="80" cy="80" r={R} fill="none" stroke={s.color} strokeWidth="26"
                strokeDasharray={`${len} ${CIRC - len}`} strokeDashoffset={-offset}
              />
            );
            offset += len;
            return el;
          })}
        </g>
      </svg>
      <ul className="min-w-0 flex-1 space-y-1.5">
        {slices.map((s, i) => (
          <li key={i} className="flex items-center justify-between gap-2 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: s.color }} />
              <span className="truncate text-gray-700">{s.label}</span>
            </span>
            <span className="shrink-0 text-xs tabular-nums text-gray-400">{((s.value / total) * 100).toFixed(1)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sales detail
// ---------------------------------------------------------------------------
function SalesDetail({ token, onAuthError }: { token: string; onAuthError: (msg: string) => boolean }) {
  const [from, setFrom] = useState(todayStr());
  const [to, setTo] = useState(todayStr());
  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const range = useMemo(() => rangeFromDates(from, to), [from, to]);
  const rangeLabel = from === to ? from : `${from} → ${to}`;

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const o = await fetchSalesOrders(token, range.start, range.end);
      setOrders(o); setExpanded({});
    } catch (e) {
      const msg = (e as Error).message;
      if (!onAuthError(msg)) setError(msg);
    } finally {
      setLoading(false);
    }
  }, [token, range, onAuthError]);

  useEffect(() => { void load(); }, [load]);

  function quick(kind: "today" | "week" | "month" | "all") {
    const t = todayStr();
    if (kind === "today") { setFrom(t); setTo(t); return; }
    if (kind === "all") { setFrom("2020-01-01"); setTo(t); return; }
    if (kind === "month") { setFrom(monthStartYmd()); setTo(t); return; }
    setFrom(weekStartYmd()); setTo(t);
  }

  const totals = useMemo(() => {
    const gross = orders.reduce((n, o) => n + o.total_kobo, 0);
    const units = orders.reduce((n, o) => n + o.lines.reduce((s, l) => s + l.qty, 0), 0);
    return { gross, units, count: orders.length };
  }, [orders]);

  return (
    <div className="space-y-4">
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
          {([["today", "Today"], ["week", "This week"], ["month", "This month"], ["all", "All"]] as const).map(([k, lbl]) => (
            <button key={k} onClick={() => quick(k)} className="rounded border px-2 py-2 text-xs hover:bg-gray-50">{lbl}</button>
          ))}
        </div>
        <button
          onClick={() => openPrint(salesOrdersToHtml(BUSINESS, rangeLabel, orders))}
          disabled={orders.length === 0}
          className="ml-auto rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light disabled:opacity-50"
        >
          Print / save as PDF
        </button>
      </div>

      {error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="grid grid-cols-3 gap-4">
        <HeroStat label="Gross (incl. VAT)" value={formatNaira(totals.gross)} big />
        <HeroStat label="Orders" value={String(totals.count)} />
        <HeroStat label="Units sold" value={String(totals.units)} />
      </div>

      <div className="rounded-xl bg-white p-5 shadow">
        <h3 className="mb-3 font-semibold text-gray-700">Orders ({orders.length})</h3>
        {loading ? (
          <p className="py-8 text-center text-gray-400">Loading…</p>
        ) : orders.length === 0 ? (
          <p className="py-8 text-sm text-gray-400">No orders in this period.</p>
        ) : (
          <ul className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
            {orders.map((o) => {
              const open = !!expanded[o.order_no];
              const time = new Date(o.released_at).toLocaleString("en-NG", { dateStyle: "short", timeStyle: "short" });
              return (
                <li key={o.order_no} className="overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
                  <button
                    onClick={() => setExpanded((p) => ({ ...p, [o.order_no]: !p[o.order_no] }))}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-gray-100"
                  >
                    <span className="min-w-0">
                      <span className="font-medium text-gray-800">{o.order_no}</span>
                      <span className="ml-2 text-xs text-gray-400">{time} · {o.staff ?? "—"}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className={"rounded-full px-2 py-0.5 text-[10px] font-bold uppercase " + (o.is_credit ? "bg-amber-100 text-amber-800" : "bg-gray-200 text-gray-600")}>
                        {orderPaymentLabel(o)}
                      </span>
                      <span className="font-semibold tabular-nums text-brand">{formatNaira(o.total_kobo)}</span>
                      <span className="w-4 text-center text-xs text-gray-400">{open ? "▴" : "▾"}</span>
                    </span>
                  </button>
                  {open && (
                    <div className="space-y-1.5 border-t border-gray-200 bg-white px-4 py-3">
                      {o.customer_name && (
                        <p className="text-xs text-gray-500">Customer: {o.customer_name}{o.customer_phone ? ` (${o.customer_phone})` : ""}</p>
                      )}
                      {o.lines.map((l, i) => (
                        <div key={i} className="flex justify-between gap-4 text-sm text-gray-700">
                          <span className="min-w-0">
                            <span className="font-medium">{l.product}</span>
                            <span className="text-gray-400"> × {l.qty}</span>
                            {l.modified && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800">Mod</span>}
                          </span>
                          <span className="shrink-0 tabular-nums">{formatNaira(l.line_total_kobo)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function HeroStat({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <div className="rounded-xl bg-white p-5 shadow">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{label}</p>
      <p className={"mt-1 font-bold tabular-nums text-brand " + (big ? "text-2xl sm:text-3xl" : "text-2xl")}>{value}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Report tables (existing 16-report suite, branded print)
// ---------------------------------------------------------------------------
function ReportTables({ token, onAuthError }: { token: string; onAuthError: (msg: string) => boolean }) {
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
      setTable(t); setUpdatedAt(new Date()); setError(null);
    } catch (e) {
      const msg = (e as Error).message;
      if (!onAuthError(msg)) setError(msg);
    } finally {
      setLoading(false);
    }
  }, [token, reportId, range, onAuthError]);

  useEffect(() => {
    let cancelled = false;
    void load();
    const id = setInterval(() => { if (!cancelled) void load(); }, REFRESH_MS);
    return () => { cancelled = true; clearInterval(id); };
  }, [load]);

  function quick(kind: "today" | "week" | "month" | "all") {
    const t = todayStr();
    if (kind === "today") { setFrom(t); setTo(t); return; }
    if (kind === "all") { setFrom("2020-01-01"); setTo(t); return; }
    if (kind === "month") { setFrom(monthStartYmd()); setTo(t); return; }
    setFrom(weekStartYmd()); setTo(t);
  }

  function doPrint() {
    if (!table) return;
    openPrint(reportToHtml(BUSINESS, REPORT_LABELS[reportId], `${BUSINESS} · ${usesRange ? rangeLabel : "snapshot"}`, table));
  }

  return (
    <div>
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
