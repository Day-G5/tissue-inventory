import { errorText } from "../lib/err.js";
import { useEffect, useMemo, useState } from "react";
import type { Database } from "../data/db.js";
import { listProducts } from "../data/products.js";
import { formatNaira, inclusiveKobo, type Product } from "@tissue/shared";

export function Lookup({ db }: { db: Database }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listProducts(db).then(setProducts).catch((e) => setError(errorText(e)));
  }, []);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(t) ||
        (p.brand ?? "").toLowerCase().includes(t) ||
        (p.category ?? "").toLowerCase().includes(t) ||
        (p.item_code ?? "").toLowerCase().includes(t) ||
        (p.barcode ?? "").includes(t),
    );
  }, [products, q]);

  return (
    <div className="mx-auto max-w-4xl">
      <h2 className="mb-4 text-xl font-bold text-brand">Price &amp; stock lookup</h2>
      <input
        className="mb-3 w-full rounded border px-3 py-2"
        placeholder="Search by name, brand, category or code…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        autoFocus
      />
      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

      <div className="overflow-hidden rounded-xl bg-white shadow">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500">
            <tr>
              <th className="px-3 py-2">Product</th>
              <th className="px-3 py-2">Brand</th>
              <th className="px-3 py-2 text-right">Bundle (incl. VAT)</th>
              <th className="px-3 py-2 text-right">RSP</th>
              <th className="px-3 py-2 text-right">In stock</th>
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
                <td className="px-3 py-2 text-right">
                  {formatNaira(inclusiveKobo(p.sell_price_kobo, p.vat_rate_bps))}
                  <div className="text-xs text-gray-400">{formatNaira(p.sell_price_kobo)} ex-VAT</div>
                </td>
                <td className="px-3 py-2 text-right text-gray-500">{p.rsp_kobo != null ? formatNaira(p.rsp_kobo) : "—"}</td>
                <td className={"px-3 py-2 text-right " + (p.qty_on_hand <= p.low_stock_level ? "font-semibold text-red-600" : "")}>{p.qty_on_hand}</td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-gray-400">No matches.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
