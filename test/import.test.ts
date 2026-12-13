import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHousehold, getDb, migrate, withHousehold } from '../lib/db';
import {
  BROWSER_KEY_MAPPING,
  commit,
  preview,
  snapshotFromSource,
  type StorageLike,
} from '../lib/import/browserstate';
import { browserSnapshot } from '../lib/gaffel-state';

const tempDirs: string[] = [];

function freshDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-import-test-'));
  tempDirs.push(dir);
  return path.join(dir, 'test.db');
}

beforeEach(() => {
  process.env.GFAFFEL_DB_PATH = freshDbPath();
  migrate();
});

afterEach(() => {
  try {
    const db = getDb();
    if (db.$client.open) db.close();
  } catch {
    // Already closed via the reopen test.
  }
  delete process.env.GFAFFEL_DB_PATH;
  delete (globalThis as { window?: unknown }).window;
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* ───────── Fixtures: the prototype's browser shapes ───────── */

const NOW_2026 = new Date(2026, 5, 1, 12); // 1 June 2026 (local)

const setupV1 = {
  adults: 2,
  kids: 1,
  kidName: 'Sommer',
  filters: ['Mild krydring'],
  zip: '8600',
  shops: ['Lidl Silkeborg', 'REMA 1000'],
  ai: 'Gemini Flash',
  weekStores: ['lidl'],
  protein: 'ingen præference',
  avoid: [],
  allergens: ['mælk'],
};

const week46 = {
  week: 46,
  weekStatus: 'draft',
  days: ['man', 'tir', 'tor', 'fre'],
  stores: ['lidl', 'rema'],
  offers: { lidl: { live: true, day: '', count: 42 } },
  store: 'lidl',
  pick: { 1: 1, 2: 0, 3: 0, 4: 0 },
  recipe: { man: 'r-blomkaalssuppe' },
  lock: { 1: 'Nanna' },
  kept: { 2: true },
  checked: ['kartofler', 'porrer'],
  extra: [
    {
      id: 'x1',
      name: 'Ekstra havsalt',
      qty: '1 stk',
      dept: 'tørrvarer',
      use: [1],
      tag: '',
      custom: true,
    },
  ],
  news: 'pending',
};

const ownRet1 = {
  id: 'e-123',
  name: 'Min egen gryde',
  cat: 'gryde',
  protein: 'kylling',
  cuisine: 'dansk',
  minutes: 30,
  difficulty: 'let',
  season: ['sommer'],
  servings: 4,
  kid: 'Mild som altid.',
  offers: [],
  base: { lidl: 10, rema: 12, kombi: 9 },
  ing: [{ name: 'Ris', qty: '300 g', lidl: 5, rema: 6 }],
  custom: true,
};

const ownRet2 = { ...ownRet1, id: 'e-124', name: 'Anden egen ret' };

function fullSnapshot(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    'gaffel-setup-v1': JSON.stringify(setupV1),
    'gaffel-aktiv-uge': JSON.stringify(46),
    'gaffel-uge-46-v1': JSON.stringify(week46),
    'gaffel-egne-reter': JSON.stringify([ownRet1, ownRet2]),
    'gaffel-ukendt-v9': '{"bevares":true}',
    'anden-app-noegle': 'ignoreres',
    ...overrides,
  };
}

class FakeStorage implements StorageLike {
  private map: Map<string, string>;
  constructor(init: Record<string, string>) {
    this.map = new Map(Object.entries(init));
  }
  get length(): number {
    return this.map.size;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
}

function scopeFor(name = 'Import-husstanden') {
  const household = createHousehold(name);
  return { household, scope: withHousehold(household.id) };
}

/* ───────── Acceptance #1: documented mapping + aktiv-uge ───────── */

describe('mapping table (acceptance #1)', () => {
  it('documents setup -> setups row and aktiv-uge -> active-week marker in one table constant', () => {
    const setupEntry = BROWSER_KEY_MAPPING.find((e) => e.keyPattern === 'gaffel-setup-v1');
    const activeEntry = BROWSER_KEY_MAPPING.find((e) => e.keyPattern === 'gaffel-aktiv-uge');
    expect(setupEntry?.target).toContain('setups');
    expect(activeEntry?.target).toContain('active-week marker');

    const { scope } = scopeFor();
    const result = commit(scope, fullSnapshot(), { now: NOW_2026 });
    expect(result.errors).toEqual([]);
    expect(result.activeWeek).toEqual({ weekNumber: 46, year: 2026, yearSource: 'current' });

    const setup = scope.setups.get();
    expect(setup?.zip).toBe('8600');
    expect(setup?.kid_name).toBe('Sommer');
    expect(JSON.parse(setup?.allergens ?? '[]')).toEqual(['mælk']);
    expect(JSON.parse(setup?.week_stores ?? 'null')).toEqual(['lidl']);

    const week = scope.weeks.getByYearWeek(2026, 46);
    expect(week?.status).toBe('draft');
    expect(week?.store).toBe('lidl');
  });
});

/* ───────── Acceptance #2: preview writes nothing ───────── */

describe('preview (acceptance #2)', () => {
  it('counts without writing: the database is unchanged after preview()', () => {
    const { scope } = scopeFor();
    const p = preview(fullSnapshot(), { scope, now: NOW_2026 });

    expect(p.counts.setup).toBe(1);
    expect(p.counts.weeks).toBe(1);
    expect(p.counts.ownRecipes).toBe(2);
    expect(p.counts.weekItems).toBe(7); // 4 dish + 2 checked + 1 extra
    expect(p.counts.total).toBe(4);
    expect(p.wouldImport).toBe(4);
    expect(p.existing).toBe(0);
    expect(p.unknownKeys).toEqual(['gaffel-ukendt-v9']);

    expect(scope.setups.get()).toBeNull();
    expect(scope.weeks.list()).toEqual([]);
    expect(scope.weekItems.list()).toEqual([]);
    expect(scope.ownRecipes.list()).toEqual([]);
  });
});

/* ───────── Acceptance #3: idempotent double import ───────── */

describe('double import (acceptance #3)', () => {
  it('second commit() imports 0 and skips everything, with the same row counts', () => {
    const { scope } = scopeFor();
    const first = commit(scope, fullSnapshot(), { now: NOW_2026 });
    expect(first.imported).toBe(4);
    expect(first.skipped).toBe(0);

    const itemsAfterFirst = scope.weekItems.list().length;
    expect(itemsAfterFirst).toBe(7);

    const second = commit(scope, fullSnapshot(), { now: NOW_2026 });
    expect(second.imported).toBe(0);
    expect(second.skipped).toBe(4);

    expect(scope.weeks.list()).toHaveLength(1);
    expect(scope.weekItems.list()).toHaveLength(itemsAfterFirst);
    expect(scope.ownRecipes.list()).toHaveLength(2);
  });
});

/* ───────── Fact #1: year derivation, both paths ───────── */

describe('week year derivation (fact #1)', () => {
  it('uses the ISO year from a dated gaffel-aktiv-uge value', () => {
    const { scope } = scopeFor();
    const snapshot = fullSnapshot({ 'gaffel-aktiv-uge': '2025-W46' });
    const result = commit(scope, snapshot, { now: NOW_2026 });
    expect(result.activeWeek).toEqual({ weekNumber: 46, year: 2025, yearSource: 'aktiv-uge' });
    expect(scope.weeks.getByYearWeek(2025, 46)).not.toBeNull();
    expect(scope.weeks.getByYearWeek(2026, 46)).toBeNull();
  });

  it('derives the ISO year from a calendar date in gaffel-aktiv-uge', () => {
    const { scope } = scopeFor();
    const snapshot = fullSnapshot({ 'gaffel-aktiv-uge': '2025-11-10' });
    const result = commit(scope, snapshot, { now: NOW_2026 });
    expect(result.activeWeek?.year).toBe(2025); // 2025-11-10 is Monday of ISO week 46
    expect(result.activeWeek?.weekNumber).toBe(46);
    expect(scope.weeks.getByYearWeek(2025, 46)).not.toBeNull();
  });

  it('falls back to the current ISO year when aktiv-uge is a bare week number', () => {
    const { scope } = scopeFor();
    const result = commit(scope, fullSnapshot(), { now: NOW_2026 });
    expect(result.activeWeek).toEqual({ weekNumber: 46, year: 2026, yearSource: 'current' });
    expect(scope.weeks.getByYearWeek(2026, 46)).not.toBeNull();
    expect(scope.weeks.getByYearWeek(2025, 46)).toBeNull();
  });
});

/* ───────── Fact #2: week_items slots hit the unique key ───────── */

describe('week_items slot mapping (fact #2)', () => {
  it('dish slots are 1-4, non-dish slots are the ordinal within their kind, and reruns keep the row count', () => {
    const { scope } = scopeFor();
    commit(scope, { 'gaffel-uge-46-v1': JSON.stringify(week46) }, { now: NOW_2026 });
    const week = scope.weeks.getByYearWeek(2026, 46);
    expect(week).not.toBeNull();

    const items = scope.weekItems.list(week!.id);
    const dish = items.filter((i) => i.kind === 'dish');
    const checked = items.filter((i) => i.kind === 'item');
    const extra = items.filter((i) => i.kind === 'extra');

    expect(dish.map((i) => i.slot).sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
    expect(checked.map((i) => i.slot).sort((a, b) => a - b)).toEqual([0, 1]);
    expect(extra.map((i) => i.slot)).toEqual([0]);
    expect(checked.map((i) => i.item_id)).toEqual(['kartofler', 'porrer']);
    expect(JSON.parse(extra[0].payload).name).toBe('Ekstra havsalt');

    // Every (kind, slot) pair is unique — the unique key the db enforces.
    const pairs = items.map((i) => `${i.kind}:${i.slot}`);
    expect(new Set(pairs).size).toBe(pairs.length);

    const countBefore = items.length;
    commit(scope, { 'gaffel-uge-46-v1': JSON.stringify(week46) }, { now: NOW_2026 });
    expect(scope.weekItems.list(week!.id)).toHaveLength(countBefore);
  });
});

/* ───────── Fact #3: own recipes source_id ───────── */

describe('own recipes source_id (fact #3)', () => {
  it('derives a stable source_id from the browser key so re-import finds the same row', () => {
    const { scope } = scopeFor();
    commit(scope, fullSnapshot(), { now: NOW_2026 });
    const recipes = scope.ownRecipes.list();
    expect(recipes.map((r) => r.source_id).sort()).toEqual([
      'gaffel-egne-reter:e-123',
      'gaffel-egne-reter:e-124',
    ]);

    // Same names under a changed title, imported again with overwrite:
    // same rows (same ids), updated in place — no duplicates.
    const idsBefore = recipes.map((r) => r.id).sort();
    const renamed = JSON.stringify([{ ...ownRet1, name: 'Omnavngivet gryde' }]);
    const second = commit(
      scope,
      { 'gaffel-egne-reter': renamed },
      { now: NOW_2026, overwrite: true },
    );
    expect(second.imported).toBe(1);
    const after = scope.ownRecipes.list();
    expect(after).toHaveLength(2);
    expect(after.map((r) => r.id).sort()).toEqual(idsBefore);
    expect(after.find((r) => r.source_id === 'gaffel-egne-reter:e-123')?.name).toBe(
      'Omnavngivet gryde',
    );
  });
});

/* ───────── Acceptance #4: malformed JSON per key ───────── */

describe('malformed records (acceptance #4)', () => {
  it('gives an explainable error per broken key and imports the rest', () => {
    const { scope } = scopeFor();
    // A valid second week, so one week still imports.
    const snapshot = fullSnapshot({
      'gaffel-setup-v1': '{det er ikke json',
      'gaffel-uge-47-v1': JSON.stringify({ ...week46, week: 47 }),
    });

    const result = commit(scope, snapshot, { now: NOW_2026 });
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].key).toBe('gaffel-setup-v1');
    expect(result.errors[0].message).toContain('gaffel-setup-v1');

    expect(scope.setups.get()).toBeNull();
    expect(scope.weeks.getByYearWeek(2026, 46)).not.toBeNull();
    expect(scope.weeks.getByYearWeek(2026, 47)).not.toBeNull();
    expect(scope.ownRecipes.list()).toHaveLength(2);
  });

  it('skips a broken own-recipe entry and imports the valid ones', () => {
    const { scope } = scopeFor();
    const snapshot = {
      'gaffel-egne-reter': JSON.stringify([ownRet1, { id: 'e-x' }, ownRet2]),
    };
    const result = commit(scope, snapshot, { now: NOW_2026 });
    expect(result.imported).toBe(2);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].key).toBe('gaffel-egne-reter');
    expect(scope.ownRecipes.list()).toHaveLength(2);
  });

  it('reports an unreadable active week and still imports with the current year', () => {
    const { scope } = scopeFor();
    const snapshot = fullSnapshot({ 'gaffel-aktiv-uge': 'nonsens' });
    const result = commit(scope, snapshot, { now: NOW_2026 });
    expect(result.errors.some((e) => e.key === 'gaffel-aktiv-uge')).toBe(true);
    expect(result.activeWeek).toBeNull();
    expect(scope.weeks.getByYearWeek(2026, 46)).not.toBeNull();
  });
});

