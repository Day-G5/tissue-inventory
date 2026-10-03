import { errorText } from "../lib/err.js";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { Database } from "../data/db.js";
import type { SessionUser } from "../data/auth.js";
import { listProducts } from "../data/products.js";
import {
  receiveStock, removeStock, recentStockActivity, type StockActivityRow,
} from "../data/stock.js";
import { useToasts, ToastHost } from "../components/Toast.js";
import { requestSync } from "../data/sync.js";
import { onDataChanged } from "../data/events.js";
import { formatNaira, koboToNaira, nairaToKobo, rangeFromDates, todayStr, type Product } from "@tissue/shared";

const REASONS = ["Damage", "Return to supplier", "Internal use", "Correction", "Other"];
const ACT_PAGE = 30;
const ACT_STYLE: Record<"in" | "out" | "sale", string> = {
  in: "bg-green-100 text-green-700",
  out: "bg-amber-100 text-amber-700",
  sale: "bg-blue-100 text-blue-700",
};

function weekAgo(): string {
  const d = new Date();
  d.setDate(d.getDate() - 6);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function StockIn({ db, user }: { db: Database; user: SessionUser }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [activity, setActivity] = useState<StockActivityRow[]>([]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<null | "in" | "out">(null);
  const [error, setError] = useState<string | null>(null);
  const [actFrom, setActFrom] = useState(weekAgo());
  const [actTo, setActTo] = useState(todayStr());
  const [actMore, setActMore] = useState(false);
  const [actLoading, setActLoading] = useState(false);

  const { toasts, push, dismiss } = useToasts();
  const searchRef = useRef<HTMLInputElement>(null);
  const isAdmin = user.role === "admin";

  const actRange = useMemo(() => rangeFromDates(actFrom, actTo), [actFrom, actTo]);

  async function reloadProducts() {
    setProducts(await listProducts(db));
  }

  async function loadActivity(reset: boolean) {
    setActLoading(true);
    try {
      const offset = reset ? 0 : activity.length;
      const page = await recentStockActivity(db, {
        userId: isAdmin ? undefined : user.id,
        from: actRange.start, to: actRange.end, limit: ACT_PAGE, offset,
      });
      setActivity((prev) => (reset ? page : [...prev, ...page]));
      setActMore(page.length === ACT_PAGE);
    } finally {
      setActLoading(false);
    }
  }

  // Products + activity on mount, and whenever a sync pulls new data.
  useEffect(() => {
    reloadProducts().catch((e) => setError(errorText(e)));
    loadActivity(true).catch((e) => setError(errorText(e)));
    return onDataChanged(() => {
      reloadProducts().catch(() => {});
      loadActivity(true).catch(() => {});
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reload the activity feed when its date range changes.
  useEffect(() => {
    loadActivity(true).catch((e) => setError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actRange.start, actRange.end]);

  const selected = useMemo(
    () => products.find((p) => p.id === selectedId) ?? null,
    [products, selectedId],
  );

  const lowStock = useMemo(
    () => products.filter((p) => p.qty_on_hand <= p.low_stock_level),
    [products],
  );

  function label(p: Product): string {
    return `${p.brand ? `[${p.brand}] ` : ""}${p.name}`;
  }

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    const terms = q.split(/\s+/);
    return products.filter((p) => {
      const hay = `${p.name} ${p.brand ?? ""} ${p.item_code ?? ""}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [products, query]);

  function pickProduct(p: Product) {
    setSelectedId(p.id);
    setQuery(label(p));
    setOpen(false);
    setError(null);
  }

  function onQueryChange(v: string) {
    setQuery(v);
    setOpen(true);
    setHi(0);
    setSelectedId(null);
  }

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setHi((h) => Math.min(h + 1, matches.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHi((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      if (open && matches[hi]) { e.preventDefault(); pickProduct(matches[hi]); }
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  function onSaved(message: string) {
    push("success", message);
    setOverlay(null);
    reloadProducts().catch((e) => setError(errorText(e)));
    loadActivity(true).catch((e) => setError(errorText(e)));
    requestSync();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h2 className="text-xl font-bold text-brand">Stock</h2>

      {lowStock.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
          <p className="mb-2 font-medium text-amber-800">
            ⚠ {lowStock.length} product{lowStock.length > 1 ? "s" : ""} low on stock — time to reorder
          </p>
          <ul className="max-h-44 space-y-1 overflow-auto text-sm">
            {lowStock.map((p) => (
              <li key={p.id} className="flex justify-between gap-3">
                <span className="truncate">{label(p)}</span>
                <span className={"shrink-0 " + (p.qty_on_hand <= 0 ? "font-semibold text-red-600" : "text-amber-700")}>
                  {p.qty_on_hand} left · reorder at {p.low_stock_level}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Find a product, then receive or remove */}
      <div className="rounded-xl bg-white p-5 shadow">
        <div className="relative">
          <input
            ref={searchRef}
            className="w-full rounded border px-3 py-2"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 120)}
            onKeyDown={onSearchKey}
            placeholder="Type to find a product…"
            autoComplete="off"
            spellCheck={false}
          />
          {open && (
            <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded border bg-white shadow-lg">
              {matches.length === 0 && (
                <li className="px-3 py-2 text-sm text-gray-400">No matching product.</li>
              )}
              {matches.slice(0, 50).map((p, i) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => { e.preventDefault(); pickProduct(p); }}
                    onMouseEnter={() => setHi(i)}
                    className={"flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm " + (i === hi ? "bg-brand/10" : "hover:bg-gray-50")}
                  >
                    <span>{label(p)}</span>
                    <span className={"shrink-0 text-xs " + (p.qty_on_hand > 0 ? "text-gray-400" : "text-red-500")}>
                      {p.qty_on_hand} in stock
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {selected && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-gray-50 px-4 py-3">
            <div>
              <div className="font-medium">{label(selected)}</div>
              <div className="text-sm text-gray-500">
                {selected.qty_on_hand} in stock · cost {formatNaira(selected.cost_price_kobo)}
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={() => { setOverlay("in"); setError(null); }} className="rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light">Receive stock</button>
              <button onClick={() => { setOverlay("out"); setError(null); }} className="rounded border border-brand px-4 py-2 text-sm font-medium text-brand hover:bg-brand hover:text-white">Remove stock</button>
            </div>
          </div>
        )}

        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      </div>

      {/* Recent activity */}
      <div className="rounded-xl bg-white p-5 shadow">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-brand-light">
            {isAdmin ? "Stock activity" : "My stock activity"}
          </h3>
          <div className="flex items-center gap-1 text-xs text-gray-500">
            <input type="date" className="rounded border px-2 py-1" value={actFrom} max={actTo} onChange={(e) => setActFrom(e.target.value)} />
            <span>→</span>
            <input type="date" className="rounded border px-2 py-1" value={actTo} min={actFrom} max={todayStr()} onChange={(e) => setActTo(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1">
          {activity.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-3 border-t py-2 text-sm first:border-t-0">
              <div className="min-w-0">
                <span className={"mr-2 inline-block rounded px-1.5 py-0.5 text-xs font-medium " + ACT_STYLE[a.type]}>
                  {a.qty_delta > 0 ? `+${a.qty_delta}` : a.qty_delta}
                </span>
                <span className="font-medium">{a.product_name}</span>
                {a.type === "sale"
                  ? <span className="text-gray-500"> · Sale{a.order_no ? ` ${a.order_no}` : ""}</span>
                  : a.reason && <span className="text-gray-500"> · {a.reason}</span>}
              </div>
              <div className="shrink-0 text-right text-xs text-gray-400">
                {isAdmin && a.user_name && <div>{a.user_name}</div>}
                <div>{new Date(a.created_at).toLocaleString("en-NG", { dateStyle: "short", timeStyle: "short" })}</div>
              </div>
            </div>
          ))}
          {activity.length === 0 && <p className="py-6 text-center text-gray-400">{actLoading ? "Loading…" : "No stock activity in this range."}</p>}
        </div>
        {actMore && (
          <div className="mt-3 text-center">
            <button onClick={() => loadActivity(false)} disabled={actLoading} className="rounded border border-brand px-4 py-1.5 text-sm text-brand hover:bg-brand hover:text-white disabled:opacity-50">
              {actLoading ? "Loading…" : "Load more"}
            </button>
          </div>
        )}
      </div>

      {overlay && selected && (
        <StockOverlay
          db={db}
          user={user}
          mode={overlay}
          product={selected}
          onClose={() => setOverlay(null)}
          onSaved={onSaved}
          onError={(m) => push("error", m)}
        />
      )}

      <ToastHost toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

function StockOverlay({
  db, user, mode, product, onClose, onSaved, onError,
}: {
  db: Database;
  user: SessionUser;
  mode: "in" | "out";
  product: Product;
  onClose: () => void;
  onSaved: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState(mode === "in" ? String(koboToNaira(product.cost_price_kobo)) : "");
  const [reason, setReason] = useState(REASONS[0]);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const q = Number(qty);
    if (!Number.isInteger(q) || q <= 0) {
      const m = "Quantity must be a positive whole number.";
      setError(m); onError(m); return;
    }
    setBusy(true);
    try {
      if (mode === "in") {
        await receiveStock(db, user, {
          product_id: product.id, qty: q,
          unit_cost_kobo: cost ? nairaToKobo(Number(cost)) : null,
          note,
        });
        onSaved(`Received ${q} into ${product.name}.`);
      } else {
        await removeStock(db, user, { product_id: product.id, qty: q, reason, note });
        onSaved(`Removed ${q} from ${product.name} (${reason}).`);
      }
    } catch (err) {
      const m = errorText(err);
      setError(m); onError(m);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
        <h3 className="text-lg font-bold text-brand">
          {mode === "in" ? "Receive stock" : "Remove stock"}
        </h3>
        <p className="mb-4 text-sm text-gray-500">
          {product.brand ? `[${product.brand}] ` : ""}{product.name} · {product.qty_on_hand} in stock
        </p>

        <label className="mb-1 block text-sm font-medium">Quantity (bundles)</label>
        <input
          className="mb-3 w-full rounded border px-3 py-2"
          inputMode="numeric"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          autoFocus
          placeholder="e.g. 10"
        />

        {mode === "in" ? (
          <>
            <label className="mb-1 block text-sm font-medium">Cost ₦ / bundle</label>
            <input
              className="mb-3 w-full rounded border px-3 py-2"
              inputMode="decimal"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              placeholder="Cost price"
            />
          </>
        ) : (
          <>
            <label className="mb-1 block text-sm font-medium">Reason</label>
            <select className="mb-3 w-full rounded border px-3 py-2" value={reason} onChange={(e) => setReason(e.target.value)}>
              {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </>
        )}

        <label className="mb-1 block text-sm font-medium">Note <span className="font-normal text-gray-400">(optional)</span></label>
        <textarea
          className="mb-4 w-full rounded border px-3 py-2"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={mode === "in" ? "Supplier, invoice ref, etc." : "Anything the admin should know"}
        />

        {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border px-4 py-2 text-sm">Cancel</button>
          <button type="submit" disabled={busy} className="rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light disabled:opacity-60">
            {busy ? "Saving…" : mode === "in" ? "Receive" : "Remove"}
          </button>
        </div>
      </form>
    </div>
  );
}
