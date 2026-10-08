import { useEffect, useState, type ReactNode } from "react";
import type { Database } from "./data/db.js";
import { isTauri, openDb } from "./data/db.js";
import { seedIfEmpty } from "./data/seed.js";
import { startSync, type SyncStatus } from "./data/sync.js";
import { startHubIfConfigured, hubRunning } from "./data/hub.js";
import type { SessionUser } from "./data/auth.js";
import { Login } from "./screens/Login.js";
import { Sell } from "./screens/Sell.js";
import { StockIn } from "./screens/StockIn.js";
import { Lookup } from "./screens/Lookup.js";
import { MyReport } from "./screens/MyReport.js";
import { Receipts } from "./screens/Receipts.js";
import { Credit } from "./screens/Credit.js";
import { Products } from "./screens/Products.js";
import { Reports } from "./screens/Reports.js";
import { Staff } from "./screens/Staff.js";
import { Settings } from "./screens/Settings.js";
import { ChangePasswordModal } from "./components/ChangePassword.js";
import { BUSINESS_NAME } from "./config.js";

type Tab = "sell" | "stock" | "receipts" | "credit" | "lookup" | "myreport" | "products" | "reports" | "staff" | "settings";
const ADMIN_TABS: { id: Tab; label: string }[] = [
  { id: "sell", label: "Sell" },
  { id: "stock", label: "Stock" },
  { id: "receipts", label: "Receipts" },
  { id: "credit", label: "Credit" },
  { id: "products", label: "Products" },
  { id: "reports", label: "Reports" },
  { id: "staff", label: "Staff" },
  { id: "settings", label: "Sync" },
];
const SALES_TABS: { id: Tab; label: string }[] = [
  { id: "sell", label: "Sell" },
  { id: "stock", label: "Stock" },
  { id: "receipts", label: "Receipts" },
  { id: "credit", label: "Credit" },
  { id: "lookup", label: "Lookup" },
  { id: "myreport", label: "My Report" },
];

