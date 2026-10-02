import { errorText } from "../lib/err.js";
import { useEffect, useState, type FormEvent, type ChangeEvent } from "react";
import type { Database } from "../data/db.js";
import { listProducts, createProduct, updateProduct } from "../data/products.js";
import { useToasts, ToastHost } from "../components/Toast.js";
import { formatNaira, koboToNaira, nairaToKobo, inclusiveKobo, type Product } from "@tissue/shared";

interface FormState {
  name: string;
  brand: string;
  category: string;
  unit: string; // units per bundle
  sell: string; // bundle price EX-VAT (naira)
  rsp: string;  // retail price per unit (naira)
  low: string;
}

const EMPTY: FormState = { name: "", brand: "", category: "", unit: "", sell: "", rsp: "", low: "5" };

function fromProduct(p: Product): FormState {
  return {
    name: p.name,
    brand: p.brand ?? "",
    category: p.category ?? "",
    unit: p.unit_in_bundle != null ? String(p.unit_in_bundle) : "",
    sell: String(koboToNaira(p.sell_price_kobo)),
    rsp: p.rsp_kobo != null ? String(koboToNaira(p.rsp_kobo)) : "",
    low: String(p.low_stock_level),
  };
}

export function Products({ db }: { db: Database }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  // null = closed; { product: null } = add; { product } = edit
  const [modal, setModal] = useState<{ product: Product | null } | null>(null);

  const { toasts, push, dismiss } = useToasts();

  async function reload() { setProducts(await listProducts(db, true)); }
  useEffect(() => { reload().catch((e) => setError(errorText(e))); }, []);

  function onSaved(message: string) {
    push("success", message);
    setModal(null);
    reload().catch((e) => setError(errorText(e)));
  }

  const shown = products.filter((p) => {
    if (!filter.trim()) return true;
    const q = filter.toLowerCase();
    return p.name.toLowerCase().includes(q) || (p.brand ?? "").toLowerCase().includes(q) || (p.category ?? "").toLowerCase().includes(q);
  });

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-bold text-brand">Products &amp; Prices</h2>
        <button onClick={() => setModal({ product: null })} className="rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light">
          + Add product
        </button>
      </div>

      <input
        className="mb-3 w-full rounded border px-3 py-2 text-sm"
        placeholder="Search by name, brand or category…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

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
                <td className="px-3 py-2 text-right"><button onClick={() => setModal({ product: p })} className="text-brand underline">Edit</button></td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-gray-400">No products.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-gray-400">{shown.length} of {products.length} products</p>

      {modal && (
        <ProductModal
          db={db}
          product={modal.product}
          onClose={() => setModal(null)}
          onSaved={onSaved}
          onError={(m) => push("error", m)}
        />
      )}

      <ToastHost toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

function ProductModal({
  db, product, onClose, onSaved, onError,
}: {
  db: Database;
  product: Product | null; // null = add a new product
  onClose: () => void;
  onSaved: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const isEdit = product != null;
  const [form, setForm] = useState<FormState>(product ? fromProduct(product) : EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (k: keyof FormState) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.name.trim()) { const m = "Name is required."; setError(m); onError(m); return; }
    setBusy(true);
    try {
      const payload = {
        name: form.name,
        brand: form.brand || null,
        category: form.category || null,
        unit_in_bundle: form.unit ? Number(form.unit) : null,
        sell_price_kobo: nairaToKobo(Number(form.sell) || 0),
        rsp_kobo: form.rsp ? nairaToKobo(Number(form.rsp)) : null,
        low_stock_level: Number(form.low) || 0,
      };
      if (isEdit) {
        await updateProduct(db, product.id, { ...payload, cost_price_kobo: product.cost_price_kobo });
        onSaved(`Saved changes to ${form.name.trim()}.`);
      } else {
        await createProduct(db, { ...payload, cost_price_kobo: 0 });
        onSaved(`Added ${form.name.trim()}.`);
      }
    } catch (err) {
      const m = errorText(err);
      setError(m); onError(m);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form onSubmit={save} className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
        <h3 className="mb-1 text-lg font-bold text-brand">{isEdit ? "Edit product" : "Add product"}</h3>
        <p className="mb-4 text-sm text-gray-500">
          {isEdit ? "Update the catalogue details and price." : "Cost is captured later when you receive stock."}
        </p>

        <label className="mb-1 block text-sm font-medium">Product name</label>
        <input className="mb-3 w-full rounded border px-3 py-2" value={form.name} onChange={set("name")} autoFocus placeholder="e.g. Toilet Roll 10-pack" />

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-sm font-medium">Brand</label>
            <input className="mb-3 w-full rounded border px-3 py-2" value={form.brand} onChange={set("brand")} placeholder="Boulos / Belimpex" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Category</label>
            <input className="mb-3 w-full rounded border px-3 py-2" value={form.category} onChange={set("category")} placeholder="Toilet Rolls" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Bundle size <span className="font-normal text-gray-400">(units)</span></label>
            <input className="mb-3 w-full rounded border px-3 py-2" inputMode="numeric" value={form.unit} onChange={set("unit")} placeholder="e.g. 10" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Low-stock level</label>
            <input className="mb-3 w-full rounded border px-3 py-2" inputMode="numeric" value={form.low} onChange={set("low")} placeholder="5" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Sell ₦ <span className="font-normal text-gray-400">(ex-VAT/bundle)</span></label>
            <input className="mb-3 w-full rounded border px-3 py-2" inputMode="decimal" value={form.sell} onChange={set("sell")} placeholder="Bundle price" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">RSP ₦ <span className="font-normal text-gray-400">(per unit)</span></label>
            <input className="mb-3 w-full rounded border px-3 py-2" inputMode="decimal" value={form.rsp} onChange={set("rsp")} placeholder="Retail price" />
          </div>
        </div>

        {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border px-4 py-2 text-sm">Cancel</button>
          <button type="submit" disabled={busy} className="rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light disabled:opacity-60">
            {busy ? "Saving…" : isEdit ? "Save changes" : "Add product"}
          </button>
        </div>
      </form>
    </div>
  );
}
