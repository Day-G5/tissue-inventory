import Database from "@tauri-apps/plugin-sql";
import { localMigrations } from "@tissue/db";

const DB_URL = "sqlite:tissue.db";

export type StepFn = (message: string) => void;

/** True when running inside the Tauri shell (vs. a plain browser dev session). */
export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

let dbPromise: Promise<Database> | null = null;

/** Open the local SQLite database and apply any pending migrations. */
export function openDb(onStep: StepFn = () => {}): Promise<Database> {
  if (!dbPromise) {
    dbPromise = (async () => {
      onStep("Opening database…");
      const db = await Database.load(DB_URL);

      // Lock-safety: wait (don't hang) if the file is briefly busy, and use WAL
      // so reads/writes don't block each other. Pragmas are best-effort.
      onStep("Preparing database…");
      for (const p of ["PRAGMA busy_timeout = 10000", "PRAGMA journal_mode = WAL", "PRAGMA foreign_keys = ON"]) {
        try { await db.execute(p); } catch { /* ignore */ }
      }

      await applyMigrations(db, onStep);
      onStep("Database ready");
      return db;
    })();
  }
  return dbPromise;
}

async function applyMigrations(db: Database, onStep: StepFn): Promise<void> {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS _migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)",
  );
  const applied = await db.select<{ version: number }[]>("SELECT version FROM _migrations");
  const done = new Set(applied.map((r) => r.version));

  for (const migration of localMigrations) {
    if (done.has(migration.version)) continue;
    onStep(`Updating database (${migration.name})…`);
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

/** Strip `--` comments (whole-line AND inline) then split a migration file into
 *  individual statements. Inline stripping matters because a stray ";" inside a
 *  comment would otherwise split a statement mid-way. Migrations contain no
 *  string literals with "--", so this is safe. */
function splitStatements(sql: string): string[] {
  return sql
    .split("\n")
    .map((line) => {
      const i = line.indexOf("--");
      return i >= 0 ? line.slice(0, i) : line;
    })
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export type { Database };
