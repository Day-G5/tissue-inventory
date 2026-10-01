import { useEffect, useState, type ReactNode } from "react";
import type { Database } from "./data/db.js";
import { isTauri, openDb } from "./data/db.js";
import { seedIfEmpty } from "./data/seed.js";
import type { SessionUser } from "./data/auth.js";
import { Login } from "./screens/Login.js";
import { Sell } from "./screens/Sell.js";
import { StockIn } from "./screens/StockIn.js";
import { Products } from "./screens/Products.js";
import { Reports } from "./screens/Reports.js";
import { BUSINESS_NAME } from "./config.js";

type Tab = "sell" | "stock-in" | "products" | "reports";
const TABS: { id: Tab; label: string }[] = [
  { id: "sell", label: "Sell" },
  { id: "stock-in", label: "Stock In" },
  { id: "products", label: "Products" },
  { id: "reports", label: "Reports" },
];

export function App() {
  const [db, setDb] = useState<Database | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [tab, setTab] = useState<Tab>("sell");

  useEffect(() => {
    if (!isTauri()) {
      setBootError("browser-preview");
      return;
    }
    (async () => {
      try {
        const database = await openDb();
        await seedIfEmpty(database);
        setDb(database);
      } catch (err) {
        setBootError((err as Error).message);
      }
    })();
  }, []);

  if (bootError === "browser-preview") return <BrowserNotice />;
  if (bootError) return <Centered><p className="text-red-600">Startup error: {bootError}</p></Centered>;
  if (!db) return <Centered><p className="text-gray-500">Starting…</p></Centered>;
  if (!user) return <Login db={db} onLogin={setUser} />;

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between bg-brand px-5 py-3 text-white">
        <h1 className="text-lg font-semibold">{BUSINESS_NAME} — Shop</h1>
        <div className="flex items-center gap-3 text-sm">
          <span className="opacity-90">{user.full_name} · {user.role}</span>
          <button onClick={() => setUser(null)} className="rounded bg-white/15 px-2 py-1 hover:bg-white/25">Sign out</button>
        </div>
      </header>

      <nav className="flex gap-1 border-b bg-white px-3">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={"px-4 py-3 text-sm font-medium " + (tab === t.id ? "border-b-2 border-brand text-brand" : "text-gray-500 hover:text-brand")}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="flex-1 overflow-auto p-6">
        {tab === "sell" && <Sell db={db} user={user} />}
        {tab === "stock-in" && <StockIn db={db} user={user} />}
        {tab === "products" && <Products db={db} />}
        {tab === "reports" && <Reports db={db} />}
      </main>
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex h-full items-center justify-center p-6">{children}</div>;
}

function BrowserNotice() {
  return (
    <Centered>
      <div className="max-w-md rounded-xl bg-white p-8 text-center shadow">
        <h1 className="mb-2 text-xl font-bold text-brand">{BUSINESS_NAME} — Shop</h1>
        <p className="text-sm text-gray-500">
          This is the desktop app UI running in a browser preview, so the local
          database is not available. Run it as the native app
          (<code className="rounded bg-gray-100 px-1">pnpm --filter @tissue/desktop tauri dev</code>)
          to sell, receive stock, and print receipts.
        </p>
      </div>
    </Centered>
  );
}
