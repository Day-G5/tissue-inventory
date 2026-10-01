import { writeTextFile, BaseDirectory } from "@tauri-apps/plugin-fs";
import type { Database } from "./db.js";
import { BUSINESS_NAME } from "../config.js";

const TABLES = ["users", "products", "orders", "order_items", "stock_movements", "audit_log"];

/**
 * Export a full JSON snapshot of the local database to the Downloads folder.
 * A simple, self-contained backup for a single-laptop setup.
 * Returns the filename written.
 */
export async function exportBackup(db: Database): Promise<string> {
  const data: Record<string, unknown[]> = {};
  for (const table of TABLES) {
    data[table] = await db.select<Record<string, unknown>[]>(`SELECT * FROM ${table}`);
  }
  const payload = {
    business: BUSINESS_NAME,
    exported_at: new Date().toISOString(),
    version: 1,
    data,
  };
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `timsur-backup-${stamp}.json`;
  await writeTextFile(filename, JSON.stringify(payload, null, 2), { baseDir: BaseDirectory.Download });
  return filename;
}
