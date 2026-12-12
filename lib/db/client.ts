// Lazy singleton connection (issue #21). Importing this module has no side
// effects: no database file is opened until getDb() is first called, so
// `next build` never touches the database. The path comes from
// GFAFFEL_DB_PATH (default ./.data/gaffel.db); the directory is created if
// missing. If the env path changes or the cached connection was closed,
// getDb() opens a fresh connection.

import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { schema } from './schema';

export type Db = BetterSQLite3Database<typeof schema> & {
  $client: Database.Database;
  close: () => void;
};

let cached: { path: string; db: Db } | null = null;

export function resolveDbPath(): string {
  const fromEnv = process.env.GFAFFEL_DB_PATH?.trim();
  if (!fromEnv) return path.join(process.cwd(), '.data', 'gaffel.db');
  // A file: URI is always treated as in-memory: better-sqlite3 would
  // otherwise create a literal file named after the URI.
  return fromEnv.startsWith('file:') ? ':memory:' : fromEnv;
}

export function getDb(): Db {
  const dbPath = resolveDbPath();

  if (cached && cached.path === dbPath && cached.db.$client.open) {
    return cached.db;
  }
  if (cached?.db.$client.open) {
    cached.db.$client.close();
  }

  const isMemory = dbPath === ':memory:';

  let sqlite: Database.Database;
  try {
    if (!isMemory) {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    sqlite = new Database(dbPath);
    if (!isMemory) {
      sqlite.pragma('journal_mode = WAL');
    }
    sqlite.pragma('foreign_keys = ON');
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Failed to open database at "${dbPath}" (GFAFFEL_DB_PATH): ${detail}`,
      { cause: err },
    );
  }

  const db = drizzle(sqlite, { schema }) as Db;
  db.close = () => {
    if (sqlite.open) sqlite.close();
  };

  cached = { path: dbPath, db };
  return db;
}
