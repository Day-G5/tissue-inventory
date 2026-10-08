// Canonical migrations, consumed at runtime by the desktop app.
// The cloud worker applies the same core migration via `wrangler d1 migrations`.
//
// NOTE: the `?raw` imports are resolved by Vite (the desktop bundler). The core
// migration is shared with the cloud; the sync migration is local-only.
import coreInit from "../migrations/0001_init.sql?raw";
import coreCatalogue from "../migrations/0002_catalogue.sql?raw";
import coreCanApprove from "../migrations/0003_can_approve.sql?raw";
import coreOrderUpdatedAt from "../migrations/0004_order_updated_at.sql?raw";
import coreCreditAndStock from "../migrations/0005_credit_and_stock.sql?raw";
import localSync from "../migrations/local-only/0001_sync.sql?raw";
import localOutboxEntities from "../migrations/local-only/0002_outbox_entities.sql?raw";

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

/** Core schema — applied to BOTH the local SQLite DB and the cloud D1 DB. */
export const coreMigrations: Migration[] = [
  { version: 1, name: "0001_init", sql: coreInit },
  { version: 2, name: "0002_catalogue", sql: coreCatalogue },
  { version: 3, name: "0003_can_approve", sql: coreCanApprove },
  { version: 4, name: "0004_order_updated_at", sql: coreOrderUpdatedAt },
  { version: 5, name: "0005_credit_and_stock", sql: coreCreditAndStock },
];

/** Migrations applied to the desktop's local SQLite DB (core + sync bookkeeping). */
export const localMigrations: Migration[] = [
  ...coreMigrations,
  { version: 101, name: "0001_sync", sql: localSync },
  { version: 102, name: "0002_outbox_entities", sql: localOutboxEntities },
];
