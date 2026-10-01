import type { Database } from "./db.js";
import { enqueue } from "./outbox.js";
import { uuidv7, DEFAULT_LOCATION_ID, type AuditEntry } from "@tissue/shared";

/** Record an action in the local audit log and queue it for sync. */
export async function writeAudit(
  db: Database,
  userId: string | null,
  action: string,
  entity?: string | null,
  detail?: string | null,
): Promise<void> {
  const row: AuditEntry = {
    id: uuidv7(),
    location_id: DEFAULT_LOCATION_ID,
    user_id: userId,
    action,
    entity: entity ?? null,
    detail: detail ?? null,
    created_at: new Date().toISOString(),
  };
  await db.execute(
    "INSERT INTO audit_log (id, location_id, user_id, action, entity, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [row.id, row.location_id, row.user_id, row.action, row.entity, row.detail, row.created_at],
  );
  await enqueue(db, "audit", row);
}
