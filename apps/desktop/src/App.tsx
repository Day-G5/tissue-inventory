import { useEffect, useState } from "react";
import { isTauri, openDb } from "./db.js";

type Tab = "sell" | "stock-in" | "lookup";

const TABS: { id: Tab; label: string }[] = [
  { id: "sell", label: "Sell" },
  { id: "stock-in", label: "Stock In" },
  { id: "lookup", label: "Lookup" },
];

export function App() {
  const [tab, setTab] = useState<Tab>("sell");
  const [dbStatus, setDbStatus] = useState<string>("checking…");

  useEffect(() => {
    if (!isTauri()) {
      setDbStatus("browser preview (no local DB)");
      return;
    }
    openDb()
      .then(() => setDbStatus("local database ready"))
      .catch((err) => setDbStatus(`DB error: ${(err as Error).message}`));
  }, []);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between bg-brand px-5 py-3 text-white">
        <h1 className="text-lg font-semibold">Tissue Inventory — Shop</h1>
        <span className="text-xs opacity-80">{dbStatus}</span>
      </header>

      <nav className="flex gap-1 border-b bg-white px-3">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={
              "px-4 py-3 text-sm font-medium " +
              (tab === t.id
                ? "border-b-2 border-brand text-brand"
                : "text-gray-500 hover:text-brand")
            }
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="flex-1 overflow-auto p-6">
        {tab === "sell" && <Placeholder title="Sell" note="Cart, totals, payment, and printable receipt land in milestone M2." />}
        {tab === "stock-in" && <Placeholder title="Stock In (Data entry)" note="Receive stock: product, quantity, cost price. Writes an append-only 'in' movement." />}
        {tab === "lookup" && <Placeholder title="Lookup" note="Quick stock & price check with low-stock highlights." />}
      </main>
    </div>
  );
}

function Placeholder({ title, note }: { title: string; note: string }) {
  return (
    <div className="mx-auto max-w-xl rounded-xl bg-white p-8 text-center shadow">
      <h2 className="mb-2 text-xl font-bold text-brand">{title}</h2>
      <p className="text-sm text-gray-500">{note}</p>
    </div>
  );
}
