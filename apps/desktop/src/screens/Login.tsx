import { errorText } from "../lib/err.js";
import { useState, type FormEvent } from "react";
import type { Database } from "../data/db.js";
import { loginByUsername, type SessionUser } from "../data/auth.js";
import { BUSINESS_NAME, APP_VERSION } from "../config.js";

export function Login({ db, onLogin }: { db: Database; onLogin: (user: SessionUser) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setBusy(true);
    setError(null);
    try {
      const user = await loginByUsername(db, username, password);
      if (!user) {
        setError("Incorrect username or password.");
        setPassword("");
      } else {
        onLogin(user);
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl bg-white p-8 shadow">
        <h1 className="text-center text-2xl font-bold text-brand">{BUSINESS_NAME}</h1>
        <p className="mb-6 text-center text-sm text-gray-500">Sign in to continue</p>

        <label className="mb-1 block text-sm font-medium">Username</label>
        <input
          className="mb-4 w-full rounded border border-gray-300 px-3 py-2"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoFocus
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />

        <label className="mb-1 block text-sm font-medium">Password</label>
        <input
          type="password"
          className="mb-4 w-full rounded border border-gray-300 px-3 py-2"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />

        {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={busy || !username.trim() || !password}
          className="w-full rounded bg-brand py-2 font-medium text-white hover:bg-brand-light disabled:opacity-60"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>

        <p className="mt-4 text-center text-xs text-gray-400">
          Forgot your password? Ask your admin to reset it.
        </p>
        <p className="mt-2 text-center text-[10px] text-gray-300">v{APP_VERSION}</p>
      </form>
    </div>
  );
}
