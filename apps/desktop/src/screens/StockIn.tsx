import { useEffect, useState, type FormEvent } from "react";
import type { Database } from "../data/db.js";
import type { SessionUser } from "../data/auth.js";
import { listProducts } from "../data/products.js";
import { receiveStock } from "../data/stock.js";
import { formatNaira, koboToNaira, nairaToKobo, type Product } from "@tissue/shared";

export function StockIn({ db, user }: { db: Database; user: SessionUser }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reload() { setProducts(await listProducts(db)); }
  useEffect(() => { reload().catch((e) => setError((e as Error).message)); }, []);

  function onPick(id: string) {
    setProductId(id);
    const p = products.find((x) => x.id === id);
    if (p) setCost(String(koboToNaira(p.cost_price_kobo)));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null); setMsg(null);
    try {
      const p = products.find((x) => x.id === productId);
      if (!p) throw new Error("Pick a product.");
      const q = Number(qty);
      if (!Number.isInteger(q) || q <= 0) throw new Error("Quantity must be a positive whole number.");
      await receiveStock(db, user, {
        product_id: productId,
        qty: q,
        unit_cost_kobo: cost ? nairaToKobo(Number(cost)) : null,
      });
      setMsg(`Added ${q} to ${p.name}.`);
      setProductId(""); setQty(""); setCost("");
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <h2 className="mb-4 text-xl font-bold text-brand">Stock In (receive stock)</h2>

      <form onSubmit={submit} className="mb-6 grid grid-cols-6 gap-2 rounded-xl bg-white p-4 shadow">
        <select className="col-span-3 rounded border px-2 py-2" value={productId} onChange={(e) => onPick(e.target.value)}>
          <option value="">Select product…</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>{p.name} ({p.qty_on_hand} in stock)</option>
          ))}
        </select>
        <input className="col-span-1 rounded border px-2 py-2" inputMode="numeric" placeholder="Qty" value={qty} onChange={(e) => setQty(e.target.value)} />
        <input className="col-span-1 rounded border px-2 py-2" inputMode="decimal" placeholder="Cost ₦" value={cost} onChange={(e) => setCost(e.target.value)} />
        <button type="submit" className="col-span-1 rounded bg-brand text-white hover:bg-brand-light">Receive</button>
        {msg && <p className="col-span-6 text-sm text-green-700">{msg}</p>}
        {error && <p className="col-span-6 text-sm text-red-600">{error}</p>}
      </form>

      <div className="overflow-hidden rounded-xl bg-white shadow">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500">
            <tr>
              <th className="px-4 py-2">Product</th>
              <th className="px-4 py-2 text-right">Cost</th>
              <th className="px-4 py-2 text-right">On hand</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className="border-t">
                <td className="px-4 py-2 font-medium">{p.name}</td>
                <td className="px-4 py-2 text-right text-gray-500">{formatNaira(p.cost_price_kobo)}</td>
                <td className={"px-4 py-2 text-right " + (p.qty_on_hand <= p.low_stock_level ? "font-semibold text-red-600" : "")}>
                  {p.qty_on_hand}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
