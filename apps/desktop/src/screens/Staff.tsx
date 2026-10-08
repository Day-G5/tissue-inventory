import { errorText } from "../lib/err.js";
import { useEffect, useState, type FormEvent } from "react";
import type { Database } from "../data/db.js";
import type { SessionUser } from "../data/auth.js";
import {
  listStaff, addSalesperson, resetPin, updateStaff, setActive, setCanApprove, setCanStock,
  MAX_SALESPEOPLE, type StaffRow,
} from "../data/staff.js";

export function Staff({ db, user }: { db: Database; user: SessionUser }) {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [add, setAdd] = useState({ full_name: "", username: "", pin: "" });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [edit, setEdit] = useState({ full_name: "", username: "" });
  const [pinId, setPinId] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function reload() { setStaff(await listStaff(db)); }
  useEffect(() => { reload().catch((e) => setError(errorText(e))); }, []);

  const activeSales = staff.filter((s) => s.role === "salesperson" && s.active === 1).length;
  const canAdd = activeSales < MAX_SALESPEOPLE;

  async function run(fn: () => Promise<void>, okMsg: string) {
    setError(null); setMsg(null);
    try { await fn(); setMsg(okMsg); await reload(); }
    catch (err) { setError(errorText(err)); }
  }

  async function submitAdd(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      await addSalesperson(db, user.id, add);
      setAdd({ full_name: "", username: "", pin: "" });
    }, "Salesperson added.");
  }

  return (
    <div className="mx-auto max-w-3xl">
      <h2 className="mb-1 text-xl font-bold text-brand">Staff</h2>
      <p className="mb-4 text-sm text-gray-500">
        One admin and up to {MAX_SALESPEOPLE} salespeople. {activeSales}/{MAX_SALESPEOPLE} salesperson slots in use.
        <br />Turn <strong>Approvals on</strong> to let a salesperson sell without waiting for admin approval (raising an order releases it directly). The change reaches their laptop on the next sync.
      </p>

      {canAdd && (
        <form onSubmit={submitAdd} className="mb-6 grid grid-cols-2 gap-2 rounded-xl bg-white p-4 shadow sm:grid-cols-4">
          <input className="rounded border px-3 py-2 sm:col-span-1" placeholder="Full name" value={add.full_name} onChange={(e) => setAdd({ ...add, full_name: e.target.value })} />
          <input className="rounded border px-3 py-2" placeholder="Username" autoCapitalize="none" value={add.username} onChange={(e) => setAdd({ ...add, username: e.target.value })} />
          <input className="rounded border px-3 py-2" placeholder="PIN (min 4)" value={add.pin} onChange={(e) => setAdd({ ...add, pin: e.target.value })} />
          <button type="submit" className="rounded bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-light">Add salesperson</button>
        </form>
      )}

      {msg && <p className="mb-3 text-sm text-green-700">{msg}</p>}
      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

      <div className="overflow-hidden rounded-xl bg-white shadow">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500">
            <tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Username</th><th className="px-3 py-2">Role</th><th className="px-3 py-2">Status</th><th className="px-3 py-2"></th></tr>
          </thead>
          <tbody>
            {staff.map((s) => (
              <tr key={s.id} className="border-t align-top">
                {editingId === s.id ? (
                  <td colSpan={5} className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input className="rounded border px-2 py-1" value={edit.full_name} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} placeholder="Full name" />
                      <input className="rounded border px-2 py-1" value={edit.username} onChange={(e) => setEdit({ ...edit, username: e.target.value })} placeholder="Username" autoCapitalize="none" />
                      <button onClick={() => run(() => updateStaff(db, user.id, s.id, edit), "Saved.").then(() => setEditingId(null))} className="rounded bg-brand px-3 py-1 text-xs text-white">Save</button>
                      <button onClick={() => setEditingId(null)} className="rounded border px-3 py-1 text-xs">Cancel</button>
                    </div>
                  </td>
                ) : pinId === s.id ? (
                  <td colSpan={5} className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-gray-500">New PIN for {s.full_name}:</span>
                      <input className="rounded border px-2 py-1" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="min 4" autoFocus />
                      <button onClick={() => run(() => resetPin(db, user.id, s.id, pin), "PIN reset.").then(() => { setPinId(null); setPin(""); })} className="rounded bg-brand px-3 py-1 text-xs text-white">Set PIN</button>
                      <button onClick={() => { setPinId(null); setPin(""); }} className="rounded border px-3 py-1 text-xs">Cancel</button>
                    </div>
                  </td>
                ) : (
                  <>
                    <td className="px-3 py-2 font-medium">{s.full_name}</td>
                    <td className="px-3 py-2 text-gray-500">{s.username}</td>
                    <td className="px-3 py-2"><span className="rounded bg-gray-100 px-2 py-0.5 text-xs">{s.role}</span></td>
                    <td className="px-3 py-2">{s.active ? <span className="text-green-700">active</span> : <span className="text-gray-400">disabled</span>}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap justify-end gap-2">
                        <button onClick={() => { setEditingId(s.id); setEdit({ full_name: s.full_name, username: s.username }); }} className="text-brand underline">Edit</button>
                        <button onClick={() => { setPinId(s.id); setPin(""); }} className="text-brand underline">Reset PIN</button>
                        {s.role === "salesperson" && (
                          s.can_approve
                            ? <button onClick={() => run(() => setCanApprove(db, user.id, s.id, false), "Self-approval turned off.")} className="text-amber-700 underline">Approvals: on</button>
                            : <button onClick={() => run(() => setCanApprove(db, user.id, s.id, true), "Self-approval turned on.")} className="text-gray-500 underline">Approvals: off</button>
                        )}
                        {s.role === "salesperson" && (
                          s.can_stock
                            ? <button onClick={() => run(() => setCanStock(db, user.id, s.id, false), "Stock access turned off.")} className="text-amber-700 underline">Stock: on</button>
                            : <button onClick={() => run(() => setCanStock(db, user.id, s.id, true), "Stock access turned on.")} className="text-gray-500 underline">Stock: off</button>
                        )}
                        {s.role === "salesperson" && (
                          s.active
                            ? <button onClick={() => run(() => setActive(db, user.id, s.id, false), "Disabled.")} className="text-red-600 underline">Disable</button>
                            : <button onClick={() => run(() => setActive(db, user.id, s.id, true), "Enabled.")} className="text-green-700 underline">Enable</button>
                        )}
                      </div>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
