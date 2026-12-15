import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  OwnershipError,
  assertOwnership,
  createHousehold,
  ensureHousehold,
  getDb,
  getHousehold,
  migrate,
  withHousehold,
} from '../lib/db';
import { schema } from '../lib/db/schema';

const tempDirs: string[] = [];
const projectRoot = process.cwd();
let dbPath = '';

function freshDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-db-test-'));
  tempDirs.push(dir);
  return path.join(dir, 'test.db');
}

function sqlFileSort(a: string, b: string): number {
  const left = /^(\d+)/.exec(a);
  const right = /^(\d+)/.exec(b);
  return (
    (left ? Number(left[1]) : Number.MAX_SAFE_INTEGER) -
      (right ? Number(right[1]) : Number.MAX_SAFE_INTEGER) ||
    a.localeCompare(b)
  );
}

function listSqlMigrationVersions(
  dir = path.join(projectRoot, 'db', 'migrations'),
): string[] {
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .sort(sqlFileSort)
    .map((file) => file.replace(/\.sql$/, ''));
}

function parseCliOutput(stdout: string): {
  applied?: string[];
  skipped?: string[];
} {
  const parsed: { applied?: string[]; skipped?: string[] } = {};
  for (const line of stdout.split(/\r?\n/)) {
    const match = /^(applied|skipped): (.*)$/.exec(line.trim());
    if (!match) continue;
    parsed[match[1] as 'applied' | 'skipped'] = JSON.parse(match[2]) as string[];
  }
  return parsed;
}

function runCli(dbFile: string, cwd = projectRoot) {
  const result = spawnSync(
    process.execPath,
    [path.join(projectRoot, 'scripts', 'db-migrate.mjs')],
    {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, GFAFFEL_DB_PATH: dbFile },
    },
  );
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    ...parseCliOutput(result.stdout),
  };
}

function readSqlite<T>(
  dbFile: string,
  reader: (sqlite: Database.Database) => T,
): T {
  const sqlite = new Database(dbFile, { readonly: true });
  try {
    return reader(sqlite);
  } finally {
    sqlite.close();
  }
}

function readDbState(dbFile: string) {
  return readSqlite(dbFile, (sqlite) => {
    const schema = sqlite
      .prepare(
        "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
      )
      .all() as Array<{ type: string; name: string; sql: string | null }>;
    const migrations = sqlite
      .prepare('SELECT version, applied_at FROM _migrations ORDER BY version')
      .all() as Array<{ version: string; applied_at: string }>;
    return { schema, migrations, versions: migrations.map((row) => row.version) };
  });
}

function tableExists(dbFile: string, table: string): boolean {
  return readSqlite(dbFile, (sqlite) => {
    const row = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table);
    return row !== undefined;
  });
}

function readOffersForHouseholdNames(dbFile: string) {
  return readSqlite(dbFile, (sqlite) =>
    sqlite
      .prepare(
        `SELECT h.name AS household, o.store, o.item_key, o.label, o.price_ore,
                o.valid_from, o.valid_to, o.imported_at, o.source, o.source_id,
                o.provenance, o.raw_json
           FROM offers o
           JOIN households h ON h.id = o.household_id
          ORDER BY h.name, o.store, o.item_key, o.valid_from, o.valid_to`,
      )
      .all(),
  );
}

function legacyOfferBlob(items: Array<Record<string, unknown>>): string {
  return JSON.stringify({
    lidl: { live: true, day: '', count: items.length, items },
  });
}

function legacyOffer(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    store: 'lidl',
    itemKey: 'kylling',
    label: 'Hel kylling',
    priceOre: 3995,
    validFrom: '2026-12-14',
    validTo: '2026-12-20',
    importedAt: '2026-12-13T09:00:00.000Z',
    source: 'json',
    sourceId: 'syntetisk-kylling',
    provenance: 'user-imported',
    ...overrides,
  };
}

function seedPreBackfillDb(
  dbFile: string,
  seed: (sqlite: Database.Database) => void,
): void {
  const sqlite = new Database(dbFile);
  try {
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    sqlite.exec(
      fs.readFileSync(
        path.join(projectRoot, 'db', 'migrations', '0001-init.sql'),
        'utf8',
      ),
    );
    sqlite.exec(
      'CREATE TABLE IF NOT EXISTS _migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)',
    );
    sqlite
      .prepare('INSERT INTO _migrations (version, applied_at) VALUES (?, ?)')
      .run('0001-init', '2026-12-01T00:00:00.000Z');
    seed(sqlite);
  } finally {
    sqlite.close();
  }
}

