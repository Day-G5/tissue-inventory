import type { Database } from "./db.js";
import { enqueue } from "./outbox.js";
import { writeAudit } from "./audit.js";
import { nextUpdatedAt } from "../lib/time.js";
import { verifyPassword, hashPassword, type Role, type User } from "@tissue/shared";

export const MIN_PASSWORD = 6;

export interface SessionUser {
  id: string;
  location_id: string;
  full_name: string;
  username: string;
  role: Role;
  can_approve: 0 | 1; // salesperson granted self-approval of their own orders
  can_stock: 0 | 1;   // salesperson granted receive/remove stock
}

/**
 * Verify a username + password against the local accounts. On success returns
 * the session, whose `role` identifies the account type (admin / salesperson).
 * Username match is case-insensitive.
 */
export async function loginByUsername(
  db: Database,
  username: string,
  password: string,
): Promise<SessionUser | null> {
  const rows = await db.select<(SessionUser & { pin_hash: string })[]>(
    "SELECT id, location_id, full_name, username, role, can_approve, can_stock, pin_hash FROM users WHERE lower(username) = lower(?) AND active = 1 LIMIT 1",
    [username.trim()],
  );
  const row = rows[0];
  if (!row) return null;
  if (!(await verifyPassword(password, row.pin_hash))) return null;
  return {
    id: row.id,
    location_id: row.location_id,
    full_name: row.full_name,
    username: row.username,
    role: row.role,
    can_approve: row.can_approve ? 1 : 0,
    can_stock: row.can_stock ? 1 : 0,
  };
}

/** Let the signed-in user change their own password (admin or salesperson).
 *  Requires the current password, so a passer-by can't change it. Syncs the new
 *  credential to the other devices and records the change in the audit log. */
export async function changeOwnPassword(
  db: Database,
  userId: string,
  current: string,
  next: string,
): Promise<void> {
  if (next.length < MIN_PASSWORD) throw new Error(`New password must be at least ${MIN_PASSWORD} characters.`);
  const rows = await db.select<{ pin_hash: string; updated_at: string }[]>(
    "SELECT pin_hash, updated_at FROM users WHERE id = ?",
    [userId],
  );
  const row = rows[0];
  if (!row) throw new Error("Account not found.");
  if (!(await verifyPassword(current, row.pin_hash))) throw new Error("Current password is incorrect.");

  const hash = await hashPassword(next);
  await db.execute("UPDATE users SET pin_hash = ?, updated_at = ? WHERE id = ?", [
    hash, nextUpdatedAt(row.updated_at), userId,
  ]);
  const full = await db.select<User[]>("SELECT * FROM users WHERE id = ?", [userId]);
  if (full[0]) await enqueue(db, "user", full[0]);
  await writeAudit(db, userId, "user.change_password", "users", userId);
}
