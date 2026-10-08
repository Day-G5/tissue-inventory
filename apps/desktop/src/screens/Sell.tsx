import { useEffect, useMemo, useRef, useState } from "react";
import type { Database } from "../data/db.js";
import type { SessionUser } from "../data/auth.js";
import { listProducts } from "../data/products.js";
import {
  raiseOrder, releaseOrder, cancelOrder, listTodayOrders, getOrderWithItems, orderShortfalls,
  type CartLine,
} from "../data/orders.js";
import { recordPayment } from "../data/payments.js";
import { buildReceiptHtml } from "../lib/receipt.js";
import { ReceiptModal } from "../components/ReceiptModal.js";
import { OrderStatusBadge } from "../components/OrderStatusBadge.js";
import { requestSync } from "../data/sync.js";
import { onDataChanged } from "../data/events.js";
import { useToasts, ToastHost } from "../components/Toast.js";
import { errorText } from "../lib/err.js";
import {
  formatNaira, koboToNaira, nairaToKobo, orderVatTotals,
  type Product, type Order, type PaymentMethod,
} from "@tissue/shared";

// Orders the user has cleared from the Sell list (per-device, UI-only — the sale
// itself is untouched and still lives in the Receipts tab).
const DISMISS_KEY = "sell_dismissed_orders";
function loadDismissed(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISS_KEY) ?? "[]")); } catch { return new Set(); }
}
function saveDismissed(ids: Set<string>): void {
  try { localStorage.setItem(DISMISS_KEY, JSON.stringify([...ids])); } catch { /* ignore */ }
}

