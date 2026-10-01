import Database from "@tauri-apps/plugin-sql";
import { localMigrations } from "@tissue/db";

const DB_URL = "sqlite:tissue.db";

/** True when running inside the Tauri shell (vs. a plain browser dev session). */
export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

let dbPromise: Promise<Database> | null = null;

/** Open the local SQLite database and apply any pending migrations. */
export function openDb(): Promise<Database> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await Database.load(DB_URL);
      await db.execute("PRAGMA foreign_keys = ON");
      await applyMigrations(db);
      return db;
    })();
  }
  return dbPromise;
}

async function applyMigrations(db: Database): Promise<void> {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS _migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)",
  );
  const applied = await db.select<{ version: number }[]>("SELECT version FROM _migrations");
  const done = new Set(applied.map((r) => r.version));

  for (const migration of localMigrations) {
    if (done.has(migration.version)) continue;
    for (const statement of splitStatements(migration.sql)) {
      await db.execute(statement);
    }
    await db.execute("INSERT INTO _migrations (version, name, applied_at) VALUES (?, ?, ?)", [
      migration.version,
      migration.name,
      new Date().toISOString(),
    ]);
  }
}

/** Strip line comments and split a migration file into individual statements. */
function splitStatements(sql: string): string[] {
  return sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export type { Database };
