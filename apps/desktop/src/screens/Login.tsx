import { useEffect, useState, type FormEvent } from "react";
import type { Database } from "../data/db.js";
import { listActiveUsers, login, type SessionUser } from "../data/auth.js";
import { BUSINESS_NAME } from "../config.js";

export function Login({ db, onLogin }: { db: Database; onLogin: (user: SessionUser) => void }) {
  const [users, setUsers] = useState<SessionUser[]>([]);
  const [selected, setSelected] = useState<SessionUser | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listActiveUsers(db).then(setUsers).catch((e) => setError((e as Error).message));
  }, [db]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const user = await login(db, selected.id, pin);
      if (!user) {
        setError("Incorrect PIN.");
        setPin("");
      } else {
        onLogin(user);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-xl bg-white p-8 shadow">
        <h1 className="text-center text-2xl font-bold text-brand">{BUSINESS_NAME}</h1>
        <p className="mb-6 text-center text-sm text-gray-500">Sign in to continue</p>

        {!selected ? (
          <div className="space-y-2">
            {users.length === 0 && <p className="text-center text-sm text-gray-400">No staff found.</p>}
            {users.map((u) => (
              <button
                key={u.id}
                onClick={() => { setSelected(u); setError(null); }}
                className="flex w-full items-center justify-between rounded border border-gray-200 px-4 py-3 text-left hover:border-brand"
              >
                <span className="font-medium">{u.full_name}</span>
                <span className="text-xs uppercase text-gray-400">{u.role}</span>
              </button>
            ))}
          </div>
        ) : (
          <form onSubmit={submit}>
            <p className="mb-3 text-sm">
              Signing in as <span className="font-semibold">{selected.full_name}</span>
            </p>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              placeholder="Enter PIN"
              className="mb-3 w-full rounded border border-gray-300 px-3 py-2 text-center text-lg tracking-widest"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
            {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
            <button
              type="submit"
              disabled={busy || pin.length === 0}
              className="w-full rounded bg-brand py-2 font-medium text-white hover:bg-brand-light disabled:opacity-60"
            >
              {busy ? "Checking…" : "Sign in"}
            </button>
            <button
              type="button"
              onClick={() => { setSelected(null); setPin(""); setError(null); }}
              className="mt-2 w-full text-sm text-gray-500 underline"
            >
              Back
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
