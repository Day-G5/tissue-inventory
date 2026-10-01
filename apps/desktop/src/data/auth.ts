import type { Database } from "./db.js";
import { verifyPassword, type Role } from "@tissue/shared";

export interface SessionUser {
  id: string;
  location_id: string;
  full_name: string;
  username: string;
  role: Role;
}

/** List active staff for the login picker. */
export async function listActiveUsers(db: Database): Promise<SessionUser[]> {
  return db.select<SessionUser[]>(
    "SELECT id, location_id, full_name, username, role FROM users WHERE active = 1 ORDER BY full_name",
  );
}

/** Verify a user's PIN against the local hash. Returns the session on success. */
export async function login(db: Database, userId: string, pin: string): Promise<SessionUser | null> {
  const rows = await db.select<{ pin_hash: string }[]>(
    "SELECT pin_hash FROM users WHERE id = ? AND active = 1",
    [userId],
  );
  if (rows.length === 0) return null;
  const ok = await verifyPassword(pin, rows[0].pin_hash);
  if (!ok) return null;

  const users = await db.select<SessionUser[]>(
    "SELECT id, location_id, full_name, username, role FROM users WHERE id = ?",
    [userId],
  );
  return users[0] ?? null;
}
