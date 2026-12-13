#!/usr/bin/env node
// CLI entry point for database migrations (issue #21 round 2): `npm run db:migrate`.
// The repo has no tsx, and Node cannot import the extensionless TypeScript
// ESM sources in lib/db/ directly, so this script mirrors lib/db/migrate.ts
// (same db/migrations/*.sql files, same per-file transaction, same
// _migrations bookkeeping) using only better-sqlite3 + node builtins.
// Keep the two implementations' semantics in sync.
//
// Usage: GFAFFEL_DB_PATH=./.data/gaffel.db node scripts/db-migrate.mjs
// Prints `applied: [...]` / `skipped: [...]` (JSON) and exits 0 on success,
// 1 on failure.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

function resolveDbPath() {
  const fromEnv = process.env.GFAFFEL_DB_PATH?.trim();
  if (!fromEnv) return path.join(process.cwd(), '.data', 'gaffel.db');
  return fromEnv.startsWith('file:') ? ':memory:' : fromEnv;
}

function migrationsDir() {
  const fromCwd = path.join(process.cwd(), 'db', 'migrations');
  if (fs.existsSync(fromCwd)) return fromCwd;
  return path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'db',
    'migrations',
  );
}

function numericPrefix(file) {
  const match = /^(\d+)/.exec(file);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function migrate(dbPath) {
  const isMemory = dbPath === ':memory:';
  let sqlite;
  try {
    if (!isMemory) {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    sqlite = new Database(dbPath);
    if (!isMemory) sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Failed to open database at "${dbPath}" (GFAFFEL_DB_PATH): ${detail}`,
      { cause: err },
    );
  }

  try {
    sqlite.exec(
      'CREATE TABLE IF NOT EXISTS _migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)',
    );

    const dir = migrationsDir();
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort((a, b) => numericPrefix(a) - numericPrefix(b) || a.localeCompare(b));

    const alreadyApplied = new Set(
      sqlite.prepare('SELECT version FROM _migrations').all().map((r) => r.version),
    );

    const applied = [];
    const skipped = [];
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
      // One transaction per file, exactly as in lib/db/migrate.ts: on SQL
      // failure everything rolls back and the version is not recorded.
      sqlite.transaction(() => {
        sqlite.exec(sql);
        record.run(version, new Date().toISOString());
      })();
      applied.push(version);
    }

    return { applied, skipped };
  } finally {
    if (sqlite.open) sqlite.close();
  }
}

try {
  const result = migrate(resolveDbPath());
  console.log(`applied: ${JSON.stringify(result.applied)}`);
  console.log(`skipped: ${JSON.stringify(result.skipped)}`);
} catch (err) {
  console.error(
    `db:migrate failed: ${err instanceof Error ? err.message : String(err)}`,
  );
  process.exit(1);
}
