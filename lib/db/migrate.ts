// Versioned SQL migrations (issue #21). Reads db/migrations/*.sql sorted
// numerically, tracks applied versions in _migrations(version, applied_at),
// and runs each file in a single transaction. Idempotent: a second run
// applies nothing. Callable from a route handler or a script — it needs no
// running Next server.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb } from './client';

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

function migrationsDir(): string {
  const fromCwd = path.join(process.cwd(), 'db', 'migrations');
  if (fs.existsSync(fromCwd)) return fromCwd;
  return path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'db', 'migrations');
}

function numericPrefix(file: string): number {
  const match = /^(\d+)/.exec(file);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

export function migrate(): MigrationResult {
  const db = getDb();
  const sqlite = db.$client;

  sqlite.exec(
    'CREATE TABLE IF NOT EXISTS _migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)',
  );

  const dir = migrationsDir();
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => numericPrefix(a) - numericPrefix(b) || a.localeCompare(b));

  const appliedRows = sqlite
    .prepare('SELECT version FROM _migrations')
    .all() as Array<{ version: string }>;
  const alreadyApplied = new Set(appliedRows.map((r) => r.version));

  const applied: string[] = [];
  const skipped: string[] = [];

  const record = sqlite.prepare(
    'INSERT INTO _migrations (version, applied_at) VALUES (?, ?)',
  );

  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    if (alreadyApplied.has(version)) {
      skipped.push(version);
      continue;
    }
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    // One transaction per file: if the SQL fails, everything rolls back and
    // the version is not recorded, so the next migrate() retries cleanly.
    sqlite.transaction(() => {
      sqlite.exec(sql);
      record.run(version, new Date().toISOString());
    })();
    applied.push(version);
  }

  return { applied, skipped };
}
