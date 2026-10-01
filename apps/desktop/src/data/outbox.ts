import type { Database } from "./db.js";
import type { SyncEntity } from "@tissue/shared";

/**
 * Enqueue a row for the background sync loop (built in milestone M3).
 * Keyed by the row's own id so re-enqueuing is idempotent.
 */
export async function enqueue(
  db: Database,
  entity: SyncEntity,
  row: { id: string },
): Promise<void> {
  await db.execute(
    "INSERT OR REPLACE INTO sync_outbox (id, entity, payload, created_at, attempts) " +
      "VALUES (?, ?, ?, ?, 0)",
    [row.id, entity, JSON.stringify(row), new Date().toISOString()],
  );
}
