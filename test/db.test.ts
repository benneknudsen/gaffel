import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
let dbPath = '';

function freshDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-db-test-'));
  tempDirs.push(dir);
  return path.join(dir, 'test.db');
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
  it('applies 0001-init and 0002-offers once on an empty database and is idempotent on rerun', () => {
    const first = migrate();
    expect(first.applied).toEqual(['0001-init', '0002-offers']);

    const second = migrate();
    expect(second.applied).toHaveLength(0);
    expect(second.skipped).toContain('0001-init');
    expect(second.skipped).toContain('0002-offers');

    /* Two SQL versions plus the offers-backfill marker (#25). */
    const count = getDb()
      .$client.prepare('SELECT COUNT(*) AS n FROM _migrations')
      .get() as { n: number };
    expect(count.n).toBe(3);
    const marker = getDb()
      .$client.prepare("SELECT version FROM _migrations WHERE version = 'backfill-offers-v1'")
      .get();
    expect(marker).toBeTruthy();
    expect(fs.existsSync(dbPath)).toBe(true);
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

  it('has no schema drift: PRAGMA table_info matches Object.keys(schema.<table>) for all six tables', () => {
    migrate();
    const sqlite = getDb().$client;
    const tables: Array<[string, string[]]> = [
      ['households', Object.keys(schema.households)],
      ['setups', Object.keys(schema.setups)],
      ['weeks', Object.keys(schema.weeks)],
      ['week_items', Object.keys(schema.weekItems)],
      ['own_recipes', Object.keys(schema.ownRecipes)],
      ['offers', Object.keys(schema.offers)],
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
  });
});