function seedLegacyHouseholdWeek(
  sqlite: Database.Database,
  householdId: string,
  year: number,
  weekNumber: number,
  offers: string,
): void {
  const stamp = '2026-12-01T00:00:00.000Z';
  sqlite
    .prepare('INSERT OR IGNORE INTO households (id, name, created_at) VALUES (?, ?, ?)')
    .run(householdId, householdId, stamp);
  sqlite
    .prepare(
      `INSERT INTO weeks (id, household_id, year, week_number, status, days,
         stores, store, news, offers, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'new', '[]', '[]', 'lidl', '', ?, ?, ?)`,
    )
    .run(
      `${householdId}-${year}-${weekNumber}`,
      householdId,
      year,
      weekNumber,
      offers,
      stamp,
      stamp,
    );
}

beforeEach(() => {
  dbPath = freshDbPath();
  process.env.GFAFFEL_DB_PATH = dbPath;
});

afterEach(() => {
  try {
    const db = getDb();
    if (db.$client.open) db.close();
  } catch {
    // Already closed via db.close() in the reopen test.
  }
  delete process.env.GFAFFEL_DB_PATH;
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('migrations', () => {
  it('applies 0001-init, 0002-offers, 0003-offer-tombstones and 0004-receipts once on an empty database and is idempotent on rerun', () => {
    const first = migrate();
    expect(first.applied).toEqual([
      '0001-init',
      '0002-offers',
      '0003-offer-tombstones',
      '0004-receipts',
    ]);

    const second = migrate();
    expect(second.applied).toHaveLength(0);
    expect(second.skipped).toContain('0001-init');
    expect(second.skipped).toContain('0002-offers');
    expect(second.skipped).toContain('0003-offer-tombstones');
    expect(second.skipped).toContain('0004-receipts');

    /* Four SQL versions plus the offers-backfill marker (#25). */
    const count = getDb()
      .$client.prepare('SELECT COUNT(*) AS n FROM _migrations')
      .get() as { n: number };
    expect(count.n).toBe(5);
    const marker = getDb()
      .$client.prepare("SELECT version FROM _migrations WHERE version = 'backfill-offers-v1'")
      .get();
    expect(marker).toBeTruthy();
    expect(fs.existsSync(dbPath)).toBe(true);
  });

  it('applies every SQL migration once in file order on an empty database, runs the backfill marker once, and is idempotent on rerun', () => {
    const sqlVersions = listSqlMigrationVersions();
    const first = migrate();
    expect(first.applied).toEqual(sqlVersions);
    expect(first.skipped).toEqual([]);
    expect(first.backfill).toEqual({ inserted: 0, updated: 0, households: 0, skipped: 0 });

    const second = migrate();
    expect(second.applied).toHaveLength(0);
    expect(second.skipped).toEqual(sqlVersions);

    /* One row per SQL version plus the offers-backfill marker (#25). */
    const state = readDbState(dbPath);
    expect(state.versions).toEqual([...sqlVersions, 'backfill-offers-v1'].sort());
    expect(state.versions.filter((v) => v === 'backfill-offers-v1')).toHaveLength(1);
    expect(sqlVersions).not.toContain('backfill-offers-v1');
    expect(state.migrations.every((row) => Boolean(row.applied_at))).toBe(true);
    expect(fs.existsSync(dbPath)).toBe(true);
  });

  it('runs the same migration engine from the CLI subprocess and the app: equal JSON fields, schema and versions, including when switching entry points', () => {
    const sqlVersions = listSqlMigrationVersions();
    const appDb = freshDbPath();
    const cliDb = freshDbPath();

    process.env.GFAFFEL_DB_PATH = appDb;
    const appFirst = migrate();
    getDb().close();
    const appSecond = migrate();
    getDb().close();

    const cliFirst = runCli(cliDb);
    expect(cliFirst.status, cliFirst.stderr).toBe(0);
    const cliSecond = runCli(cliDb);
    expect(cliSecond.status, cliSecond.stderr).toBe(0);

    expect(appFirst.applied).toEqual(sqlVersions);
    expect(cliFirst.applied).toEqual(sqlVersions);
    expect(cliFirst.skipped).toEqual(appFirst.skipped);
    expect(appSecond.applied).toEqual([]);
    expect(cliSecond.applied).toEqual([]);
    expect(cliSecond.skipped).toEqual(sqlVersions);
    expect(cliSecond.skipped).toEqual(appSecond.skipped);

    const appState = readDbState(appDb);
    const cliState = readDbState(cliDb);
    expect(cliState.schema).toEqual(appState.schema);
    expect(cliState.versions).toEqual(appState.versions);
    for (const state of [appState, cliState]) {
      expect(state.versions).toEqual([...sqlVersions, 'backfill-offers-v1'].sort());
      expect(state.versions.filter((v) => v === 'backfill-offers-v1')).toHaveLength(1);
      expect(sqlVersions).not.toContain('backfill-offers-v1');
    }

    /* Switch entry points on the same database: no version is rerun, no
       marker is duplicated, and the running row set stays the same. */
    const cliAfterApp = runCli(appDb);
    expect(cliAfterApp.status, cliAfterApp.stderr).toBe(0);
    expect(cliAfterApp.applied).toEqual([]);
    expect(cliAfterApp.skipped).toEqual(sqlVersions);

    process.env.GFAFFEL_DB_PATH = cliDb;
    const appAfterCli = migrate();
    getDb().close();
    expect(appAfterCli.applied).toEqual([]);
    expect(appAfterCli.skipped).toEqual(sqlVersions);
    expect(appAfterCli.backfill).toEqual({
      inserted: 0,
      updated: 0,
      households: 0,
      skipped: 0,
    });

    expect(readDbState(appDb).versions).toEqual(readDbState(cliDb).versions);
    expect(
      readDbState(appDb).versions.filter((v) => v === 'backfill-offers-v1'),
    ).toHaveLength(1);
    expect(
      readDbState(cliDb).versions.filter((v) => v === 'backfill-offers-v1'),
    ).toHaveLength(1);
  });

  it('discovers an added SQL file and rolls a failing file back for both app and CLI, then applies the fixed file', () => {
    const sqlVersions = listSqlMigrationVersions();
    const realMigrations = path.join(projectRoot, 'db', 'migrations');

    for (const entry of ['app', 'cli'] as const) {
      const originalCwd = process.cwd();
      const tempRoot = fs.mkdtempSync(
        path.join(os.tmpdir(), `gaffel-migrations-${entry}-`),
      );
      const dbFile = freshDbPath();
      try {
        const tempMigrations = path.join(tempRoot, 'db', 'migrations');
        fs.mkdirSync(tempMigrations, { recursive: true });
        for (const file of fs.readdirSync(realMigrations).filter((f) => f.endsWith('.sql'))) {
          fs.copyFileSync(path.join(realMigrations, file), path.join(tempMigrations, file));
        }
        fs.writeFileSync(
          path.join(tempMigrations, '0004-ekstra.sql'),
          'CREATE TABLE ekstra_ok (id TEXT);\n',
          'utf8',
        );
        process.chdir(tempRoot);
        process.env.GFAFFEL_DB_PATH = dbFile;

        const run = () =>
          entry === 'app'
            ? { ok: true as const, result: migrate() }
            : (() => {
                const cli = runCli(dbFile, tempRoot);
                return cli.status === 0
                  ? {
                      ok: true as const,
                      result: { applied: cli.applied, skipped: cli.skipped },
                    }
                  : { ok: false as const, status: cli.status, stderr: cli.stderr };
              })();
        const closeAfterApp = () => {
          if (entry === 'app') getDb().close();
        };

        const first = run();
        closeAfterApp();
        expect(first.ok).toBe(true);
        if (first.ok) {
          expect(first.result.applied).toEqual([...sqlVersions, '0004-ekstra'].sort());
          expect(first.result.skipped).toEqual([]);
        }
        expect(tableExists(dbFile, 'ekstra_ok')).toBe(true);
        expect(readDbState(dbFile).versions).toContain('0004-ekstra');

        fs.writeFileSync(
          path.join(tempMigrations, '0005-fejl.sql'),
          'CREATE TABLE fejl_ok (id TEXT);\nSELECT * FROM findes_ikke;\n',
          'utf8',
        );
        if (entry === 'app') {
          expect(() => migrate()).toThrow();
          getDb().close();
        } else {
          const failed = runCli(dbFile, tempRoot);
          expect(failed.status).toBe(1);
          expect(failed.stderr).toContain('db:migrate failed');
        }
        expect(tableExists(dbFile, 'fejl_ok')).toBe(false);
        const afterFailure = readDbState(dbFile);
        expect(afterFailure.versions).not.toContain('0005-fejl');
        expect(afterFailure.versions).toEqual(
          [...sqlVersions, '0004-ekstra', 'backfill-offers-v1'].sort(),
        );
        expect(afterFailure.versions.filter((v) => v === 'backfill-offers-v1')).toHaveLength(1);
        expect(tableExists(dbFile, 'ekstra_ok')).toBe(true);

        fs.writeFileSync(
          path.join(tempMigrations, '0005-fejl.sql'),
          'CREATE TABLE rettet_ok (id TEXT);\n',
          'utf8',
        );
        if (entry === 'app') {
          const fixed = migrate();
          getDb().close();
          expect(fixed.applied).toEqual(['0005-fejl']);
          expect(fixed.skipped).toEqual([...sqlVersions, '0004-ekstra'].sort());
        } else {
          const fixed = runCli(dbFile, tempRoot);
          expect(fixed.status, fixed.stderr).toBe(0);
          expect(fixed.applied).toEqual(['0005-fejl']);
          expect(fixed.skipped).toEqual([...sqlVersions, '0004-ekstra'].sort());
        }
        expect(tableExists(dbFile, 'rettet_ok')).toBe(true);
        expect(tableExists(dbFile, 'fejl_ok')).toBe(false);
        const afterFix = readDbState(dbFile);
        expect(afterFix.versions).toEqual(
          [...sqlVersions, '0004-ekstra', '0005-fejl', 'backfill-offers-v1'].sort(),
        );
        expect(afterFix.versions.filter((v) => v === 'backfill-offers-v1')).toHaveLength(1);
      } finally {
        process.chdir(originalCwd);
        fs.rmSync(tempRoot, { recursive: true, force: true });
      }
    }
  });

  it('backs up old weeks.offers for two households identically from app and CLI, with no duplicates or cross-reading on rerun', () => {
    const sqlVersions = listSqlMigrationVersions();
    const appDb = freshDbPath();
    const cliDb = freshDbPath();

    const seed = (sqlite: Database.Database) => {
      seedLegacyHouseholdWeek(
        sqlite,
        'husstand-a',
        2026,
        43,
        legacyOfferBlob([
          legacyOffer({
            itemKey: 'kylling',
            label: 'Hel kylling A',
            priceOre: 3995,
            sourceId: 'syntetisk-a-kylling',
          }),
        ]),
      );
      seedLegacyHouseholdWeek(
        sqlite,
        'husstand-a',
        2026,
        44,
        legacyOfferBlob([
          legacyOffer({
            itemKey: 'kylling',
            label: 'Hel kylling A rettet',
            priceOre: 3495,
            sourceId: 'syntetisk-a-kylling',
          }),
          legacyOffer({
            itemKey: 'rugbroed',
            label: 'Rugbrød A',
            priceOre: 2295,
            sourceId: 'syntetisk-a-rugbroed',
          }),
        ]),
      );
      seedLegacyHouseholdWeek(
        sqlite,
        'husstand-b',
        2026,
        43,
        legacyOfferBlob([
          legacyOffer({
            itemKey: 'kylling',
            label: 'Hel kylling B',
            priceOre: 4295,
            sourceId: 'syntetisk-b-kylling',
          }),
        ]),
      );
      seedLegacyHouseholdWeek(
        sqlite,
        'husstand-b',
        2026,
        44,
        legacyOfferBlob([
          legacyOffer({
            itemKey: 'maelk',
            label: 'Mælk B',
            priceOre: 1195,
            sourceId: 'syntetisk-b-maelk',
          }),
        ]),
      );
    };
    seedPreBackfillDb(appDb, seed);
    seedPreBackfillDb(cliDb, seed);

    process.env.GFAFFEL_DB_PATH = appDb;
    const appFirst = migrate();
    getDb().close();
    const appSecond = migrate();
    getDb().close();

    const cliFirst = runCli(cliDb);
    expect(cliFirst.status, cliFirst.stderr).toBe(0);
    const cliFirstSecond = runCli(cliDb);
    expect(cliFirstSecond.status, cliFirstSecond.stderr).toBe(0);

    expect(appFirst.applied).toEqual(sqlVersions.slice(1));
    expect(cliFirst.applied).toEqual(appFirst.applied);
    expect(appFirst.skipped).toEqual([sqlVersions[0]]);
    expect(cliFirst.skipped).toEqual(appFirst.skipped);
    expect(appFirst.backfill).toEqual({
      inserted: 4,
      updated: 1,
      households: 2,
      skipped: 0,
    });
    expect(appSecond.applied).toEqual([]);
    expect(cliFirstSecond.applied).toEqual([]);
    expect(cliFirstSecond.skipped).toEqual(sqlVersions);

    const appOffers = readOffersForHouseholdNames(appDb);
    const cliOffers = readOffersForHouseholdNames(cliDb);
    expect(cliOffers).toEqual(appOffers);
    expect(appOffers).toHaveLength(4);
    expect(appOffers).toEqual([
      expect.objectContaining({
        household: 'husstand-a',
        item_key: 'kylling',
        label: 'Hel kylling A rettet',
        price_ore: 3495,
      }),
      expect.objectContaining({
        household: 'husstand-a',
        item_key: 'rugbroed',
        label: 'Rugbrød A',
        price_ore: 2295,
      }),
      expect.objectContaining({
        household: 'husstand-b',
        item_key: 'kylling',
        label: 'Hel kylling B',
        price_ore: 4295,
      }),
      expect.objectContaining({
        household: 'husstand-b',
        item_key: 'maelk',
        label: 'Mælk B',
        price_ore: 1195,
      }),
    ]);

    for (const file of [appDb, cliDb]) {
      const state = readDbState(file);
      expect(state.versions).toEqual([...sqlVersions, 'backfill-offers-v1'].sort());
      expect(state.versions.filter((v) => v === 'backfill-offers-v1')).toHaveLength(1);
    }
    expect(readOffersForHouseholdNames(cliDb)).toEqual(cliOffers);
  });

  it('runs `npm run db:migrate` twice on a scratch GFAFFEL_DB_PATH and reads the migrated database back', () => {
    const sqlVersions = listSqlMigrationVersions();
    const scratchDb = freshDbPath();
    const runNpm = () =>
      spawnSync('npm', ['run', '--silent', 'db:migrate'], {
        cwd: projectRoot,
        encoding: 'utf8',
        env: { ...process.env, GFAFFEL_DB_PATH: scratchDb },
      });

    const first = runNpm();
    expect(first.status, first.stderr).toBe(0);
    expect(parseCliOutput(first.stdout).applied).toEqual(sqlVersions);
    expect(parseCliOutput(first.stdout).skipped).toEqual([]);

    const second = runNpm();
    expect(second.status, second.stderr).toBe(0);
    expect(parseCliOutput(second.stdout).applied).toEqual([]);
    expect(parseCliOutput(second.stdout).skipped).toEqual(sqlVersions);

    const state = readDbState(scratchDb);
    expect(state.versions).toEqual([...sqlVersions, 'backfill-offers-v1'].sort());
    expect(state.versions.filter((v) => v === 'backfill-offers-v1')).toHaveLength(1);
    expect(tableExists(scratchDb, 'offers')).toBe(true);
    expect(tableExists(scratchDb, 'offers_tombstones')).toBe(true);
  });

  it('rolls a failing migration back completely (no partial table, no version row)', () => {
    // migrate() has no directory parameter: it resolves db/migrations from
    // process.cwd() (lib/db/migrate.ts). Run this test from a temp copy of
    // the real migrations so the failing migration is never written into
    // the repo's db/migrations/, where parallel test files listing that
    // directory would race it (issue #44). Vitest's default forks pool
    // gives this file its own process, so chdir/restore here stays local.
    const originalCwd = process.cwd();
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-migrations-test-'));
    try {
      const tempMigrations = path.join(tempRoot, 'db', 'migrations');
      fs.mkdirSync(tempMigrations, { recursive: true });
      const realMigrations = path.join(originalCwd, 'db', 'migrations');
      for (const file of fs
        .readdirSync(realMigrations)
        .filter((f) => f.endsWith('.sql'))) {
        fs.copyFileSync(
          path.join(realMigrations, file),
          path.join(tempMigrations, file),
        );
      }
      process.chdir(tempRoot);
      migrate();
      fs.writeFileSync(
        path.join(tempMigrations, '0002-delvis.sql'),
        'CREATE TABLE ok (id TEXT);\nSELECT * FROM findes_ikke;\n',
        'utf8',
      );
      expect(() => migrate()).toThrow();
      const sqlite = getDb().$client;
      const okTable = sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ok'",
        )
        .get();
      expect(okTable).toBeUndefined();
      const versionRow = sqlite
        .prepare('SELECT version FROM _migrations WHERE version = ?')
        .get('0002-delvis');
      expect(versionRow).toBeUndefined();
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('issue #50: a version applied by another process mid-run is reported skipped, not re-executed', () => {
    // Deterministic stand-in for two concurrent processes: a temp copy of
    // the real migrations plus two fixture files. The first fixture
    // registers the second fixture's version in _migrations and creates
    // the table the second would create — exactly the state a winning
    // concurrent process leaves behind. The snapshot migrate() takes at
    // run start cannot see that version; only the check repeated inside
    // the second file's immediate transaction can. Without it the second
    // file throws "table fixture_second already exists". Fixtures live in
    // the temp copy only, never in the repo's db/migrations/ (same chdir
    // pattern as the rollback test above).
    const originalCwd = process.cwd();
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-migrations-race-test-'));
    try {
      const tempMigrations = path.join(tempRoot, 'db', 'migrations');
      fs.mkdirSync(tempMigrations, { recursive: true });
      const realMigrations = path.join(originalCwd, 'db', 'migrations');
      for (const file of fs
        .readdirSync(realMigrations)
        .filter((f) => f.endsWith('.sql'))) {
        fs.copyFileSync(
          path.join(realMigrations, file),
          path.join(tempMigrations, file),
        );
      }
      fs.writeFileSync(
        path.join(tempMigrations, '0004-fixture-first.sql'),
        'CREATE TABLE fixture_first (id TEXT);\n' +
          'CREATE TABLE fixture_second (id TEXT);\n' +
          "INSERT INTO _migrations (version, applied_at) VALUES ('0005-fixture-second', '2026-12-13T00:00:00.000Z');\n",
        'utf8',
      );
      fs.writeFileSync(
        path.join(tempMigrations, '0005-fixture-second.sql'),
        'CREATE TABLE fixture_second (id TEXT);\n',
        'utf8',
      );
      process.chdir(tempRoot);
      const result = migrate();
      expect(result.applied).toEqual([
        '0001-init',
        '0002-offers',
        '0003-offer-tombstones',
        '0004-fixture-first',
        '0004-receipts',
      ]);
      expect(result.skipped).toContain('0005-fixture-second');
      expect(result.skipped).not.toContain('0004-fixture-first');

      const sqlite = getDb().$client;
      for (const table of ['fixture_first', 'fixture_second']) {
        const row = sqlite
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
          )
          .get(table);
        expect(row, `table ${table}`).toBeTruthy();
      }
      const versionRow = sqlite
        .prepare('SELECT version FROM _migrations WHERE version = ?')
        .get('0005-fixture-second');
      expect(versionRow).toBeTruthy();
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('has no schema drift: PRAGMA table_info matches Object.keys(schema.<table>) for all eight tables', () => {
    migrate();
    const sqlite = getDb().$client;
    const tables: Array<[string, string[]]> = [
      ['households', Object.keys(schema.households)],
      ['setups', Object.keys(schema.setups)],
      ['weeks', Object.keys(schema.weeks)],
      ['week_items', Object.keys(schema.weekItems)],
      ['own_recipes', Object.keys(schema.ownRecipes)],
      ['offers', Object.keys(schema.offers)],
      ['offers_tombstones', Object.keys(schema.offersTombstones)],
      ['receipts', Object.keys(schema.receipts)],
    ];
    for (const [table, schemaColumns] of tables) {
      const rows = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{
        name: string;
      }>;
      const sqlColumns = rows.map((r) => r.name);
      expect(sqlColumns, `column drift on ${table}`).toEqual(schemaColumns);
    }
  });
});

describe('persistence across reopen', () => {
  it('returns the same household after the connection is closed and reopened', () => {
    migrate();
    const created = createHousehold('Familien på Møllevej');

    getDb().close();

    const reopened = getDb();
    expect(reopened.$client.open).toBe(true);
    const fetched = getHousehold(created.id);
    expect(fetched?.id).toBe(created.id);
    expect(fetched?.name).toBe('Familien på Møllevej');
  });
});

describe('ensureHousehold (find-or-create)', () => {
  it('returns the same household for the same name on repeated calls', () => {
    migrate();
    const first = ensureHousehold('Familien med samme navn');
    const second = ensureHousehold('Familien med samme navn');
    expect(second.id).toBe(first.id);
    // Names are trimmed before lookup.
    expect(ensureHousehold('  Familien med samme navn  ').id).toBe(first.id);
  });

  it('throws TypeError for an empty name', () => {
    migrate();
    expect(() => ensureHousehold('')).toThrow(TypeError);
    expect(() => ensureHousehold('   ')).toThrow(TypeError);
    expect(() => createHousehold('')).toThrow(TypeError);
    expect(() => createHousehold('   ')).toThrow(TypeError);
  });

  it('validates householdId in withHousehold and assertOwnership', () => {
    migrate();
    expect(() => withHousehold('')).toThrow(TypeError);
    expect(() => withHousehold('   ')).toThrow(TypeError);
    expect(() => withHousehold(null as unknown as string)).toThrow(TypeError);
    const row = { household_id: 'A' };
    expect(() => assertOwnership('', row)).toThrow(TypeError);
    expect(() => assertOwnership('   ', row)).toThrow(TypeError);
    expect(() => assertOwnership(42 as unknown as string, row)).toThrow(TypeError);
  });
});

describe('household isolation', () => {
  it("withHousehold('A').weeks.list() never returns B's weeks, and a foreign by-id lookup throws OwnershipError", () => {
    migrate();
    const a = createHousehold('Husstand A');
    const b = createHousehold('Husstand B');

    const scopeA = withHousehold(a.id);
    const scopeB = withHousehold(b.id);

    const weekA = scopeA.weeks.create({
      year: 2026,
      week_number: 46,
      days: JSON.stringify(['man', 'tir']),
    });
    const weekB = scopeB.weeks.create({
      year: 2026,
      week_number: 47,
      days: JSON.stringify(['fre']),
    });

    const listA = scopeA.weeks.list();
    expect(listA.map((w) => w.id)).toEqual([weekA.id]);
    expect(listA.map((w) => w.week_number)).toEqual([46]);
    expect(weekA.year).toBe(2026);
    expect(scopeA.weeks.getByYearWeek(2026, 46)?.id).toBe(weekA.id);
    expect(scopeA.weeks.getByYearWeek(2025, 46)).toBeNull();
    expect(listA.every((w) => w.household_id === a.id)).toBe(true);
    expect(listA.map((w) => w.id)).not.toContain(weekB.id);

    expect(() => scopeA.weeks.getById(weekB.id)).toThrow(OwnershipError);
    expect(scopeA.weeks.getById(weekA.id)?.id).toBe(weekA.id);
    expect(scopeA.weeks.getById('does-not-exist')).toBeNull();

    // A scoped write cannot attach A's items to B's week.
    expect(() =>
      scopeA.weekItems.create({ week_id: weekB.id, kind: 'dish', slot: 1 }),
    ).toThrow(OwnershipError);

    const item = scopeA.weekItems.create({
      week_id: weekA.id,
      kind: 'dish',
      slot: 1,
      day_key: 'man',
    });
    expect(scopeA.weekItems.list(weekA.id).map((i) => i.id)).toEqual([item.id]);
    expect(scopeB.weekItems.list()).toEqual([]);
  });

  it('keeps setups and own recipes isolated per household', () => {
    migrate();
    const a = createHousehold('Husstand A2');
    const b = createHousehold('Husstand B2');

    const scopeA = withHousehold(a.id);
    const scopeB = withHousehold(b.id);

    scopeA.setups.upsert({ adults: 2, kids: 1, zip: '8600' });
    scopeB.setups.upsert({ adults: 1, kids: 0, zip: '8000' });
    scopeA.ownRecipes.create({ name: 'A-ret', source_id: 'r-a' });

    expect(scopeA.setups.get()?.zip).toBe('8600');
    expect(scopeB.setups.get()?.zip).toBe('8000');
    expect(scopeB.ownRecipes.list()).toEqual([]);
    expect(scopeA.ownRecipes.list()).toHaveLength(1);

    // Re-upsert updates the same household's single setup row.
    scopeA.setups.upsert({ zip: '8601' });
    expect(scopeA.setups.get()?.zip).toBe('8601');
    expect(scopeA.setups.get()?.adults).toBe(2);
  });
});

describe('assertOwnership', () => {
  it("throws OwnershipError for a foreign row and returns the row unchanged for the owner's id", () => {
    const foreign = { household_id: 'B', name: 'B-række' };
    expect(() => assertOwnership('A', foreign)).toThrow(OwnershipError);
    expect(() => assertOwnership('A', foreign)).toThrowError(/belongs to household B/);

    const own = { household_id: 'A', name: 'A-række' };
    expect(assertOwnership('A', own)).toBe(own);
  });
});

describe('round 9, fund 1: offers.remove persists a tombstone, upsert clears it', () => {
  it('remove writes offers_tombstones for the identity (household-scoped); a missing id writes none; a manual re-entry clears it', () => {
    migrate();
    const a = createHousehold('Tombstone-husstand A');
    const b = createHousehold('Tombstone-husstand B');
    const scopeA = withHousehold(a.id);
    const scopeB = withHousehold(b.id);
    const offer = {
      store: 'lidl',
      item_key: 'kylling',
      label: 'Hel kylling',
      price_ore: 3995,
      valid_from: '2026-12-14',
      valid_to: '2026-12-20',
      imported_at: '2026-12-13T09:00:00.000Z',
      source: 'json',
      source_id: 'db-tombstone-1',
      provenance: 'user-imported',
      raw_json: null,
    };

    const row = scopeA.offers.upsert({ ...offer });
    expect(scopeA.offers.listTombstones()).toEqual([]);

    /* A delete that matches nothing persists nothing. */
    expect(scopeA.offers.remove('findes-ikke')).toBe(false);
    expect(scopeA.offers.listTombstones()).toEqual([]);

    expect(scopeA.offers.remove(row.id)).toBe(true);
    expect(scopeA.offers.list()).toEqual([]);
    const tombstones = scopeA.offers.listTombstones();
    expect(tombstones).toHaveLength(1);
    expect(tombstones[0]).toMatchObject({
      household_id: a.id,
      store: 'lidl',
      item_key: 'kylling',
      valid_from: '2026-12-14',
      valid_to: '2026-12-20',
    });
    expect(tombstones[0].removed_at).toBeTruthy();
    /* The tombstone is the deleting household's only. */
    expect(scopeB.offers.listTombstones()).toEqual([]);

    /* An explicit manual re-entry (a direct upsert) clears the tombstone. */
    scopeA.offers.upsert({ ...offer });
    expect(scopeA.offers.listTombstones()).toEqual([]);
    expect(scopeA.offers.list()).toHaveLength(1);
  });
});

describe('round 9, fund 4: the dead weeks.offers column cannot be written', () => {
  it("createWeek({ offers }) stores '{}' and updateWeek strips offers too", () => {
    migrate();
    const household = createHousehold('Død-kolonne-husstand');
    const scope = withHousehold(household.id);

    /* `offers` is not part of NewWeek any more; a runtime caller smuggling
       it in (cast) must still not land it in the dead column. */
    const created = scope.weeks.create({
      year: 2026,
      week_number: 46,
      offers: '{"x":1}',
    } as never);
    expect(created.offers).toBe('{}');
    expect(scope.weeks.getById(created.id)?.offers).toBe('{}');

    const updated = scope.weeks.update(created.id, {
      news: 'rettet',
      offers: '{"y":2}',
    } as never);
    expect(updated.news).toBe('rettet');
    expect(updated.offers).toBe('{}');
    expect(scope.weeks.getById(created.id)?.offers).toBe('{}');
  });
});

describe('round 9, funds 3+5: migrate double-checks its marker in an immediate transaction; upsertOffer is one statement', () => {
  it('migrate.ts repeats the backfill marker check inside an immediate transaction (and reruns stay idempotent)', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'lib', 'db', 'migrate.ts'), 'utf8');
    /* The outside check plus the repeated first statement inside the
       transaction — the double check fund 3 asks to see in the code. */
    const markerChecks = source.split(
      "prepare('SELECT version FROM _migrations WHERE version = ?')",
    ).length;
    expect(markerChecks).toBeGreaterThanOrEqual(3); // 2 checks + split remainder
    expect(source).toContain('.immediate()');
    expect(source).toContain('markerInsideTransaction');

    /* Idempotence is covered by the migrations suite above; the backfill
       marker still lands exactly once here. */
    migrate();
    migrate();
    const count = getDb()
      .$client.prepare('SELECT COUNT(*) AS n FROM _migrations')
      .get() as { n: number };
    expect(count.n).toBe(5);
  });

  it('migrate.ts repeats the SQL version check in an immediate transaction and the CLI is a thin entry over the same engine', () => {
    const source = fs.readFileSync(path.join(projectRoot, 'lib', 'db', 'migrate.ts'), 'utf8');
    expect(source.split('.immediate()').length).toBeGreaterThanOrEqual(3); // 2 calls + split remainder
    expect(source).toContain('appliedInsideTransaction');

    /* The CLI is a thin entry over this same engine (issue #40): no own SQL
       loop, no own version table and no separate backfill implementation. */
    const cliSource = fs.readFileSync(
      path.join(projectRoot, 'scripts', 'db-migrate.mjs'),
      'utf8',
    );
    expect(cliSource).toContain("import('../lib/db/migrate.ts')");
    expect(cliSource).not.toContain('CREATE TABLE IF NOT EXISTS _migrations');
    expect(cliSource).not.toContain('backfillOffersFromWeeks');

    const sqlVersions = listSqlMigrationVersions();
    migrate();
    migrate();
    const state = readDbState(dbPath);
    expect(state.versions).toEqual([...sqlVersions, 'backfill-offers-v1'].sort());
    expect(state.versions.filter((v) => v === 'backfill-offers-v1')).toHaveLength(1);
  });

  it('scope.ts upserts offers with a single INSERT ... ON CONFLICT ... DO UPDATE (COALESCE price in SQL)', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'lib', 'db', 'scope.ts'), 'utf8');
    expect(source).toContain(
      'ON CONFLICT (household_id, store, item_key, valid_from, valid_to) DO UPDATE',
    );
    expect(source).toContain('COALESCE(excluded.price_ore, offers.price_ore)');
    expect(source).toContain('offers.provenance = \'user-entered\'');
    expect(source).toContain('imported_at = offers.imported_at');
  });
});