/* ───────── Acceptance #5: cancellation + no overwrite without choice ───────── */

describe('cancellation and conflicts (acceptance #5)', () => {
  it('cancelling (preview without commit) writes nothing', () => {
    const { scope } = scopeFor();
    preview(fullSnapshot(), { scope, now: NOW_2026 });
    // User presses Annuller: commit() is simply never called.
    expect(scope.setups.get()).toBeNull();
    expect(scope.weeks.list()).toEqual([]);
    expect(scope.ownRecipes.list()).toEqual([]);
  });

  it('does not overwrite existing rows without overwrite: true, and does with it', () => {
    const { scope } = scopeFor();
    commit(scope, fullSnapshot(), { now: NOW_2026 });

    const changed = fullSnapshot({
      'gaffel-setup-v1': JSON.stringify({ ...setupV1, zip: '8000' }),
      'gaffel-uge-46-v1': JSON.stringify({
        ...week46,
        store: 'rema',
        checked: ['kartofler'],
        extra: [],
      }),
    });

    const refused = commit(scope, changed, { now: NOW_2026 });
    expect(refused.imported).toBe(0);
    expect(refused.skipped).toBeGreaterThan(0);
    expect(refused.conflicts).toContain('gaffel-setup-v1');
    expect(scope.setups.get()?.zip).toBe('8600');
    expect(scope.weeks.getByYearWeek(2026, 46)?.store).toBe('lidl');

    const allowed = commit(scope, changed, { now: NOW_2026, overwrite: true });
    expect(allowed.imported).toBeGreaterThan(0);
    expect(scope.setups.get()?.zip).toBe('8000');
    expect(scope.weeks.getByYearWeek(2026, 46)?.store).toBe('rema');

    // Overwrite syncs the week's lines: 4 dish + 1 checked + 0 extra.
    const week = scope.weeks.getByYearWeek(2026, 46)!;
    expect(scope.weekItems.list(week.id)).toHaveLength(5);
  });
});

