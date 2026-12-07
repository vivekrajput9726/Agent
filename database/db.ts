import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { MIGRATIONS } from "./migrations";
import { getEnv } from "@/config/env";

export type DB = Database.Database;

let instance: DB | null = null;

export function openDatabase(filePath: string): DB {
  if (filePath !== ":memory:") fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new Database(filePath);
  db.pragma("journal_mode = WAL"); // dashboard and worker read/write concurrently
  db.pragma("busy_timeout = 5000");
  db.pragma("foreign_keys = ON");
  migrate(db);
  if (filePath !== ":memory:") {
    try {
      fs.chmodSync(filePath, 0o600); // personal data: owner-only
    } catch {
      /* not fatal on filesystems without POSIX modes */
    }
  }
  return db;
}

export function migrate(db: DB): void {
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)");
  const applied = new Set(db.prepare("SELECT id FROM schema_migrations").all().map((r) => (r as { id: number }).id));
  for (const m of MIGRATIONS) {
    if (applied.has(m.id)) continue;
    db.transaction(() => {
      db.exec(m.sql);
      db.prepare("INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)").run(m.id, m.name, new Date().toISOString());
    })();
  }
}

/** Process-wide connection, opened lazily from DATA_DIR. */
export function getDb(): DB {
  if (!instance) {
    instance = openDatabase(getEnv().dbPath);
  }
  return instance;
}

export function setDbForTests(db: DB | null): void {
  instance = db;
}

export const nowIso = () => new Date().toISOString();