describe('client boundary (kodefase-beslutninger §2.3)', () => {
  it('no "use client" file in app/, components/ or lib/ (except lib/db/ itself) imports lib/db', () => {
    const offenders: string[] = [];
    const dbDir = path.join(process.cwd(), 'lib', 'db');

    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (full === dbDir) continue;
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) {
          const source = fs.readFileSync(full, 'utf8');
          const isClient = /['"]use client['"]/.test(source);
          const importsDb =
            /from\s+['"][^'"]*lib\/db[^'"]*['"]/.test(source) ||
            /import\s*\(\s*['"][^'"]*lib\/db/.test(source);
          if (isClient && importsDb) offenders.push(path.relative(process.cwd(), full));
        }
      }
    }

    walk(path.join(process.cwd(), 'app'));
    walk(path.join(process.cwd(), 'components'));
    walk(path.join(process.cwd(), 'lib'));
    expect(offenders).toEqual([]);
  });
});

describe('docs/db-migrering-og-rollback.md', () => {
  it('exists and covers running migrations, failed-migration rollback and rollback', () => {
    const doc = fs.readFileSync(
      path.join(process.cwd(), 'docs', 'db-migrering-og-rollback.md'),
      'utf8',
    );
    const lower = doc.toLowerCase();
    expect(lower).toContain('migrationer');
    expect(lower).toContain('køres');
    expect(lower).toContain('fejlet migration');
    expect(lower).toContain('rulles');
    expect(lower).toContain('tilbage');
    expect(lower).toContain('rollback');
    expect(lower).toContain('git revert');
    expect(lower).toContain('.data/gaffel.db');
    /* Issue #40: app and CLI share the engine; failure handling and the
       one-time backfill marker are documented in both places. */
    expect(doc).toContain('lib/db/migrate.ts');
    expect(doc).toContain('npm run db:migrate');
    expect(doc).toContain('backfill-offers-v1');
    expect(doc).toContain('exit 1');
    const readme = fs.readFileSync(
      path.join(process.cwd(), 'lib', 'db', 'README.md'),
      'utf8',
    );
    expect(readme).toContain('scripts/db-migrate.mjs');
    expect(readme).toContain('samme funktion');
    expect(readme).toContain('exit 1');
  });
});