/* ───────── Acceptance #6: unknown keys preserved ───────── */

describe('unknown keys (acceptance #6)', () => {
  it('preserves unknown gaffel-* keys in storage untouched and reports them', () => {
    const { scope } = scopeFor();
    const storage = new FakeStorage(fullSnapshot());

    const result = commit(scope, storage, { now: NOW_2026 });

    expect(result.unknownKeys).toEqual(['gaffel-ukendt-v9']);
    expect(storage.getItem('gaffel-ukendt-v9')).toBe('{"bevares":true}');
    // Known keys are not deleted from the browser either.
    expect(storage.getItem('gaffel-setup-v1')).toBe(JSON.stringify(setupV1));
    expect(storage.length).toBe(6);
    expect(result.imported).toBe(4);
  });

  it('snapshotFromSource reads a Storage-like source and ignores non-gaffel keys', () => {
    const storage = new FakeStorage(fullSnapshot());
    const snap = snapshotFromSource(storage);
    expect(snap['gaffel-aktiv-uge']).toBe('46');
    expect(snap['anden-app-noegle']).toBeUndefined();
    expect(Object.keys(snap)).toHaveLength(5);
  });
});

/* ───────── browserSnapshot() in lib/gaffel-state.ts ───────── */

describe('browserSnapshot', () => {
  it('returns only raw gaffel-* keys from localStorage', () => {
    const backing = new Map([
      ['gaffel-setup-v1', '{"zip":"8600"}'],
      ['gaffel-aktiv-uge', '46'],
      ['gaffel-coach-edits-v1', '{}'],
      ['other-app', 'x'],
    ]);
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        get length() {
          return backing.size;
        },
        key: (i: number) => [...backing.keys()][i] ?? null,
        getItem: (k: string) => backing.get(k) ?? null,
      },
    };
    expect(browserSnapshot()).toEqual({
      'gaffel-setup-v1': '{"zip":"8600"}',
      'gaffel-aktiv-uge': '46',
      'gaffel-coach-edits-v1': '{}',
    });
  });

  it('returns an empty object when storage is inaccessible', () => {
    (globalThis as { window?: unknown }).window = {
      get localStorage(): never {
        throw new Error('blocked');
      },
    };
    expect(browserSnapshot()).toEqual({});
  });

  it('returns an empty object without a window (server / Node)', () => {
    delete (globalThis as { window?: unknown }).window;
    expect(browserSnapshot()).toEqual({});
  });
});

/* ───────── Restart: data survives a reopen ───────── */

describe('persistence across restart', () => {
  it('shows the imported data after the database is closed and reopened', () => {
    const { household, scope } = scopeFor('Genstarts-husstanden');
    commit(scope, fullSnapshot(), { now: NOW_2026 });

    getDb().close();
    const reopened = withHousehold(household.id);
    expect(reopened.setups.get()?.zip).toBe('8600');
    expect(reopened.weeks.getByYearWeek(2026, 46)?.status).toBe('draft');
    expect(reopened.ownRecipes.list()).toHaveLength(2);
    expect(reopened.weekItems.list()).toHaveLength(7);
  });
});
