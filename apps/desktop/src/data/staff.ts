import type { Database } from "./db.js";
import { enqueue } from "./outbox.js";
import { writeAudit } from "./audit.js";
import { nextUpdatedAt } from "../lib/time.js";
import { hashPassword, uuidv7, DEFAULT_LOCATION_ID, type Role, type User } from "@tissue/shared";

async function currentUpdatedAt(db: Database, userId: string): Promise<string | undefined> {
  const rows = await db.select<{ updated_at: string }[]>("SELECT updated_at FROM users WHERE id = ?", [userId]);
  return rows[0]?.updated_at;
}

export const MAX_SALESPEOPLE = 2;
const MIN_PIN = 4;

export interface StaffRow {
  id: string;
  full_name: string;
  username: string;
  role: Role;
  active: 0 | 1;
  can_approve: 0 | 1;
  can_stock: 0 | 1;
}

export async function listStaff(db: Database): Promise<StaffRow[]> {
  return db.select<StaffRow[]>(
    "SELECT id, full_name, username, role, active, can_approve, can_stock FROM users ORDER BY role, full_name",
  );
}

export async function activeSalespeople(db: Database): Promise<number> {
  const r = await db.select<{ n: number }[]>(
    "SELECT COUNT(*) AS n FROM users WHERE role = 'salesperson' AND active = 1",
  );
  return r[0]?.n ?? 0;
}

async function usernameTaken(db: Database, username: string, exceptId?: string): Promise<boolean> {
  const rows = await db.select<{ id: string }[]>(
    "SELECT id FROM users WHERE lower(username) = lower(?)",
    [username.trim()],
  );
  return rows.some((r) => r.id !== exceptId);
}

async function syncUser(db: Database, id: string): Promise<void> {
  const rows = await db.select<User[]>("SELECT * FROM users WHERE id = ?", [id]);
  if (rows[0]) await enqueue(db, "user", rows[0]);
}

export async function addSalesperson(
  db: Database,
  actorId: string,
  input: { full_name: string; username: string; pin: string },
): Promise<void> {
  if ((await activeSalespeople(db)) >= MAX_SALESPEOPLE) {
    throw new Error(`Limit reached — at most ${MAX_SALESPEOPLE} active salespeople.`);
  }
  if (!input.full_name.trim()) throw new Error("Name is required.");
  if (!input.username.trim()) throw new Error("Username is required.");
  if (input.pin.length < MIN_PIN) throw new Error(`PIN must be at least ${MIN_PIN} characters.`);
  if (await usernameTaken(db, input.username)) throw new Error("That username is already taken.");

  const now = new Date().toISOString();
  const row: User = {
    id: uuidv7(),
    location_id: DEFAULT_LOCATION_ID,
    full_name: input.full_name.trim(),
    username: input.username.trim(),
    role: "salesperson",
    pin_hash: await hashPassword(input.pin),
    active: 1,
    can_approve: 0,
    can_stock: 0,
    created_at: now,
    updated_at: now,
  };
  await db.execute(
    "INSERT INTO users (id, location_id, full_name, username, role, pin_hash, active, can_approve, can_stock, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [row.id, row.location_id, row.full_name, row.username, row.role, row.pin_hash, row.active, row.can_approve, row.can_stock, row.created_at, row.updated_at],
  );
  await syncUser(db, row.id);
  await writeAudit(db, actorId, "staff.add", "users", row.username);
}

export async function resetPin(db: Database, actorId: string, userId: string, newPin: string): Promise<void> {
  if (newPin.length < MIN_PIN) throw new Error(`PIN must be at least ${MIN_PIN} characters.`);
  const hash = await hashPassword(newPin);
  await db.execute("UPDATE users SET pin_hash = ?, updated_at = ? WHERE id = ?", [hash, nextUpdatedAt(await currentUpdatedAt(db, userId)), userId]);
  await syncUser(db, userId);
  await writeAudit(db, actorId, "staff.reset_pin", "users", userId);
}

export async function updateStaff(
  db: Database,
  actorId: string,
  userId: string,
  input: { full_name: string; username: string },
): Promise<void> {
  if (!input.full_name.trim()) throw new Error("Name is required.");
  if (!input.username.trim()) throw new Error("Username is required.");
  if (await usernameTaken(db, input.username, userId)) throw new Error("That username is already taken.");
  await db.execute("UPDATE users SET full_name = ?, username = ?, updated_at = ? WHERE id = ?", [
    input.full_name.trim(), input.username.trim(), nextUpdatedAt(await currentUpdatedAt(db, userId)), userId,
  ]);
  await syncUser(db, userId);
  await writeAudit(db, actorId, "staff.edit", "users", input.username);
}

/** Enable/disable an account. The admin account cannot be disabled, and a
 *  salesperson can only be (re)enabled while under the active limit. */
export async function setActive(db: Database, actorId: string, userId: string, active: boolean): Promise<void> {
  const rows = await db.select<{ role: Role }[]>("SELECT role FROM users WHERE id = ?", [userId]);
  const target = rows[0];
  if (!target) throw new Error("Account not found.");
  if (target.role === "admin" && !active) throw new Error("The admin account can't be disabled.");
  if (target.role === "salesperson" && active && (await activeSalespeople(db)) >= MAX_SALESPEOPLE) {
    throw new Error(`Limit reached — at most ${MAX_SALESPEOPLE} active salespeople.`);
  }
  await db.execute("UPDATE users SET active = ?, updated_at = ? WHERE id = ?", [active ? 1 : 0, nextUpdatedAt(await currentUpdatedAt(db, userId)), userId]);
  await syncUser(db, userId);
  await writeAudit(db, actorId, active ? "staff.enable" : "staff.disable", "users", userId);
}

/** Grant/revoke a salesperson's ability to approve (release) their own orders.
 *  Admins always can, so this only applies to salespeople. Syncs via the user. */
export async function setCanApprove(db: Database, actorId: string, userId: string, allowed: boolean): Promise<void> {
  const rows = await db.select<{ role: Role }[]>("SELECT role FROM users WHERE id = ?", [userId]);
  if (!rows[0]) throw new Error("Account not found.");
  if (rows[0].role !== "salesperson") throw new Error("Only a salesperson needs this — admins already approve.");
  await db.execute("UPDATE users SET can_approve = ?, updated_at = ? WHERE id = ?", [allowed ? 1 : 0, nextUpdatedAt(await currentUpdatedAt(db, userId)), userId]);
  await syncUser(db, userId);
  await writeAudit(db, actorId, allowed ? "staff.grant_approve" : "staff.revoke_approve", "users", userId);
}

/** Grant/revoke a salesperson's ability to receive/remove stock. Admins always
 *  can, so this only applies to salespeople. Syncs via the user. */
export async function setCanStock(db: Database, actorId: string, userId: string, allowed: boolean): Promise<void> {
  const rows = await db.select<{ role: Role }[]>("SELECT role FROM users WHERE id = ?", [userId]);
  if (!rows[0]) throw new Error("Account not found.");
  if (rows[0].role !== "salesperson") throw new Error("Only a salesperson needs this — admins always can.");
  await db.execute("UPDATE users SET can_stock = ?, updated_at = ? WHERE id = ?", [allowed ? 1 : 0, nextUpdatedAt(await currentUpdatedAt(db, userId)), userId]);
  await syncUser(db, userId);
  await writeAudit(db, actorId, allowed ? "staff.grant_stock" : "staff.revoke_stock", "users", userId);
}
