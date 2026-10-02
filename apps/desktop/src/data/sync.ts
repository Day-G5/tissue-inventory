import type { Database } from "./db.js";
import { getSyncConfig, getState, setState } from "./settings.js";
import {
  PushResponseSchema,
  PullResponseSchema,
  SYNC_INTERVAL_MS,
  SYNC_PUSH_BATCH_SIZE,
  type SyncEvent,
  type Product,
  type User,
} from "@tissue/shared";

export type SyncStatus = "idle" | "syncing" | "synced" | "offline" | "error";

interface OutboxRow {
  id: string;
  entity: string;
  payload: string;
}

/** Push one batch of queued events. Returns how many were accepted. */
export async function pushOnce(db: Database): Promise<number> {
  const rows = await db.select<OutboxRow[]>(
    "SELECT id, entity, payload FROM sync_outbox ORDER BY created_at LIMIT ?",
    [SYNC_PUSH_BATCH_SIZE],
  );
  if (rows.length === 0) return 0;

  const { apiUrl, deviceToken } = await getSyncConfig(db);
  const events = rows.map((r) => ({
    entity: r.entity,
    data: JSON.parse(r.payload),
  })) as unknown as SyncEvent[];

  const res = await fetch(`${apiUrl}/sync/push`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${deviceToken}` },
    body: JSON.stringify({ device_token: deviceToken, events }),
  });
  if (!res.ok) throw new Error(`push failed: ${res.status}`);

  const parsed = PushResponseSchema.parse(await res.json());
  for (const id of parsed.accepted) {
    await db.execute("DELETE FROM sync_outbox WHERE id = ?", [id]);
  }
  for (const r of parsed.rejected ?? []) {
    await db.execute("UPDATE sync_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?", [r.reason, r.id]);
  }
  return parsed.accepted.length;
}

/** Pull admin-owned catalogue & staff changes since the last watermark. */
export async function pullOnce(db: Database): Promise<void> {
  const { apiUrl, deviceToken } = await getSyncConfig(db);
  const since = (await getState(db, "last_pull_at")) ?? "1970-01-01T00:00:00.000Z";

  const res = await fetch(`${apiUrl}/sync/pull?since=${encodeURIComponent(since)}`, {
    headers: { Authorization: `Bearer ${deviceToken}` },
  });
  if (!res.ok) throw new Error(`pull failed: ${res.status}`);

  const data = PullResponseSchema.parse(await res.json());
  for (const u of data.users) await upsertUser(db, u);
  for (const p of data.products) await upsertProduct(db, p);
  await setState(db, "last_pull_at", data.server_time);
}

// Catalogue rows: last-write-wins on updated_at. qty_on_hand stays local.
async function upsertProduct(db: Database, p: Product): Promise<void> {
  await db.execute(
    "INSERT INTO products (id, location_id, name, category, sku, cost_price_kobo, sell_price_kobo, low_stock_level, qty_on_hand, active, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET name=excluded.name, category=excluded.category, sku=excluded.sku, " +
      "cost_price_kobo=excluded.cost_price_kobo, sell_price_kobo=excluded.sell_price_kobo, " +
      "low_stock_level=excluded.low_stock_level, active=excluded.active, updated_at=excluded.updated_at " +
      "WHERE excluded.updated_at > products.updated_at",
    [p.id, p.location_id, p.name, p.category ?? null, p.sku ?? null, p.cost_price_kobo, p.sell_price_kobo, p.low_stock_level, p.active, p.created_at, p.updated_at],
  );
}

async function upsertUser(db: Database, u: User): Promise<void> {
  await db.execute(
    "INSERT INTO users (id, location_id, full_name, username, role, pin_hash, active, can_approve, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET full_name=excluded.full_name, username=excluded.username, role=excluded.role, " +
      "pin_hash=excluded.pin_hash, active=excluded.active, can_approve=excluded.can_approve, updated_at=excluded.updated_at " +
      "WHERE excluded.updated_at > users.updated_at",
    [u.id, u.location_id, u.full_name, u.username, u.role, u.pin_hash, u.active, u.can_approve, u.created_at, u.updated_at],
  );
}

export async function pendingCount(db: Database): Promise<number> {
  const rows = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM sync_outbox");
  return rows[0]?.n ?? 0;
}

/**
 * Start the background sync loop: sync now, then on an interval and whenever the
 * connection returns. Returns a stop() function.
 */
export function startSync(db: Database, onStatus: (s: SyncStatus, pending: number) => void): () => void {
  let stopped = false;

  async function cycle() {
    if (stopped) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      onStatus("offline", await pendingCount(db).catch(() => 0));
      return;
    }
    try {
      onStatus("syncing", await pendingCount(db));
      await pushOnce(db);
      await pullOnce(db);
      onStatus("synced", await pendingCount(db));
    } catch {
      onStatus("error", await pendingCount(db).catch(() => 0));
    }
  }

  void cycle();
  const timer = setInterval(() => void cycle(), SYNC_INTERVAL_MS);
  const onOnline = () => void cycle();
  if (typeof window !== "undefined") window.addEventListener("online", onOnline);

  return () => {
    stopped = true;
    clearInterval(timer);
    if (typeof window !== "undefined") window.removeEventListener("online", onOnline);
  };
}
