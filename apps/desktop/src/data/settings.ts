import type { Database } from "./db.js";
import { DEFAULT_API_URL, DEFAULT_DEVICE_TOKEN } from "../config.js";

export async function getState(db: Database, key: string): Promise<string | null> {
  const rows = await db.select<{ value: string }[]>("SELECT value FROM sync_state WHERE key = ?", [key]);
  return rows[0]?.value ?? null;
}

export async function setState(db: Database, key: string, value: string): Promise<void> {
  await db.execute("INSERT OR REPLACE INTO sync_state (key, value) VALUES (?, ?)", [key, value]);
}

export interface SyncConfig {
  apiUrl: string;
  deviceToken: string;
}

/** Sync endpoint (overridable per-device via sync_state) + the device token.
 *  The token is a BUILD-TIME secret (from .env) shared by all devices on the
 *  same build — never persisted per-device, so rotating it just needs a rebuild
 *  and can't be left stale in one laptop's database. */
export async function getSyncConfig(db: Database): Promise<SyncConfig> {
  const apiUrl = (await getState(db, "api_url")) ?? DEFAULT_API_URL;
  return { apiUrl, deviceToken: DEFAULT_DEVICE_TOKEN };
}
