import { useEffect, useState, type FormEvent, type ChangeEvent } from "react";
import type { Database } from "../data/db.js";
import { listProducts, createProduct, updateProduct } from "../data/products.js";
import { formatNaira, koboToNaira, nairaToKobo, inclusiveKobo, type Product } from "@tissue/shared";

interface FormState {
  id: string | null;
  name: string;
  brand: string;
  category: string;
  unit: string; // units per bundle
  sell: string; // bundle price EX-VAT (naira)
  rsp: string;  // retail price per unit (naira)
  cost: string; // naira
  low: string;
}

const EMPTY: FormState = { id: null, name: "", brand: "", category: "", unit: "", sell: "", rsp: "", cost: "", low: "5" };

export function Products({ db }: { db: Database }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  async function reload() { setProducts(await listProducts(db, true)); }
  useEffect(() => { reload().catch((e) => setError((e as Error).message)); }, []);

  function edit(p: Product) {
    setForm({
      id: p.id,
      name: p.name,
      brand: p.brand ?? "",
      category: p.category ?? "",
      unit: p.unit_in_bundle != null ? String(p.unit_in_bundle) : "",
      sell: String(koboToNaira(p.sell_price_kobo)),
      rsp: p.rsp_kobo != null ? String(koboToNaira(p.rsp_kobo)) : "",
      cost: String(koboToNaira(p.cost_price_kobo)),
      low: String(p.low_stock_level),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      if (!form.name.trim()) throw new Error("Name is required.");
      const payload = {
        name: form.name,
        brand: form.brand || null,
        category: form.category || null,
        unit_in_bundle: form.unit ? Number(form.unit) : null,
        sell_price_kobo: nairaToKobo(Number(form.sell) || 0),
        cost_price_kobo: nairaToKobo(Number(form.cost) || 0),
        rsp_kobo: form.rsp ? nairaToKobo(Number(form.rsp)) : null,
        low_stock_level: Number(form.low) || 0,
      };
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

  const shown = products.filter((p) => {
    if (!filter.trim()) return true;
    const q = filter.toLowerCase();
    return p.name.toLowerCase().includes(q) || (p.brand ?? "").toLowerCase().includes(q) || (p.category ?? "").toLowerCase().includes(q);
  });

  return (
    <div className="mx-auto max-w-5xl">
      <h2 className="mb-4 text-xl font-bold text-brand">Products & Prices</h2>

      <form onSubmit={save} className="mb-6 rounded-xl bg-white p-4 shadow">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-8">
          <input className="col-span-2 rounded border px-3 py-2 sm:col-span-2" placeholder="Product name" value={form.name} onChange={set("name")} />
          <input className="rounded border px-3 py-2" placeholder="Brand" value={form.brand} onChange={set("brand")} />
          <input className="rounded border px-3 py-2" placeholder="Category" value={form.category} onChange={set("category")} />
          <input className="rounded border px-3 py-2" placeholder="Bundle size" inputMode="numeric" value={form.unit} onChange={set("unit")} />
          <input className="rounded border px-3 py-2" placeholder="Sell ₦ ex-VAT" inputMode="decimal" value={form.sell} onChange={set("sell")} />
          <input className="rounded border px-3 py-2" placeholder="RSP ₦/unit" inputMode="decimal" value={form.rsp} onChange={set("rsp")} />
          <input className="rounded border px-3 py-2" placeholder="Low-stock" inputMode="numeric" value={form.low} onChange={set("low")} />
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button type="submit" className="rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light">
            {form.id ? "Save changes" : "Add product"}
          </button>
          {form.id && <button type="button" onClick={() => setForm(EMPTY)} className="rounded border px-4 py-2 text-sm">Cancel</button>}
          {error && <span className="text-sm text-red-600">{error}</span>}
        </div>
      </form>

      <input
        className="mb-3 w-full rounded border px-3 py-2 text-sm"
        placeholder="Search by name, brand or category…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />

      <div className="overflow-hidden rounded-xl bg-white shadow">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500">
            <tr>
              <th className="px-3 py-2">Product</th>
              <th className="px-3 py-2">Brand</th>
              <th className="px-3 py-2 text-right">Bundle ex-VAT</th>
              <th className="px-3 py-2 text-right">Incl. VAT</th>
              <th className="px-3 py-2 text-right">RSP</th>
              <th className="px-3 py-2 text-right">On hand</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id} className="border-t">
                <td className="px-3 py-2">
                  <div className="font-medium">{p.name}</div>
                  <div className="text-xs text-gray-400">{p.category ?? "—"}{p.unit_in_bundle ? ` · ${p.unit_in_bundle}/bundle` : ""}</div>
                </td>
                <td className="px-3 py-2 text-gray-500">{p.brand ?? "—"}</td>
                <td className="px-3 py-2 text-right">{formatNaira(p.sell_price_kobo)}</td>
                <td className="px-3 py-2 text-right text-gray-500">{formatNaira(inclusiveKobo(p.sell_price_kobo, p.vat_rate_bps))}</td>
                <td className="px-3 py-2 text-right text-gray-500">{p.rsp_kobo != null ? formatNaira(p.rsp_kobo) : "—"}</td>
                <td className={"px-3 py-2 text-right " + (p.qty_on_hand <= p.low_stock_level ? "font-semibold text-red-600" : "")}>{p.qty_on_hand}</td>
                <td className="px-3 py-2 text-right"><button onClick={() => edit(p)} className="text-brand underline">Edit</button></td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-gray-400">No products.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-gray-400">{shown.length} of {products.length} products</p>
    </div>
  );
}
