// Versioned SQL migrations (issue #21). Reads db/migrations/*.sql sorted
// numerically, tracks applied versions in _migrations(version, applied_at),
// and runs each file in a single transaction. Idempotent: a second run
// applies nothing. Callable from a route handler or a script — it needs no
// running Next server. After the SQL files, the one-time offers backfill
// (#25) runs under its own _migrations marker ('backfill-offers-v1').

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb } from './client';
import {
  BACKFILL_OFFERS_MARKER,
  backfillOffersFromWeeks,
  type BackfillOffersResult,
} from './offers-backfill';

export interface MigrationResult {
  applied: string[];
  skipped: string[];
  /** Result of the offers backfill when it ran in this call (all-zero when
      the backfill marker already existed and the backfill was skipped). */
  backfill: BackfillOffersResult;
}

const NO_BACKFILL: BackfillOffersResult = { inserted: 0, updated: 0, households: 0, skipped: 0 };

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
    // One immediate transaction per file: if the SQL fails, everything
    // rolls back and the version is not recorded, so the next migrate()
    // retries cleanly. Immediate (BEGIN IMMEDIATE) takes the write lock up
    // front, so a second process cannot slip between the applied-check
    // above and the write and fail this one with SQLITE_BUSY_SNAPSHOT.
    // Issue #50: the version check is REPEATED as the first statement
    // inside the transaction (the backfill marker pattern below): a
    // second process may have applied this version between the snapshot
    // above and taking the write lock, and this run must then report the
    // version as skipped instead of crashing on its SQL.
    const outcome = sqlite
      .transaction((): 'applied' | 'skipped' => {
        const appliedInsideTransaction = sqlite
          .prepare('SELECT version FROM _migrations WHERE version = ?')
          .get(version);
        if (appliedInsideTransaction) return 'skipped';
        sqlite.exec(sql);
        record.run(version, new Date().toISOString());
        return 'applied';
      })
      .immediate();
    if (outcome === 'skipped') {
      skipped.push(version);
    } else {
      applied.push(version);
    }
  }

  /* Offers backfill (#25): after the SQL files, copy the old weeks.offers
     blobs into the offers table exactly once. The marker row is written in
     the same transaction as the backfill, so a failure rolls both back and
     the next migrate() retries; once the marker exists the backfill is
     skipped. The marker is bookkeeping only — applied/skipped above stay
     the SQL migration versions. */
  const backfillMarker = sqlite
    .prepare('SELECT version FROM _migrations WHERE version = ?')
    .get(BACKFILL_OFFERS_MARKER);
  let backfill: BackfillOffersResult = { ...NO_BACKFILL };
  if (!backfillMarker) {
    /* Immediate transaction, and the marker check is REPEATED as the first
       statement inside it (#25 round 9, fund 3): two processes can both
       pass the check above; under BEGIN IMMEDIATE the second one waits,
       then sees the winner's marker here and skips instead of crashing
       with SQLITE_BUSY/BUSY_SNAPSHOT on a write upgrade. */
    sqlite
      .transaction(() => {
        const markerInsideTransaction = sqlite
          .prepare('SELECT version FROM _migrations WHERE version = ?')
          .get(BACKFILL_OFFERS_MARKER);
        if (markerInsideTransaction) return;
        /* The backfill records the marker itself at the end of a successful
           run (#25 round 4, fund 6), inside this transaction. */
        backfill = backfillOffersFromWeeks();
      })
      .immediate();
  }

  return { applied, skipped, backfill };
}
