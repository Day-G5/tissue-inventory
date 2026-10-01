import type { Database } from "./db.js";
import { verifyPassword, type Role } from "@tissue/shared";

export interface SessionUser {
  id: string;
  location_id: string;
  full_name: string;
  username: string;
  role: Role;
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
    "SELECT id, location_id, full_name, username, role, pin_hash FROM users WHERE lower(username) = lower(?) AND active = 1 LIMIT 1",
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
  };
}