export function App() {
  const [db, setDb] = useState<Database | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootStep, setBootStep] = useState("Starting…");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [tab, setTab] = useState<Tab>("sell");
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [sync, setSync] = useState<{ status: SyncStatus; pending: number; detail?: string }>({ status: "idle", pending: 0 });
  const [isHub, setIsHub] = useState(false);

  useEffect(() => {
    if (!isTauri()) {
      setBootError("browser-preview");
      return;
    }
    let lastStep = "Starting…";
    const step = (s: string) => { lastStep = s; setBootStep(s); };
    const watchdog = setTimeout(() => {
      setBootError(
        `Startup is taking too long (stuck at: ${lastStep}). ` +
          "Close the app completely and reopen it. If it keeps happening, delete the folder " +
          "%APPDATA%\\com.tissueinventory.shop and reopen.",
      );
    }, 45_000);
    (async () => {
      try {
        const database = await openDb(step);
        await seedIfEmpty(database, step);
        // If this device was the hub last run, resume hosting automatically.
        await startHubIfConfigured(database);
        clearTimeout(watchdog);
        setDb(database);
      } catch (err) {
        clearTimeout(watchdog);
        setBootError((err as Error).message);
      }
    })();
    return () => clearTimeout(watchdog);
  }, []);

  useEffect(() => {
    if (!db) return;
    return startSync(db, (status, pending, detail) => setSync({ status, pending, detail }));
  }, [db]);

  // Reflect whether this device is currently acting as the hub (incl. after an
  // auto-start on launch), so it's visible without opening the Sync tab.
  useEffect(() => {
    if (!db) return;
    hubRunning().then(setIsHub).catch(() => {});
  }, [db]);

  if (bootError === "browser-preview") return <BrowserNotice />;
  if (bootError) return <Centered><p className="max-w-md text-center text-red-600">{bootError}</p></Centered>;
  if (!db) return <Centered><div className="text-center text-gray-500"><div className="mb-2 text-brand font-semibold">{BUSINESS_NAME}</div>{bootStep}</div></Centered>;
  if (!user) return <Login db={db} onLogin={setUser} />;

  // Salespeople only see the Stock tab if the admin has enabled it for them.
  const tabs = user.role === "admin"
    ? ADMIN_TABS
    : SALES_TABS.filter((t) => t.id !== "stock" || user.can_stock === 1);
  const activeTab: Tab = tabs.some((t) => t.id === tab) ? tab : "sell";

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between bg-brand px-5 py-3 text-white">
        <h1 className="text-lg font-semibold">{BUSINESS_NAME} — Shop</h1>
        <div className="flex items-center gap-3 text-sm">
          {isHub && (
            <span className="flex items-center gap-1.5 rounded bg-white/15 px-2 py-1" title="This device is the sync hub">
              <span className="h-2 w-2 rounded-full bg-emerald-300" />
              Hub
            </span>
          )}
          <SyncBadge status={sync.status} pending={sync.pending} detail={sync.detail} />
          <span className="opacity-90">{user.full_name} · {user.role}</span>
          <button onClick={() => setShowPassword(true)} className="rounded bg-white/15 px-2 py-1 hover:bg-white/25">Password</button>
          <button onClick={() => setConfirmLogout(true)} className="rounded bg-white/15 px-2 py-1 hover:bg-white/25">Sign out</button>
        </div>
      </header>

      {showPassword && (
        <ChangePasswordModal db={db} userId={user.id} onClose={() => setShowPassword(false)} />
      )}

      {confirmLogout && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-xs rounded-xl bg-white p-6 text-center shadow-xl">
            <p className="mb-1 font-semibold text-gray-800">Sign out?</p>
            <p className="mb-5 text-sm text-gray-500">Any order you haven&apos;t raised yet will be cleared.</p>
            <div className="flex justify-center gap-2">
              <button onClick={() => setConfirmLogout(false)} className="rounded border px-4 py-2 text-sm">Cancel</button>
              <button onClick={() => { setConfirmLogout(false); setTab("sell"); setUser(null); }} className="rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light">Sign out</button>
            </div>
          </div>
        </div>
      )}

      <nav className="flex gap-1 border-b bg-white px-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={"px-4 py-3 text-sm font-medium " + (activeTab === t.id ? "border-b-2 border-brand text-brand" : "text-gray-500 hover:text-brand")}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="flex-1 overflow-auto p-6">
        {activeTab === "sell" && <Sell db={db} user={user} />}
        {activeTab === "stock" && <StockIn db={db} user={user} />}
        {activeTab === "receipts" && <Receipts db={db} user={user} />}
        {activeTab === "credit" && <Credit db={db} user={user} />}
        {activeTab === "lookup" && <Lookup db={db} />}
        {activeTab === "myreport" && <MyReport db={db} user={user} />}
        {activeTab === "products" && <Products db={db} user={user} />}
        {activeTab === "reports" && <Reports db={db} />}
        {activeTab === "staff" && <Staff db={db} user={user} />}
        {activeTab === "settings" && <Settings db={db} onHubChange={setIsHub} />}
      </main>
    </div>
  );
}

function SyncBadge({ status, pending, detail }: { status: SyncStatus; pending: number; detail?: string }) {
  const label: Record<SyncStatus, string> = {
    idle: "Starting…",
    syncing: "Syncing…",
    synced: pending > 0 ? `${pending} to sync` : "Synced",
    offline: "Offline",
    error: pending > 0 ? `${pending} queued` : "Sync error",
  };
  const dot: Record<SyncStatus, string> = {
    idle: "bg-white/50",
    syncing: "bg-yellow-300",
    synced: "bg-green-400",
    offline: "bg-gray-400",
    error: "bg-red-400",
  };
  return (
    <span className="flex items-center gap-1.5 rounded bg-white/10 px-2 py-1" title={detail ? `Sync: ${status} — ${detail}` : `Sync: ${status}`}>
      <span className={"h-2 w-2 rounded-full " + dot[status]} />
      {label[status]}
    </span>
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