export function Sell({ db, user }: { db: Database; user: SessionUser }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [productId, setProductId] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [qty, setQty] = useState("1");
  const [price, setPrice] = useState("");
  const [customer, setCustomer] = useState("");
  const [phone, setPhone] = useState("");
  const [payment, setPayment] = useState<PaymentMethod | "credit" | "">("");
  const [deposit, setDeposit] = useState("");
  const [depositMethod, setDepositMethod] = useState<PaymentMethod>("cash");
  const [note, setNote] = useState("");
  const [receiptHtml, setReceiptHtml] = useState<string | null>(null);
  const [confirmAdd, setConfirmAdd] = useState<{ line: CartLine; warnings: string[] } | null>(null);
  const [releaseWarn, setReleaseWarn] = useState<{ orderId: string; shortfalls: string[] } | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(loadDismissed);
  const [error, setError] = useState<string | null>(null);

  const { toasts, push, dismiss } = useToasts();
  const searchRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);

  const isAdmin = user.role === "admin";
  const canApprove = isAdmin || user.can_approve === 1; // may release orders
  const isCredit = payment === "credit";
  // The settlement method for a non-credit sale (null for credit or unset).
  const paymentMethod: PaymentMethod | null =
    payment === "cash" || payment === "transfer" || payment === "pos" ? payment : null;
  const [pendingDeposit, setPendingDeposit] = useState<{ orderId: string; amount_kobo: number; method: PaymentMethod } | null>(null);

  // Validate the customer details a credit sale needs. Returns an error or null.
  function creditError(): string | null {
    if (!isCredit) return null;
    if (!customer.trim()) return "Credit sale: enter the customer's name.";
    if (!phone.trim()) return "Credit sale: enter the customer's phone number.";
    return null;
  }

  function resetSaleForm() {
    setCart([]); setCustomer(""); setPhone(""); setPayment(""); setNote("");
    setDeposit("");
  }

  async function raiseAndApprove() {
    setError(null);
    if (cart.length === 0) return;
    if (!payment) {
      const m = "Select a payment type before selling.";
      setError(m); push("error", m);
      return;
    }
    const ce = creditError();
    if (ce) { setError(ce); push("error", ce); return; }
    try {
      const { order } = await raiseOrder(db, user, {
        customer_name: customer,
        customer_phone: isCredit ? phone : null,
        is_credit: isCredit,
        payment_method: paymentMethod,
        note, lines: cart,
      });
      // A deposit taken now is recorded as the first payment once released.
      const depKobo = isCredit ? nairaToKobo(Number(deposit) || 0) : 0;
      setPendingDeposit(depKobo > 0 ? { orderId: order.id, amount_kobo: depKobo, method: depositMethod } : null);
      resetSaleForm();
      await reload();
      await release(order.id); // shortfall-aware; prints the released (approved) receipt
    } catch (err) {
      setError(errorText(err)); push("error", errorText(err));
    }
  }

  async function reload() {
    setProducts(await listProducts(db));
    setOrders(await listTodayOrders(db, isAdmin ? undefined : user.id));
  }
  useEffect(() => {
    reload().catch((e) => setError(errorText(e)));
    return onDataChanged(() => { reload().catch(() => {}); }); // refresh when a sync pulls new orders/stock
  }, []);

  const totals = useMemo(() => orderVatTotals(cart), [cart]);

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
    setProductId(p.id);
    setPrice(String(koboToNaira(p.sell_price_kobo)));
    setQuery(label(p));
    setOpen(false);
    qtyRef.current?.focus();
    qtyRef.current?.select();
  }

  function onQueryChange(v: string) {
    setQuery(v);
    setOpen(true);
    setHi(0);
    setProductId(""); // force a re-pick until a match is chosen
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

  function commitLine(line: CartLine) {
    setCart((c) => [...c, line]);
    setConfirmAdd(null);
    setProductId(""); setQuery(""); setQty("1"); setPrice(""); setOpen(false);
  }

  function addLine() {
    setError(null);
    const p = products.find((x) => x.id === productId);
    if (!p) { setError("Pick a product from the list."); searchRef.current?.focus(); return; }
    const q = Number(qty);
    if (!Number.isInteger(q) || q <= 0) { setError("Quantity must be a positive whole number."); return; }
    const unit = nairaToKobo(Number(price) || 0);
    if (unit <= 0) { setError("Enter a price."); return; }
    const line: CartLine = { product_id: p.id, name: p.name, qty: q, unit_price_kobo: unit, vat_rate_bps: p.vat_rate_bps };

    // Warn (don't block) on a modified price or selling beyond what's in stock.
    const warnings: string[] = [];
    if (unit !== p.sell_price_kobo) {
      warnings.push(`Price is ${formatNaira(unit)} ex-VAT, not the standard ${formatNaira(p.sell_price_kobo)}.`);
    }
    if (p.qty_on_hand <= 0) {
      warnings.push(`${p.name} is out of stock (0 in stock).`);
    } else if (p.qty_on_hand < q) {
      warnings.push(`Only ${p.qty_on_hand} of ${p.name} in stock, but selling ${q}.`);
    }
    if (warnings.length > 0) {
      setConfirmAdd({ line, warnings });
      return;
    }
    commitLine(line);
  }

  // Today's orders, excluding cancelled and anything the user has cleared:
  // pending ones are actionable; approved ones stay (with a badge) until removed.
  const todayOrders = orders.filter((o) => o.status !== "cancelled" && !dismissed.has(o.id));
  const selectedProduct = products.find((p) => p.id === productId);

  function hideOrder(id: string) {
    setDismissed((prev) => {
      const next = new Set(prev);
      next.add(id);
      saveDismissed(next);
      return next;
    });
  }
  const priceModified =
    !!selectedProduct && price.trim() !== "" &&
    nairaToKobo(Number(price) || 0) !== selectedProduct.sell_price_kobo;

  function removeLine(i: number) {
    setCart((c) => c.filter((_, idx) => idx !== i));
  }

  async function raise() {
    setError(null);
    if (!payment) {
      const m = "Select a payment type before raising the order.";
      setError(m); push("error", m);
      return;
    }
    const ce = creditError();
    if (ce) { setError(ce); push("error", ce); return; }
    try {
      const { order, items } = await raiseOrder(db, user, {
        customer_name: customer,
        customer_phone: isCredit ? phone : null,
        is_credit: isCredit,
        payment_method: paymentMethod,
        note,
        lines: cart,
      });
      setReceiptHtml(buildReceiptHtml(order, items, user.full_name));
      resetSaleForm();
      push("success", `Order ${order.order_no} raised for approval.`);
      await reload();
      requestSync();
    } catch (err) {
      setError(errorText(err));
      push("error", errorText(err));
    }
  }

  async function release(orderId: string) {
    setError(null);
    try {
      const shortfalls = await orderShortfalls(db, orderId);
      if (shortfalls.length > 0) {
        setReleaseWarn({ orderId, shortfalls });
        return;
      }
      await doRelease(orderId, false);
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function doRelease(orderId: string, allowShortfall: boolean) {
    setError(null);
    try {
      const released = await releaseOrder(db, user, orderId, allowShortfall);
      setReleaseWarn(null);
      // Record the deposit taken at a credit sale as its first payment.
      if (pendingDeposit && pendingDeposit.orderId === orderId) {
        try {
          await recordPayment(db, user, { order_id: orderId, amount_kobo: pendingDeposit.amount_kobo, method: pendingDeposit.method });
        } catch (e) { push("error", `Sale released, but recording the deposit failed: ${errorText(e)}`); }
        setPendingDeposit(null);
      }
      const full = await getOrderWithItems(db, orderId);
      if (full) setReceiptHtml(buildReceiptHtml(full.order, full.items, full.raisedByName ?? user.full_name, full.releasedByName ?? user.full_name));
      push("success", `Order ${released.order_no} released — stock updated.`);
      await reload();
      requestSync();
    } catch (err) {
      setReleaseWarn(null);
      setError(errorText(err));
      push("error", errorText(err));
    }
  }

  async function reprint(orderId: string) {
    const full = await getOrderWithItems(db, orderId);
    if (full) setReceiptHtml(buildReceiptHtml(full.order, full.items, full.raisedByName ?? user.full_name, full.releasedByName));
  }

  async function cancel(orderId: string) {
    setError(null);
    try {
      await cancelOrder(db, user, orderId);
      push("success", "Order cancelled.");
      await reload();
      requestSync();
    } catch (err) {
      setError(errorText(err));
      push("error", errorText(err));
    }
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-2">
      {/* New order builder */}
      <div className="rounded-xl bg-white p-5 shadow">
        <h2 className="mb-4 text-xl font-bold text-brand">New order</h2>

        <div className="relative">
          <input
            ref={searchRef}
            className="w-full rounded border px-2 py-2"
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
                      <span className="truncate">{label(p)}</span>
                      <span className={"shrink-0 text-xs " + (p.qty_on_hand > 0 ? "text-gray-400" : "text-red-500")}>
                        {p.qty_on_hand} in stock
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
          )}
        </div>
        <div className="mt-2 grid grid-cols-6 gap-2">
          <input ref={priceRef} className="col-span-3 rounded border px-2 py-2" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); qtyRef.current?.focus(); qtyRef.current?.select(); } }} placeholder="₦ ex-VAT" />
          <input ref={qtyRef} className="col-span-2 rounded border px-2 py-2" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addLine(); } }} placeholder="Bundles" />
          <button onClick={addLine} className="col-span-1 rounded bg-brand text-white hover:bg-brand-light">Add</button>
        </div>
        {priceModified && selectedProduct && (
          <p className="mt-1 text-xs text-amber-600">
            ⚠ Modified price — standard is {formatNaira(selectedProduct.sell_price_kobo)} ex-VAT.
          </p>
        )}

        <table className="mt-4 w-full text-sm">
          <tbody>
            {cart.map((l, i) => (
              <tr key={i} className="border-t">
                <td className="py-2">{l.name}</td>
                <td className="py-2 text-right text-gray-500">{l.qty} × {formatNaira(l.unit_price_kobo)}</td>
                <td className="py-2 text-right font-medium">{formatNaira(l.qty * l.unit_price_kobo)}</td>
                <td className="py-2 text-right"><button onClick={() => removeLine(i)} className="text-red-500">✕</button></td>
              </tr>
            ))}
            {cart.length === 0 && <tr><td className="py-6 text-center text-gray-400" colSpan={4}>No items added.</td></tr>}
          </tbody>
        </table>

        <div className="mt-2 border-t pt-2 text-sm">
          <div className="flex justify-between"><span>Subtotal (ex-VAT)</span><span>{formatNaira(totals.subtotalExKobo)}</span></div>
          <div className="flex justify-between text-gray-500"><span>VAT (7.5%)</span><span>{formatNaira(totals.vatKobo)}</span></div>
          <div className="mt-1 flex justify-between text-lg font-bold"><span>Total</span><span>{formatNaira(totals.totalKobo)}</span></div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <input className="rounded border px-3 py-2" placeholder={isCredit ? "Customer name (required)" : "Customer (optional)"} value={customer} onChange={(e) => setCustomer(e.target.value)} />
          <select className="rounded border px-3 py-2" value={payment} onChange={(e) => setPayment(e.target.value as PaymentMethod | "credit" | "")}>
            <option value="">Payment…</option>
            <option value="cash">Cash</option>
            <option value="transfer">Transfer</option>
            <option value="pos">POS</option>
            <option value="credit">Credit (pay later)</option>
          </select>
          {isCredit && (
            <input className="col-span-2 rounded border px-3 py-2" placeholder="Customer phone (required)" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          )}
          {isCredit && canApprove && (
            <>
              <input className="rounded border px-3 py-2" placeholder="Deposit now ₦ (optional)" inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} />
              <select className="rounded border px-3 py-2" value={depositMethod} onChange={(e) => setDepositMethod(e.target.value as PaymentMethod)}>
                <option value="cash">Deposit: Cash</option>
                <option value="transfer">Deposit: Transfer</option>
                <option value="pos">Deposit: POS</option>
              </select>
            </>
          )}
          <input className="col-span-2 rounded border px-3 py-2" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

        <button
          onClick={canApprove ? raiseAndApprove : raise}
          disabled={cart.length === 0 || !payment}
          className="mt-4 w-full rounded bg-brand py-3 font-semibold text-white hover:bg-brand-light disabled:opacity-50"
        >
          {canApprove ? "Raise & approve (sell now)" : "Raise order & print for approval"}
        </button>
        {cart.length > 0 && !payment && (
          <p className="mt-2 text-center text-xs text-amber-600">Select a payment type to continue.</p>
        )}
      </div>

      {/* Today's orders — pending ones are actionable, approved ones stay badged */}
      <div className="rounded-xl bg-white p-5 shadow">
        <h2 className="mb-1 text-xl font-bold text-brand">{isAdmin ? "Today's orders" : "My orders today"}</h2>
        <p className="mb-4 text-xs text-gray-400">Older receipts are in the Receipts tab.</p>
        <div className="max-h-[32rem] space-y-2 overflow-auto">
          {todayOrders.map((o) => (
            <div key={o.id} className="flex items-center justify-between rounded border px-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{o.order_no}</span>
                  <OrderStatusBadge status={o.status} />
                </div>
                <div className="truncate text-xs text-gray-500">
                  {o.customer_name ?? "—"} · {formatNaira(o.total_kobo)}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {o.status === "pending" && canApprove && (
                  <button onClick={() => release(o.id)} className="rounded bg-green-600 px-2 py-1 text-xs text-white hover:bg-green-700">Release</button>
                )}
                {o.status === "pending" && (
                  <button onClick={() => cancel(o.id)} className="rounded border px-2 py-1 text-xs">Cancel</button>
                )}
                <button onClick={() => reprint(o.id)} className="rounded border px-2 py-1 text-xs">Print</button>
                {o.status === "released" && (
                  <button
                    onClick={() => hideOrder(o.id)}
                    title="Clear from this list (kept in Receipts)"
                    className="rounded border px-2 py-1 text-xs text-gray-500 hover:bg-gray-100"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
          {todayOrders.length === 0 && <p className="py-6 text-center text-gray-400">No orders yet today.</p>}
        </div>
      </div>

      {confirmAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
            <p className="mb-2 text-center font-semibold text-amber-700">Please confirm</p>
            <ul className="mb-5 list-disc space-y-1 pl-5 text-sm text-gray-600">
              {confirmAdd.warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
            <div className="flex justify-center gap-2">
              <button onClick={() => setConfirmAdd(null)} className="rounded border px-4 py-2 text-sm">Cancel</button>
              <button onClick={() => commitLine(confirmAdd.line)} className="rounded bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700">Add anyway</button>
            </div>
          </div>
        </div>
      )}

      {releaseWarn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
            <p className="mb-1 text-center font-semibold text-amber-700">Not enough stock</p>
            <p className="mb-2 text-center text-sm text-gray-600">Releasing will take these below zero:</p>
            <ul className="mb-5 list-disc space-y-1 pl-5 text-sm text-gray-600">
              {releaseWarn.shortfalls.map((s, i) => <li key={i}>{s}</li>)}
            </ul>
            <div className="flex justify-center gap-2">
              <button onClick={() => setReleaseWarn(null)} className="rounded border px-4 py-2 text-sm">Cancel</button>
              <button onClick={() => doRelease(releaseWarn.orderId, true)} className="rounded bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700">Release anyway</button>
            </div>
          </div>
        </div>
      )}

      {receiptHtml && <ReceiptModal html={receiptHtml} onClose={() => setReceiptHtml(null)} />}

      <ToastHost toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
