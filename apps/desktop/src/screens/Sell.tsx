import { useEffect, useMemo, useState } from "react";
import type { Database } from "../data/db.js";
import type { SessionUser } from "../data/auth.js";
import { listProducts } from "../data/products.js";
import {
  raiseOrder, releaseOrder, cancelOrder, listTodayOrders, getOrderWithItems,
  type CartLine,
} from "../data/orders.js";
import { buildReceiptHtml } from "../lib/receipt.js";
import { ReceiptModal } from "../components/ReceiptModal.js";
import {
  formatNaira, koboToNaira, nairaToKobo, orderVatTotals,
  type Product, type Order, type PaymentMethod,
} from "@tissue/shared";

export function Sell({ db, user }: { db: Database; user: SessionUser }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("1");
  const [price, setPrice] = useState("");
  const [customer, setCustomer] = useState("");
  const [payment, setPayment] = useState<PaymentMethod | "">("");
  const [note, setNote] = useState("");
  const [receiptHtml, setReceiptHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = user.role === "admin";

  async function reload() {
    setProducts(await listProducts(db));
    setOrders(await listTodayOrders(db, isAdmin ? undefined : user.id));
  }
  useEffect(() => { reload().catch((e) => setError((e as Error).message)); }, []);

  const totals = useMemo(() => orderVatTotals(cart), [cart]);

  function onPickProduct(id: string) {
    setProductId(id);
    const p = products.find((x) => x.id === id);
    if (p) setPrice(String(koboToNaira(p.sell_price_kobo)));
  }

  function addLine() {
    setError(null);
    const p = products.find((x) => x.id === productId);
    if (!p) { setError("Pick a product."); return; }
    const q = Number(qty);
    if (!Number.isInteger(q) || q <= 0) { setError("Quantity must be a positive whole number."); return; }
    const unit = nairaToKobo(Number(price) || 0);
    if (unit <= 0) { setError("Enter a price."); return; }
    setCart((c) => [...c, { product_id: p.id, name: p.name, qty: q, unit_price_kobo: unit, vat_rate_bps: p.vat_rate_bps }]);
    setProductId(""); setQty("1"); setPrice("");
  }

  function removeLine(i: number) {
    setCart((c) => c.filter((_, idx) => idx !== i));
  }

  async function raise() {
    setError(null);
    try {
      const { order, items } = await raiseOrder(db, user, {
        customer_name: customer,
        payment_method: payment || null,
        note,
        lines: cart,
      });
      setReceiptHtml(buildReceiptHtml(order, items, user.full_name));
      setCart([]); setCustomer(""); setPayment(""); setNote("");
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function release(orderId: string) {
    setError(null);
    try {
      await releaseOrder(db, user, orderId);
      const full = await getOrderWithItems(db, orderId);
      if (full) setReceiptHtml(buildReceiptHtml(full.order, full.items, user.full_name));
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function reprint(orderId: string) {
    const full = await getOrderWithItems(db, orderId);
    if (full) setReceiptHtml(buildReceiptHtml(full.order, full.items, user.full_name));
  }

  async function cancel(orderId: string) {
    setError(null);
    try {
      await cancelOrder(db, user, orderId);
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-2">
      {/* New order builder */}
      <div className="rounded-xl bg-white p-5 shadow">
        <h2 className="mb-4 text-xl font-bold text-brand">New order</h2>

        <div className="grid grid-cols-6 gap-2">
          <select className="col-span-3 rounded border px-2 py-2" value={productId} onChange={(e) => onPickProduct(e.target.value)}>
            <option value="">Select product…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.brand ? `[${p.brand}] ` : ""}{p.name} ({p.qty_on_hand} in stock)</option>
            ))}
          </select>
          <input className="col-span-1 rounded border px-2 py-2" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="Bundles" />
          <input className="col-span-1 rounded border px-2 py-2" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="₦ ex-VAT" />
          <button onClick={addLine} className="col-span-1 rounded bg-brand text-white hover:bg-brand-light">Add</button>
        </div>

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
          <input className="rounded border px-3 py-2" placeholder="Customer (optional)" value={customer} onChange={(e) => setCustomer(e.target.value)} />
          <select className="rounded border px-3 py-2" value={payment} onChange={(e) => setPayment(e.target.value as PaymentMethod | "")}>
            <option value="">Payment…</option>
            <option value="cash">Cash</option>
            <option value="transfer">Transfer</option>
          </select>
          <input className="col-span-2 rounded border px-3 py-2" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

        <button
          onClick={raise}
          disabled={cart.length === 0}
          className="mt-4 w-full rounded bg-brand py-3 font-semibold text-white hover:bg-brand-light disabled:opacity-50"
        >
          Raise order & print for approval
        </button>
      </div>

      {/* Today's orders */}
      <div className="rounded-xl bg-white p-5 shadow">
        <h2 className="mb-4 text-xl font-bold text-brand">{isAdmin ? "Orders — approve & release" : "My orders today"}</h2>
        <div className="space-y-2">
          {orders.map((o) => (
            <div key={o.id} className="flex items-center justify-between rounded border px-3 py-2">
              <div>
                <div className="font-medium">{o.order_no}</div>
                <div className="text-xs text-gray-500">
                  {o.customer_name ?? "—"} · {formatNaira(o.total_kobo)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={o.status} />
                {o.status === "pending" && (
                  <>
                    {isAdmin && (
                      <button onClick={() => release(o.id)} className="rounded bg-green-600 px-2 py-1 text-xs text-white hover:bg-green-700">Release</button>
                    )}
                    <button onClick={() => cancel(o.id)} className="rounded border px-2 py-1 text-xs">Cancel</button>
                  </>
                )}
                <button onClick={() => reprint(o.id)} className="rounded border px-2 py-1 text-xs">Print</button>
              </div>
            </div>
          ))}
          {orders.length === 0 && <p className="py-6 text-center text-gray-400">No orders today.</p>}
        </div>
      </div>

      {receiptHtml && <ReceiptModal html={receiptHtml} onClose={() => setReceiptHtml(null)} />}
    </div>
  );
}

function StatusBadge({ status }: { status: Order["status"] }) {
  const map: Record<Order["status"], string> = {
    pending: "bg-amber-100 text-amber-700",
    released: "bg-green-100 text-green-700",
    cancelled: "bg-gray-100 text-gray-500",
  };
  return <span className={"rounded px-2 py-0.5 text-xs font-medium " + map[status]}>{status}</span>;
}
