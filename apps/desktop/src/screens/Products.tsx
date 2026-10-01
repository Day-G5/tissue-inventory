import { useEffect, useState, type FormEvent, type ChangeEvent } from "react";
import type { Database } from "../data/db.js";
import { listProducts, createProduct, updateProduct } from "../data/products.js";
import { formatNaira, koboToNaira, nairaToKobo, type Product } from "@tissue/shared";

interface FormState {
  id: string | null;
  name: string;
  category: string;
  sell: string; // naira
  cost: string; // naira
  low: string;
}

const EMPTY: FormState = { id: null, name: "", category: "", sell: "", cost: "", low: "0" };

export function Products({ db }: { db: Database }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    setProducts(await listProducts(db, true));
  }
  useEffect(() => { reload().catch((e) => setError((e as Error).message)); }, []);

  function edit(p: Product) {
    setForm({
      id: p.id,
      name: p.name,
      category: p.category ?? "",
      sell: String(koboToNaira(p.sell_price_kobo)),
      cost: String(koboToNaira(p.cost_price_kobo)),
      low: String(p.low_stock_level),
    });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const payload = {
        name: form.name,
        category: form.category || null,
        sell_price_kobo: nairaToKobo(Number(form.sell) || 0),
        cost_price_kobo: nairaToKobo(Number(form.cost) || 0),
        low_stock_level: Number(form.low) || 0,
      };
      if (!payload.name.trim()) throw new Error("Name is required.");
      if (form.id) await updateProduct(db, form.id, payload);
      else await createProduct(db, payload);
      setForm(EMPTY);
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const set = (k: keyof FormState) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="mx-auto max-w-4xl">
      <h2 className="mb-4 text-xl font-bold text-brand">Products & Prices</h2>

      <form onSubmit={save} className="mb-6 grid grid-cols-2 gap-3 rounded-xl bg-white p-4 shadow sm:grid-cols-6">
        <input className="col-span-2 rounded border px-3 py-2 sm:col-span-2" placeholder="Product name" value={form.name} onChange={set("name")} />
        <input className="rounded border px-3 py-2 sm:col-span-1" placeholder="Category" value={form.category} onChange={set("category")} />
        <input className="rounded border px-3 py-2" placeholder="Sell ₦" inputMode="decimal" value={form.sell} onChange={set("sell")} />
        <input className="rounded border px-3 py-2" placeholder="Cost ₦" inputMode="decimal" value={form.cost} onChange={set("cost")} />
        <input className="rounded border px-3 py-2" placeholder="Low-stock" inputMode="numeric" value={form.low} onChange={set("low")} />
        <div className="col-span-2 flex gap-2 sm:col-span-6">
          <button type="submit" className="rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light">
            {form.id ? "Save changes" : "Add product"}
          </button>
          {form.id && (
            <button type="button" onClick={() => setForm(EMPTY)} className="rounded border px-4 py-2 text-sm">Cancel</button>
          )}
          {error && <span className="self-center text-sm text-red-600">{error}</span>}
        </div>
      </form>

      <div className="overflow-hidden rounded-xl bg-white shadow">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500">
            <tr>
              <th className="px-4 py-2">Product</th>
              <th className="px-4 py-2">Category</th>
              <th className="px-4 py-2 text-right">Sell price</th>
              <th className="px-4 py-2 text-right">On hand</th>
              <th className="px-4 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className="border-t">
                <td className="px-4 py-2 font-medium">{p.name}</td>
                <td className="px-4 py-2 text-gray-500">{p.category ?? "—"}</td>
                <td className="px-4 py-2 text-right">{formatNaira(p.sell_price_kobo)}</td>
                <td className={"px-4 py-2 text-right " + (p.qty_on_hand <= p.low_stock_level ? "text-red-600 font-semibold" : "")}>
                  {p.qty_on_hand}
                </td>
                <td className="px-4 py-2 text-right">
                  <button onClick={() => edit(p)} className="text-brand underline">Edit</button>
                </td>
              </tr>
            ))}
            {products.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-gray-400">No products yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
