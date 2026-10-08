import { useState, type FormEvent } from "react";
import type { Database } from "../data/db.js";
import { changeOwnPassword, MIN_PASSWORD } from "../data/auth.js";
import { errorText } from "../lib/err.js";

export function ChangePasswordModal({ db, userId, onClose }: { db: Database; userId: string; onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (next !== confirm) { setError("The new passwords don't match."); return; }
    setBusy(true);
    try {
      await changeOwnPassword(db, userId, current, next);
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
        {done ? (
          <>
            <h3 className="mb-1 text-lg font-bold text-brand">Password updated</h3>
            <p className="mb-5 text-sm text-gray-500">Use your new password next time you sign in. It will sync to the other devices.</p>
            <div className="flex justify-end">
              <button onClick={onClose} className="rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light">Done</button>
            </div>
          </>
        ) : (
          <form onSubmit={submit}>
            <h3 className="mb-1 text-lg font-bold text-brand">Change password</h3>
            <p className="mb-4 text-sm text-gray-500">At least {MIN_PASSWORD} characters. You can move from a PIN to a proper password here.</p>

            <label className="mb-1 block text-sm font-medium">Current password</label>
            <input type="password" className="mb-3 w-full rounded border px-3 py-2" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus autoComplete="current-password" />

            <label className="mb-1 block text-sm font-medium">New password</label>
            <input type="password" className="mb-3 w-full rounded border px-3 py-2" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />

            <label className="mb-1 block text-sm font-medium">Confirm new password</label>
            <input type="password" className="mb-4 w-full rounded border px-3 py-2" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />

            {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded border px-4 py-2 text-sm">Cancel</button>
              <button type="submit" disabled={busy || !current || !next} className="rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light disabled:opacity-60">
                {busy ? "Saving…" : "Change password"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
