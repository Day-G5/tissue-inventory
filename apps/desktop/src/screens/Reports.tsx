import { errorText } from "../lib/err.js";
import { useEffect, useMemo, useState } from "react";
import type { Database } from "../data/db.js";
import { exportBackup } from "../data/backup.js";
import { ReceiptModal } from "../components/ReceiptModal.js";
import { useToasts, ToastHost } from "../components/Toast.js";
import { BUSINESS_NAME } from "../config.js";
import {
  buildReport, reportToHtml, rangeFromDates, todayStr, reportUsesRange,
  REPORT_GROUPS, REPORT_LABELS, type QueryFn, type ReportId, type ReportTable,
} from "@tissue/shared";

export function Reports({ db }: { db: Database }) {
  const [reportId, setReportId] = useState<ReportId>("sales_summary");
  const [from, setFrom] = useState(todayStr());
  const [to, setTo] = useState(todayStr());
  const [table, setTable] = useState<ReportTable | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [printHtml, setPrintHtml] = useState<string | null>(null);
  const { toasts, push, dismiss } = useToasts();

  // Run report SQL against the local database.
  const query = useMemo<QueryFn>(
    () => (sql, params = []) => db.select(sql, params) as Promise<Record<string, unknown>[]>,
    [db],
  );

  const range = useMemo(() => rangeFromDates(from, to), [from, to]);
  const rangeLabel = from === to ? from : `${from} → ${to}`;
  const usesRange = reportUsesRange(reportId);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(null);
    buildReport(query, reportId, range)
      .then((t) => { if (!cancelled) setTable(t); })
      .catch((e) => { if (!cancelled) setError(errorText(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, reportId, range]);

  function quick(kind: "today" | "week" | "month" | "all") {
    const now = new Date();
    const t = todayStr();
    if (kind === "today") { setFrom(t); setTo(t); return; }
    if (kind === "all") { setFrom("2020-01-01"); setTo(t); return; }
    if (kind === "month") {
      setFrom(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`); setTo(t); return;
    }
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
    if (table) setPrintHtml(reportToHtml(BUSINESS_NAME, REPORT_LABELS[reportId], `${BUSINESS_NAME} · ${rangeLabel}`, table));
  }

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
          <input type="date" className="rounded border px-3 py-2 disabled:bg-gray-100 disabled:text-gray-400" value={to} min={from} max={todayStr()} disabled={!usesRange} onChange={(e) => setTo(e.target.value)} />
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
        <div className="border-b px-4 py-3 font-semibold text-brand-light">{REPORT_LABELS[reportId]}{usesRange ? ` · ${rangeLabel}` : ""}</div>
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
