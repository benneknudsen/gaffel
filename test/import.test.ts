import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeOffer } from '../app/tilbud/actions';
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

/* Seed a pre-#25 legacy week row with a blob in the dead weeks.offers
   column (weeks.create strips `offers` now, #25 round 9 fund 4), so the
   backfill fixtures read exactly what a pre-offers-table database holds. */
function seedLegacyWeek(
  householdId: string,
  year: number,
  weekNumber: number,
  offersBlob: string,
): void {
  const stamp = new Date().toISOString();
  getDb()
    .$client.prepare(
      `INSERT INTO weeks (id, household_id, year, week_number, status, days,
         stores, store, news, offers, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'new', '[]', '[]', 'lidl', '', ?, ?, ?)`,
    )
    .run(randomUUID(), householdId, year, weekNumber, offersBlob, stamp, stamp);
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

  it('criterion 3 (#48 round 4): browserSnapshot follows the namespacing rule — with an id only that household’s namespaced keys (stripped to gaffel- names), without an id only the legacy keys, and no marker in either', () => {
    const backing = new Map([
      ['gaffel-uge-45-v1', '{"husstand":"A"}'],
      ['gaffel-aktiv-uge', '45'],
      ['gaffel-egne-reter', '[{"id":"a-ret"}]'],
      ['gaffel-setup-v1', '{"zip":"8600"}'],
      ['gaffel-B-uge-46-v1', '{"husstand":"B"}'],
      ['gaffel-B-aktiv-uge', '46'],
      ['gaffel-B-egne-reter', '[{"id":"b-ret"}]'],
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

    const forB = browserSnapshot('B');
    expect(forB).toEqual({
      'gaffel-uge-46-v1': '{"husstand":"B"}',
      'gaffel-aktiv-uge': '46',
      'gaffel-egne-reter': '[{"id":"b-ret"}]',
    });
    expect(Object.values(forB).some((v) => v.includes('"A"'))).toBe(false);
    expect(forB['gaffel-husstand-ejer']).toBeUndefined();

    /* A named household never snapshot-reads legacy keys: A has only
       legacy keys in this storage, so its scoped snapshot is empty. */
    expect(browserSnapshot('A')).toEqual({});

    const legacyOnly = browserSnapshot(null);
    expect(legacyOnly).toEqual({
      'gaffel-uge-45-v1': '{"husstand":"A"}',
      'gaffel-aktiv-uge': '45',
      'gaffel-egne-reter': '[{"id":"a-ret"}]',
      'gaffel-setup-v1': '{"zip":"8600"}',
    });
    expect(Object.values(legacyOnly).some((v) => v.includes('"B"'))).toBe(false);
    expect(legacyOnly['gaffel-husstand-ejer']).toBeUndefined();
    expect(browserSnapshot()).toEqual(legacyOnly);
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

/* ───────── Round 9, fund 5: snapshot offers land in the offers table ───────── */

describe('browser import maps week offers to offers rows, never weeks.offers (fund 5)', () => {
  const offerKylling = {
    store: 'lidl',
    itemKey: 'kylling',
    label: 'Hel kylling',
    priceOre: 2995,
    validFrom: '2026-12-14',
    validTo: '2026-12-20',
    importedAt: '2026-12-13T09:00:00.000Z',
    source: 'json',
    sourceId: 'browser-kylling',
    provenance: 'user-imported',
    note: 'bevar mig',
  };
  const offerTofu = {
    ...offerKylling,
    itemKey: 'tofu',
    label: 'Tofu',
    priceOre: 1295,
    sourceId: 'browser-tofu',
    note: undefined,
  };

  function snapshotWithOffers(items: unknown[]): Record<string, string> {
    return {
      'gaffel-aktiv-uge': JSON.stringify(46),
      'gaffel-uge-46-v1': JSON.stringify({
        ...week46,
        offers: { lidl: { live: true, day: '', count: items.length, items } },
      }),
    };
  }

  it('imports the offers into the offers table, leaves weeks.offers at its default, and reports the counts', () => {
    const { scope } = scopeFor('Browser-tilbud-husstanden');
    const snapshot = snapshotWithOffers([offerKylling, offerTofu]);

    const p = preview(snapshot, { scope, now: NOW_2026 });
    expect(p.counts.offers).toBe(2);
    expect(scope.offers.list()).toEqual([]); // preview wrote nothing

    const result = commit(scope, snapshot, { now: NOW_2026 });
    expect(result.errors).toEqual([]);
    expect(result.offersImported).toBe(2);
    expect(result.offersSkipped).toBe(0);

    const rows = scope.offers.list();
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ store: 'lidl', item_key: 'kylling', price_ore: 2995 }),
        expect.objectContaining({ store: 'lidl', item_key: 'tofu', price_ore: 1295 }),
      ]),
    );
    expect(JSON.parse(rows.find((r) => r.item_key === 'kylling')?.raw_json ?? '{}').note).toBe(
      'bevar mig',
    );

    /* weeks.offers was never written by the import. */
    const week = scope.weeks.getByYearWeek(2026, 46);
    expect(week).not.toBeNull();
    expect(week?.offers).toBe('{}');

    /* A second commit without overwrite skips the week and its offers. */
    const second = commit(scope, snapshot, { now: NOW_2026 });
    expect(second.imported).toBe(0);
    expect(second.offersImported).toBe(0);
    expect(second.offersSkipped).toBe(2);
    expect(scope.offers.list()).toHaveLength(2);
  });

  it('a price-invalid offer is preserved as a NULL-price row, exactly like the backfill (fund 5)', () => {
    const { scope } = scopeFor('Browser-prisugyldig-tilbud-husstand');
    const invalidTofu = { ...offerTofu, priceOre: 0 };
    const result = commit(scope, snapshotWithOffers([offerKylling, invalidTofu]), {
      now: NOW_2026,
    });

    expect(result.offersImported).toBe(2);
    expect(result.offersSkipped).toBe(0);
    expect(result.errors).toEqual([]);
    const rows = scope.offers.list();
    expect(rows.map((r) => r.item_key).sort()).toEqual(['kylling', 'tofu']);
    expect(rows.find((r) => r.item_key === 'tofu')?.price_ore).toBeNull();
    expect(JSON.parse(rows.find((r) => r.item_key === 'tofu')?.raw_json ?? '{}').priceOre).toBe(0);
    expect(scope.weeks.getByYearWeek(2026, 46)).not.toBeNull();
  });

  it('an offer with no preservable row is skipped and reported; the valid rest and the week still import', () => {
    const { scope } = scopeFor('Browser-ugyldig-tilbud-husstand');
    const unknownStore = { ...offerTofu, store: 'spar' };
    const result = commit(scope, snapshotWithOffers([offerKylling, unknownStore]), {
      now: NOW_2026,
    });

    expect(result.offersImported).toBe(1);
    expect(result.offersSkipped).toBe(1);
    expect(result.errors.some((e) => e.key === 'gaffel-uge-46-v1')).toBe(true);
    expect(scope.offers.list().map((r) => r.item_key)).toEqual(['kylling']);
    expect(scope.weeks.getByYearWeek(2026, 46)).not.toBeNull();
  });

  it('overwriting an existing week leaves its weeks.offers blob byte-identical', () => {
    const { scope } = scopeFor('Browser-overskriv-husstand');
    const originalBlob = JSON.stringify({ lidl: { live: true, day: 'man', count: 42 } });
    seedLegacyWeek(scope.householdId, 2026, 46, originalBlob);

    const result = commit(scope, snapshotWithOffers([offerKylling]), {
      now: NOW_2026,
      overwrite: true,
    });

    expect(result.offersImported).toBe(1);
    expect(scope.offers.list()).toHaveLength(1);
    expect(scope.weeks.getByYearWeek(2026, 46)?.offers).toBe(originalBlob);
  });
});

/* ───────── Round 3, fund 5: the two import paths give identical rows ───────── */

describe('browser import and migrate() backfill give identical offer rows (fund 5)', () => {
  it('the same snapshot through /import commit() and through migrate() backfill yields the same rows', () => {
    const validWithNote = {
      store: 'lidl',
      itemKey: 'kylling',
      label: 'Hel kylling',
      priceOre: 2995,
      validFrom: '2026-12-14',
      validTo: '2026-12-20',
      importedAt: '2026-12-13T09:00:00.000Z',
      source: 'json',
      sourceId: 'ens-kylling',
      provenance: 'user-imported',
      note: 'bevar mig',
    };
    const priceZero = {
      ...validWithNote,
      itemKey: 'tofu',
      label: 'Tofu',
      priceOre: 0,
      sourceId: 'ens-tofu',
      note: undefined,
    };
    const items = [validWithNote, priceZero];
    const weekOffers = { lidl: { live: true, day: '', count: items.length, items } };

    /* Path 1: the one-time backfill through migrate(). */
    const backfillSide = scopeFor('Ens-backfill-husstand');
    seedLegacyWeek(backfillSide.scope.householdId, 2026, 46, JSON.stringify(weekOffers));
    getDb()
      .$client.prepare("DELETE FROM _migrations WHERE version = 'backfill-offers-v1'")
      .run();
    const migrated = migrate();
    expect(migrated.backfill).toMatchObject({ inserted: 2, skipped: 0, households: 1 });
    const backfillRows = backfillSide.scope.offers.list();

    /* Path 2: the browser-state import (the /import route's commit). */
    const browserSide = scopeFor('Ens-browser-husstand');
    const snapshot = {
      'gaffel-aktiv-uge': JSON.stringify(46),
      'gaffel-uge-46-v1': JSON.stringify({ ...week46, offers: weekOffers }),
    };
    const committed = commit(browserSide.scope, snapshot, { now: NOW_2026 });
    expect(committed.offersImported).toBe(2);
    expect(committed.offersSkipped).toBe(0);
    const browserRows = browserSide.scope.offers.list();

    /* Identical business columns; only id, household and the run's own
       timestamps may differ. raw_json is compared parsed. */
    const strip = (rows: typeof backfillRows) =>
      rows
        .map(({ id: _id, household_id: _householdId, created_at: _created, updated_at: _updated, raw_json, ...rest }) => ({
          ...rest,
          raw_json: raw_json ? (JSON.parse(raw_json) as Record<string, unknown>) : null,
        }))
        .sort((x, y) => x.item_key.localeCompare(y.item_key));

    expect(backfillRows).toHaveLength(2);
    expect(strip(browserRows)).toEqual(strip(backfillRows));
    /* The price-0 post survived on both paths as a NULL-price row. */
    expect(strip(browserRows).find((r) => r.item_key === 'tofu')?.price_ore).toBeNull();
  });
});

/* ───────── Round 4, funds 1+2: tombstones applied, weeks replayed in (year, week) order ───────── */

describe('browser import applies tombstones and replays weeks in (year, week) order (funds 1+2)', () => {
  const baseOffer = {
    store: 'lidl',
    itemKey: 'kylling',
    label: 'Hel kylling',
    priceOre: 3995,
    validFrom: '2026-12-14',
    validTo: '2026-12-20',
    importedAt: '2026-12-13T09:00:00.000Z',
    source: 'json',
    sourceId: 'r4-kylling',
    provenance: 'user-imported',
  };

  it('applies removedIdentities and deleted:true posts before the week posts: a deleted offer does not resurrect through /import', () => {
    const { scope } = scopeFor('Browser-tombstone-husstand');
    const tofu = { ...baseOffer, itemKey: 'tofu', label: 'Tofu', priceOre: 1295, sourceId: 'r4-tofu' };
    const snapshot = {
      'gaffel-aktiv-uge': JSON.stringify(49),
      'gaffel-uge-49-v1': JSON.stringify({
        ...week46,
        week: 49,
        offers: { lidl: { live: true, day: '', count: 2, items: [baseOffer, tofu] } },
      }),
      'gaffel-uge-50-v1': JSON.stringify({
        ...week46,
        week: 50,
        offers: {
          lidl: {
            live: false,
            day: '',
            count: 0,
            items: [{ ...tofu, deleted: true }],
            removedIdentities: ['lidl|kylling|2026-12-14|2026-12-20'],
          },
        },
      }),
    };

    const result = commit(scope, snapshot, { now: NOW_2026 });
    expect(result.errors).toEqual([]);
    /* Week-49 posts landed (then were tombstoned in week 50). */
    expect(result.offersImported).toBe(2);
    expect(result.offersRemoved).toBe(2);
    expect(result.offersSkipped).toBe(0);
    expect(scope.offers.list()).toEqual([]);
  });

  it('/import and migrate() give identical rows for a snapshot with a tombstone and week order 5 → 10', () => {
    const kyllingW5 = { ...baseOffer, sourceId: 'r4-ord-kylling-w5' };
    const tofuW5 = {
      ...baseOffer,
      itemKey: 'tofu',
      label: 'Tofu',
      priceOre: 1995,
      sourceId: 'r4-ord-tofu-w5',
    };
    const tofuW10 = {
      ...tofuW5,
      priceOre: 1295,
      label: 'Tofu, rettet pris',
      sourceId: 'r4-ord-tofu-w10',
      importedAt: '2026-12-14T09:00:00.000Z',
    };
    const blob5 = { lidl: { live: true, day: '', count: 2, items: [kyllingW5, tofuW5] } };
    const blob10 = {
      lidl: {
        live: true,
        day: '',
        count: 1,
        items: [tofuW10],
        removedIdentities: ['lidl|kylling|2026-12-14|2026-12-20'],
      },
    };

    /* Path 1: the one-time backfill through migrate(). */
    const backfillSide = scopeFor('Ordensfoelge-backfill-husstand');
    seedLegacyWeek(backfillSide.scope.householdId, 2026, 5, JSON.stringify(blob5));
    seedLegacyWeek(backfillSide.scope.householdId, 2026, 10, JSON.stringify(blob10));
    getDb()
      .$client.prepare("DELETE FROM _migrations WHERE version = 'backfill-offers-v1'")
      .run();
    const migrated = migrate();
    expect(migrated.backfill).toMatchObject({ inserted: 1, updated: 1, skipped: 0, households: 1 });
    const backfillRows = backfillSide.scope.offers.list();

    /* Path 2: the browser-state import (the /import route's commit).
       Lexicographic key order would replay week 10 before week 5 and
       leave tofu at the week-5 price (1995); (year, week) order leaves
       the week-10 price (1295), like the backfill. */
    const browserSide = scopeFor('Ordensfoelge-browser-husstand');
    const snapshot = {
      'gaffel-aktiv-uge': JSON.stringify(5),
      'gaffel-uge-5-v1': JSON.stringify({ ...week46, week: 5, offers: blob5 }),
      'gaffel-uge-10-v1': JSON.stringify({ ...week46, week: 10, offers: blob10 }),
    };
    const committed = commit(browserSide.scope, snapshot, { now: NOW_2026 });
    expect(committed.errors).toEqual([]);
    expect(committed.offersImported).toBe(3);
    expect(committed.offersRemoved).toBe(1);
    expect(committed.offersSkipped).toBe(0);
    const browserRows = browserSide.scope.offers.list();

    const strip = (rows: typeof backfillRows) =>
      rows
        .map(({ id: _id, household_id: _householdId, created_at: _created, updated_at: _updated, raw_json, ...rest }) => ({
          ...rest,
          raw_json: raw_json ? (JSON.parse(raw_json) as Record<string, unknown>) : null,
        }))
        .sort((x, y) => x.item_key.localeCompare(y.item_key));

    expect(backfillRows).toHaveLength(1);
    expect(strip(browserRows)).toEqual(strip(backfillRows));
    /* Kylling was tombstoned in week 10 on both paths; tofu carries the
       week-10 correction on both paths. */
    expect(strip(browserRows)[0]).toMatchObject({
      item_key: 'tofu',
      price_ore: 1295,
      label: 'Tofu, rettet pris',
    });
  });
});

/* ───────── Round 5: week conflicts, own rows, malformed tombstones, `|` ───────── */

describe('round 5, fund 1: a week conflict never skips the week offers/tombstones', () => {
  const post = {
    store: 'lidl',
    itemKey: 'kylling',
    label: 'Hel kylling',
    priceOre: 3995,
    validFrom: '2026-12-14',
    validTo: '2026-12-20',
    importedAt: '2026-12-13T09:00:00.000Z',
    source: 'json',
    sourceId: 'r5-kylling',
    provenance: 'user-imported',
  };
  const identity = 'lidl|kylling|2026-12-14|2026-12-20';

  function weekRecord(week: number, offers: unknown): Record<string, string> {
    return {
      [`gaffel-uge-${week}-v1`]: JSON.stringify({ ...week46, week, offers }),
    };
  }

  it('the measured sequence: week 50 tombstone-only, week row created another way, then week 49 post + week 50 tombstone leaves 0 rows', () => {
    const { scope } = scopeFor('R5-uge-konflikt-husstand');
    const tombstoneWeek = {
      lidl: { live: false, day: '', count: 0, items: [], removedIdentities: [identity] },
    };
    /* Import week 50 (tombstone only), then recreate its week row the other
       way (as app/opskrifter/actions.ts does for the current week). */
    commit(scope, weekRecord(50, tombstoneWeek), { now: NOW_2026 });
    const w50 = scope.weeks.getByYearWeek(2026, 50)!;
    scope.weeks.remove(w50.id);
    scope.weeks.create({ year: 2026, week_number: 50 });

    const result = commit(
      scope,
      {
        ...weekRecord(49, { lidl: { live: true, day: '', count: 1, items: [post] } }),
        ...weekRecord(50, tombstoneWeek),
      },
      { now: NOW_2026 },
    );
    expect(result.errors).toEqual([]);
    expect(scope.offers.list()).toEqual([]);
  });

  it('an offer in a week that already exists is imported (only the week row/week_items are skipped)', () => {
    const { scope } = scopeFor('R5-eksisterende-uge-husstand');
    scope.weeks.create({ year: 2026, week_number: 46, store: 'netto' });
    const result = commit(
      scope,
      weekRecord(46, { lidl: { live: true, day: '', count: 1, items: [post] } }),
      { now: NOW_2026 },
    );
    expect(result.conflicts).toContain('gaffel-uge-46-v1');
    expect(result.offersImported).toBe(1);
    expect(scope.offers.list()).toHaveLength(1);
    /* The existing week row itself was not overwritten. */
    expect(scope.weeks.getByYearWeek(2026, 46)?.store).toBe('netto');
  });
});

describe('round 5, fund 2: /import never deletes or degrades the household own rows', () => {
  const identity = { store: 'lidl', item_key: 'kylling', valid_from: '2026-12-14', valid_to: '2026-12-20' };
  function manualRow(scope: ReturnType<typeof scopeFor>['scope']) {
    return scope.offers.upsert({
      ...identity,
      label: 'Min egen kylling',
      price_ore: 1995,
      imported_at: '2026-12-13T09:00:00.000Z',
      source: 'manual',
      source_id: 'manual:r5',
      provenance: 'user-entered',
      raw_json: null,
    });
  }
  const snapshotOffer = (priceOre: number) => ({
    store: 'lidl',
    itemKey: 'kylling',
    label: 'Hel kylling',
    priceOre,
    validFrom: '2026-12-14',
    validTo: '2026-12-20',
    importedAt: '2026-12-13T09:00:00.000Z',
    source: 'json',
    sourceId: 'r5-snapshot-kylling',
    provenance: 'user-imported',
  });

  it('manual row + snapshot with tombstone: the row survives', () => {
    const { scope } = scopeFor('R5-manuel-tombstone-husstand');
    manualRow(scope);
    const result = commit(
      scope,
      {
        'gaffel-uge-50-v1': JSON.stringify({
          ...week46,
          week: 50,
          offers: {
            lidl: {
              live: false,
              day: '',
              count: 0,
              items: [],
              removedIdentities: ['lidl|kylling|2026-12-14|2026-12-20'],
            },
          },
        }),
      },
      { now: NOW_2026 },
    );
    expect(result.offersRemoved).toBe(0);
    expect(result.offersSkipped).toBeGreaterThan(0);
    const rows = scope.offers.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ price_ore: 1995, provenance: 'user-entered' });
  });

  it('manual row + snapshot with another price: user-entered, price and label preserved', () => {
    const { scope } = scopeFor('R5-manuel-pris-husstand');
    manualRow(scope);
    const result = commit(
      scope,
      {
        'gaffel-uge-49-v1': JSON.stringify({
          ...week46,
          week: 49,
          offers: { lidl: { live: true, day: '', count: 1, items: [snapshotOffer(5995)] } },
        }),
      },
      { now: NOW_2026 },
    );
    expect(result.offersImported).toBe(0);
    expect(result.offersSkipped).toBe(1);
    const rows = scope.offers.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      price_ore: 1995,
      label: 'Min egen kylling',
      source: 'manual',
      provenance: 'user-entered',
    });
  });
});

describe('round 5, fund 3: malformed tombstones are counted and reported, never silent', () => {
  it('non-string, empty, whitespace-only and identity-less tombstones count as skipped with the raw value in the errors', () => {
    const { scope } = scopeFor('R5-malformerede-tombstones-husstand');
    const valid = {
      store: 'lidl',
      itemKey: 'tofu',
      label: 'Tofu',
      priceOre: 1295,
      validFrom: '2026-12-14',
      validTo: '2026-12-20',
      importedAt: '2026-12-13T09:00:00.000Z',
      source: 'json',
      sourceId: 'r5-tofu',
      provenance: 'user-imported',
    };
    const result = commit(
      scope,
      {
        'gaffel-uge-46-v1': JSON.stringify({
          ...week46,
          offers: {
            lidl: {
              live: true,
              day: '',
              count: 2,
              items: [valid, { deleted: true }],
              removedIdentities: ['', 42, '   '],
            },
          },
        }),
      },
      { now: NOW_2026 },
    );
    /* 3 malformed removedIdentities entries + 1 identity-less deleted post. */
    expect(result.offersSkipped).toBe(4);
    expect(result.offersRemoved).toBe(0);
    expect(result.offersImported).toBe(1);
    const messages = result.errors.map((e) => e.message).join('\n');
    expect(messages).toContain('42');
    expect(messages).toContain('""');
    expect(scope.offers.list().map((r) => r.item_key)).toEqual(['tofu']);
  });
});

describe('round 5, fund 4: an itemKey containing | can be tombstoned', () => {
  it('post kylling|stor in week 5 is removed by its tombstone in week 10', () => {
    const { scope } = scopeFor('R5-pipe-husstand');
    const post = {
      store: 'lidl',
      itemKey: 'kylling|stor',
      label: 'Stor kylling',
      priceOre: 4995,
      validFrom: '2026-12-14',
      validTo: '2026-12-20',
      importedAt: '2026-12-13T09:00:00.000Z',
      source: 'json',
      sourceId: 'r5-pipe-kylling',
      provenance: 'user-imported',
    };
    const result = commit(
      scope,
      {
        'gaffel-uge-5-v1': JSON.stringify({
          ...week46,
          week: 5,
          offers: { lidl: { live: true, day: '', count: 1, items: [post] } },
        }),
        'gaffel-uge-10-v1': JSON.stringify({
          ...week46,
          week: 10,
          offers: {
            lidl: {
              live: false,
              day: '',
              count: 0,
              items: [],
              removedIdentities: ['lidl|kylling|stor|2026-12-14|2026-12-20'],
            },
          },
        }),
      },
      { now: NOW_2026 },
    );
    expect(result.errors).toEqual([]);
    expect(result.offersRemoved).toBe(1);
    expect(scope.offers.list()).toEqual([]);
  });
});

/* ───────── Round 5 disclosure: /import and backfill give identical rows ───────── */

describe('round 5: /import and backfill give identical rows in three scenarios', () => {
  const post = {
    store: 'lidl',
    itemKey: 'kylling',
    label: 'Hel kylling',
    priceOre: 3995,
    validFrom: '2026-12-14',
    validTo: '2026-12-20',
    importedAt: '2026-12-13T09:00:00.000Z',
    source: 'json',
    sourceId: 'r5-ens-kylling',
    provenance: 'user-imported',
    note: 'bevar mig',
  };
  const blob = JSON.stringify({ lidl: { live: true, day: '', count: 1, items: [post] } });
  const tombstoneBlob = JSON.stringify({
    lidl: {
      live: false,
      day: '',
      count: 0,
      items: [],
      removedIdentities: ['lidl|kylling|2026-12-14|2026-12-20'],
    },
  });
  const strip = (rows: ReturnType<ReturnType<typeof scopeFor>['scope']['offers']['list']>) =>
    rows
      .map(({ id: _id, household_id: _h, created_at: _c, updated_at: _u, raw_json, ...rest }) => ({
        ...rest,
        raw_json: raw_json ? (JSON.parse(raw_json) as Record<string, unknown>) : null,
      }))
      .sort((x, y) => x.item_key.localeCompare(y.item_key));
  const resetMarker = () =>
    getDb().$client.prepare("DELETE FROM _migrations WHERE version = 'backfill-offers-v1'").run();
  const snapshotFor = (week: number, offers: unknown) => ({
    [`gaffel-uge-${week}-v1`]: JSON.stringify({ ...week46, week, offers: JSON.parse(JSON.stringify(offers)) }),
  });

  it('fresh database: same rows', () => {
    const a = scopeFor('R5-ens-frisk-backfill');
    seedLegacyWeek(a.scope.householdId, 2026, 46, blob);
    resetMarker();
    migrate();
    const b = scopeFor('R5-ens-frisk-browser');
    commit(b.scope, snapshotFor(46, JSON.parse(blob)), { now: NOW_2026 });
    expect(strip(b.scope.offers.list())).toEqual(strip(a.scope.offers.list()));
    expect(b.scope.offers.list()).toHaveLength(1);
  });

  it('week already exists: same rows', () => {
    const a = scopeFor('R5-ens-uge-backfill');
    seedLegacyWeek(a.scope.householdId, 2026, 46, blob);
    resetMarker();
    migrate();
    const b = scopeFor('R5-ens-uge-browser');
    b.scope.weeks.create({ year: 2026, week_number: 46 });
    const result = commit(b.scope, snapshotFor(46, JSON.parse(blob)), { now: NOW_2026 });
    expect(result.offersImported).toBe(1);
    expect(strip(b.scope.offers.list())).toEqual(strip(a.scope.offers.list()));
  });

  it('manual row + snapshot with tombstone: same rows (the manual row)', () => {
    const manual = {
      store: 'lidl',
      item_key: 'kylling',
      label: 'Min egen kylling',
      price_ore: 1995,
      valid_from: '2026-12-14',
      valid_to: '2026-12-20',
      imported_at: '2026-12-13T09:00:00.000Z',
      source: 'manual',
      source_id: 'manual:r5-ens',
      provenance: 'user-entered',
      raw_json: null,
    } as const;
    const a = scopeFor('R5-ens-manuel-backfill');
    a.scope.offers.upsert({ ...manual });
    seedLegacyWeek(a.scope.householdId, 2026, 50, tombstoneBlob);
    resetMarker();
    migrate();
    const b = scopeFor('R5-ens-manuel-browser');
    b.scope.offers.upsert({ ...manual });
    commit(b.scope, snapshotFor(50, JSON.parse(tombstoneBlob)), { now: NOW_2026 });
    expect(strip(b.scope.offers.list())).toEqual(strip(a.scope.offers.list()));
    expect(b.scope.offers.list()).toHaveLength(1);
    expect(b.scope.offers.list()[0].provenance).toBe('user-entered');
  });
});

/* ───────── Round 6, funds 1+2: week errors never drop offers/tombstones; offersRemoved counts actual removals ───────── */

describe('round 6, fund 1: a week-field error fails only the week row, never its offers/tombstones', () => {
  const post = {
    store: 'lidl',
    itemKey: 'kylling',
    label: 'Hel kylling',
    priceOre: 3995,
    validFrom: '2026-12-14',
    validTo: '2026-12-20',
    importedAt: '2026-12-13T09:00:00.000Z',
    source: 'json',
    sourceId: 'r6-kylling',
    provenance: 'user-imported',
  };
  const identity = 'lidl|kylling|2026-12-14|2026-12-20';
  const tombstoneBucket = {
    lidl: { live: false, day: '', count: 0, items: [], removedIdentities: [identity] },
  };

  it('the measured sequence: one snapshot replaying w49 post (1 row) then w50 with checked:[1,2] + tombstone leaves 0 rows and reports the week error alongside', () => {
    const { scope } = scopeFor('R6-uge-fejl-tombstone-husstand');
    /* One snapshot, replayed in (year, week) order: the week-49 post lands
       (1 row), then week 50's tombstone must remove it even though week
       50's own row fails on checked:[1,2]. (A tombstone in a later,
       separate commit against a pre-existing row stays skipped per the
       approved round-5 guard.) */
    const snapshot = {
      'gaffel-uge-49-v1': JSON.stringify({
        ...week46,
        week: 49,
        offers: { lidl: { live: true, day: '', count: 1, items: [post] } },
      }),
      'gaffel-uge-50-v1': JSON.stringify({
        ...week46,
        week: 50,
        checked: [1, 2],
        offers: tombstoneBucket,
      }),
    };
    /* Preview reports the week error alongside, counts only the valid
       week row, and still counts the week-49 offer. */
    const p = preview(snapshot, { now: NOW_2026 });
    expect(p.counts.weeks).toBe(1);
    expect(p.counts.offers).toBe(1);
    expect(p.errors.some((e) => e.key === 'gaffel-uge-50-v1' && e.message.includes('checked'))).toBe(
      true,
    );

    const result = commit(scope, snapshot, { now: NOW_2026 });
    /* The week error is reported alongside, and the tombstone still ran:
       the offer from week 49 is gone (0 rows for the identity). */
    expect(result.errors.some((e) => e.key === 'gaffel-uge-50-v1' && e.message.includes('checked'))).toBe(
      true,
    );
    expect(result.imported).toBe(1); // week 49 only; week 50's row failed
    expect(result.offersImported).toBe(1);
    expect(result.offersRemoved).toBe(1);
    expect(result.offersAbsent).toBe(0);
    expect(result.offersSkipped).toBe(0);
    expect(scope.offers.list()).toEqual([]);
    /* Only the week 50 row failed: week 49 exists, week 50 was never created. */
    expect(scope.weeks.getByYearWeek(2026, 49)).not.toBeNull();
    expect(scope.weeks.getByYearWeek(2026, 50)).toBeNull();
  });

  it('offers in a week with an invalid weekStatus still import; only the week row fails', () => {
    const { scope } = scopeFor('R6-uge-fejl-tilbud-husstand');
    const snapshot = {
      'gaffel-uge-50-v1': JSON.stringify({
        ...week46,
        week: 50,
        weekStatus: 'ugyldig',
        offers: { lidl: { live: true, day: '', count: 1, items: [post] } },
      }),
    };
    /* Preview counts the offers even though the week row failed. */
    const p = preview(snapshot, { now: NOW_2026 });
    expect(p.counts.offers).toBe(1);
    expect(p.counts.weeks).toBe(0);

    const result = commit(scope, snapshot, { now: NOW_2026 });
    expect(result.errors.some((e) => e.key === 'gaffel-uge-50-v1')).toBe(true);
    expect(result.imported).toBe(0);
    expect(result.offersImported).toBe(1);
    expect(scope.offers.list().map((r) => r.item_key)).toEqual(['kylling']);
    expect(scope.weeks.getByYearWeek(2026, 50)).toBeNull();
  });

  it('a late week field (days as text) also fails only the week row, not the tombstone', () => {
    const { scope } = scopeFor('R6-uge-fejl-sene-felter-husstand');
    /* One snapshot replayed in week order (see the measured sequence
       above): w49 post lands, w50's late field fails only its week row. */
    const result = commit(
      scope,
      {
        'gaffel-uge-49-v1': JSON.stringify({
          ...week46,
          week: 49,
          offers: { lidl: { live: true, day: '', count: 1, items: [post] } },
        }),
        'gaffel-uge-50-v1': JSON.stringify({
          ...week46,
          week: 50,
          days: 'man',
          offers: tombstoneBucket,
        }),
      },
      { now: NOW_2026 },
    );
    expect(result.errors.some((e) => e.key === 'gaffel-uge-50-v1' && e.message.includes('days'))).toBe(
      true,
    );
    expect(result.offersRemoved).toBe(1);
    expect(scope.offers.list()).toEqual([]);
    expect(scope.weeks.getByYearWeek(2026, 50)).toBeNull();
  });
});

describe('round 6, fund 2: offersRemoved counts only actual removals', () => {
  it('a tombstone in an empty household: offersRemoved=0, offersAbsent=1, offersSkipped=0, no errors', () => {
    const { scope } = scopeFor('R6-tom-tombstone-husstand');
    const result = commit(
      scope,
      {
        'gaffel-uge-50-v1': JSON.stringify({
          ...week46,
          week: 50,
          offers: {
            lidl: {
              live: false,
              day: '',
              count: 0,
              items: [],
              removedIdentities: ['lidl|kylling|2026-12-14|2026-12-20'],
            },
          },
        }),
      },
      { now: NOW_2026 },
    );
    expect(result.errors).toEqual([]);
    expect(result.offersRemoved).toBe(0);
    expect(result.offersAbsent).toBe(1);
    expect(result.offersSkipped).toBe(0);
    expect(scope.offers.list()).toEqual([]);
    /* The (valid) week itself still imports. */
    expect(scope.weeks.getByYearWeek(2026, 50)).not.toBeNull();
  });
});

/* ───────── Round 7: precise tombstones, offers count in the UI numbers, overwrite covers offers ───────── */

describe('round 7, fund 1: only the precise identity is tombstoned (x | y and kylling|stor)', () => {
  const makePost = (itemKey: string, sourceId: string) => ({
    store: 'lidl',
    itemKey,
    label: itemKey,
    priceOre: 3995,
    validFrom: '2026-12-14',
    validTo: '2026-12-20',
    importedAt: '2026-12-13T09:00:00.000Z',
    source: 'json',
    sourceId,
    provenance: 'user-imported',
  });

  it('x | y is removed while x|y survives, and kylling|stor is removed too', () => {
    const { scope } = scopeFor('R7-præcis-tombstone-husstand');
    const result = commit(
      scope,
      {
        'gaffel-uge-5-v1': JSON.stringify({
          ...week46,
          week: 5,
          offers: {
            lidl: {
              live: true,
              day: '',
              count: 3,
              items: [
                makePost('x | y', 'r7-x-spaces'),
                makePost('x|y', 'r7-x-pipe'),
                makePost('kylling|stor', 'r7-kylling-stor'),
              ],
            },
          },
        }),
        'gaffel-uge-10-v1': JSON.stringify({
          ...week46,
          week: 10,
          offers: {
            lidl: {
              live: false,
              day: '',
              count: 0,
              items: [],
              removedIdentities: [
                'lidl|x | y|2026-12-14|2026-12-20',
                'lidl|kylling|stor|2026-12-14|2026-12-20',
              ],
            },
          },
        }),
      },
      { now: NOW_2026 },
    );
    expect(result.errors).toEqual([]);
    expect(result.offersRemoved).toBe(2);
    expect(scope.offers.list().map((r) => r.item_key)).toEqual(['x|y']);
  });
});

describe('round 7, fund 2: offers count towards the importable total; pre-existing skips are not errors', () => {
  const post3995 = {
    store: 'lidl',
    itemKey: 'kylling',
    label: 'Hel kylling',
    priceOre: 3995,
    validFrom: '2026-12-14',
    validTo: '2026-12-20',
    importedAt: '2026-12-13T09:00:00.000Z',
    source: 'json',
    sourceId: 'r7-ui-kylling',
    provenance: 'user-imported',
  };
  const offersOnlySnapshot = {
    'gaffel-uge-50-v1': JSON.stringify({
      ...week46,
      week: 50,
      checked: [1, 2],
      offers: { lidl: { live: true, day: '', count: 1, items: [post3995] } },
    }),
  };

  it('preview counts an offers-only snapshot as importable: total=0 but offers=1 and wouldImport includes the offer', () => {
    const p = preview(offersOnlySnapshot, { now: NOW_2026 });
    expect(p.counts.total).toBe(0);
    expect(p.counts.offers).toBe(1);
    expect(p.counts.total + p.counts.offers).toBe(1);
    expect(p.wouldImport).toBe(1);
  });

  it('a second identical commit reports pre-existing offers in skippedPreExisting, not in errors', () => {
    const { scope } = scopeFor('R7-info-spring-husstand');
    const snapshot = {
      'gaffel-uge-46-v1': JSON.stringify({
        ...week46,
        offers: { lidl: { live: true, day: '', count: 1, items: [post3995] } },
      }),
    };
    const first = commit(scope, snapshot, { now: NOW_2026 });
    expect(first.errors).toEqual([]);
    expect(first.skippedPreExisting).toEqual([]);

    const second = commit(scope, snapshot, { now: NOW_2026 });
    expect(second.offersImported).toBe(0);
    expect(second.offersSkipped).toBe(1);
    expect(second.errors).toEqual([]);
    expect(second.skippedPreExisting).toHaveLength(1);
    expect(second.skippedPreExisting[0].message).toContain('fandtes før importen');
  });

  it('a tombstone for a pre-existing row is an informational skip, not an error', () => {
    const { scope } = scopeFor('R7-info-tombstone-spring-husstand');
    scope.offers.upsert({
      store: 'lidl',
      item_key: 'kylling',
      label: 'Min egen kylling',
      price_ore: 1995,
      valid_from: '2026-12-14',
      valid_to: '2026-12-20',
      imported_at: '2026-12-13T09:00:00.000Z',
      source: 'manual',
      source_id: 'manual:r7',
      provenance: 'user-entered',
      raw_json: null,
    } as never);
    const result = commit(
      scope,
      {
        'gaffel-uge-50-v1': JSON.stringify({
          ...week46,
          week: 50,
          offers: {
            lidl: {
              live: false,
              day: '',
              count: 0,
              items: [],
              removedIdentities: ['lidl|kylling|2026-12-14|2026-12-20'],
            },
          },
        }),
      },
      { now: NOW_2026 },
    );
    expect(result.errors).toEqual([]);
    expect(result.offersSkipped).toBe(1);
    expect(result.skippedPreExisting).toHaveLength(1);
    expect(scope.offers.list()).toHaveLength(1);
  });
});

describe('round 7, fund 3: overwrite: true also replaces offers; without it the protection stands', () => {
  const postAt = (priceOre: number) => ({
    store: 'lidl',
    itemKey: 'kylling',
    label: 'Hel kylling',
    priceOre,
    validFrom: '2026-12-14',
    validTo: '2026-12-20',
    importedAt: '2026-12-13T09:00:00.000Z',
    source: 'json',
    sourceId: 'r7-overwrite-kylling',
    provenance: 'user-imported',
  });
  const snapshotAt = (priceOre: number) => ({
    'gaffel-uge-46-v1': JSON.stringify({
      ...week46,
      offers: { lidl: { live: true, day: '', count: 1, items: [postAt(priceOre)] } },
    }),
  });

  it('the measured case: 3995 stands without overwrite, 1995 lands with overwrite: true', () => {
    const { scope } = scopeFor('R7-overskriv-tilbud-husstand');
    commit(scope, snapshotAt(3995), { now: NOW_2026 });
    expect(scope.offers.list()[0].price_ore).toBe(3995);

    const refused = commit(scope, snapshotAt(1995), { now: NOW_2026 });
    expect(refused.offersImported).toBe(0);
    expect(refused.offersSkipped).toBe(1);
    expect(refused.errors).toEqual([]);
    expect(refused.skippedPreExisting).toHaveLength(1);
    expect(scope.offers.list()[0].price_ore).toBe(3995);

    const allowed = commit(scope, snapshotAt(1995), { now: NOW_2026, overwrite: true });
    expect(allowed.offersImported).toBe(1);
    expect(allowed.offersSkipped).toBe(0);
    expect(allowed.skippedPreExisting).toEqual([]);
    expect(scope.offers.list()[0].price_ore).toBe(1995);
  });

  it('overwrite: true also lets a tombstone remove a pre-existing offer; without the flag it survives', () => {
    const { scope } = scopeFor('R7-overskriv-tombstone-husstand');
    commit(scope, snapshotAt(3995), { now: NOW_2026 });
    const tombstoneSnapshot = {
      'gaffel-uge-50-v1': JSON.stringify({
        ...week46,
        week: 50,
        offers: {
          lidl: {
            live: false,
            day: '',
            count: 0,
            items: [],
            removedIdentities: ['lidl|kylling|2026-12-14|2026-12-20'],
          },
        },
      }),
    };
    const refused = commit(scope, tombstoneSnapshot, { now: NOW_2026 });
    expect(refused.offersRemoved).toBe(0);
    expect(refused.offersSkipped).toBe(1);
    expect(scope.offers.list()).toHaveLength(1);

    const allowed = commit(scope, tombstoneSnapshot, { now: NOW_2026, overwrite: true });
    expect(allowed.offersRemoved).toBe(1);
    expect(allowed.offersSkipped).toBe(0);
    expect(scope.offers.list()).toEqual([]);
  });
});

/* ───────── Round 9, fund 1: a user-deleted offer stays deleted on re-import ───────── */

describe('round 9, fund 1: slettet tilbud genoplives ikke af /import', () => {
  const post = {
    store: 'lidl',
    itemKey: 'kylling',
    label: 'Hel kylling',
    priceOre: 3995,
    validFrom: '2026-12-14',
    validTo: '2026-12-20',
    importedAt: '2026-12-13T09:00:00.000Z',
    source: 'json',
    sourceId: 'r9-tombstone-kylling',
    provenance: 'user-imported',
  };
  const snapshot = {
    'gaffel-uge-46-v1': JSON.stringify({
      ...week46,
      offers: { lidl: { live: true, day: '', count: 1, items: [post] } },
    }),
  };

  it('slet via /tilbud → re-import samme snapshot → 0 rækker; kun overwrite genindfører', async () => {
    const { household, scope } = scopeFor('R9-tombstone-import-husstand');
    const first = commit(scope, snapshot, { now: NOW_2026 });
    expect(first.offersImported).toBe(1);
    expect(scope.offers.list()).toHaveLength(1);

    /* The household deletes the offer through /tilbud (the removeOffer
       server action, which deletes via offers.remove). */
    const removed = await removeOffer(household.id, {
      store: 'lidl',
      itemKey: 'kylling',
      validFrom: '2026-12-14',
      validTo: '2026-12-20',
    });
    expect(removed.ok).toBe(true);
    expect(scope.offers.list()).toEqual([]);
    /* The deletion is persisted as a tombstone, not just a missing row. */
    expect(scope.offers.listTombstones()).toHaveLength(1);
    expect(scope.offers.listTombstones()[0]).toMatchObject({
      store: 'lidl',
      item_key: 'kylling',
      valid_from: '2026-12-14',
      valid_to: '2026-12-20',
    });

    /* Preview already knows the tombstoned offer is not importable
       (the week row exists too, so wouldImport is 0 overall). */
    const p = preview(snapshot, { scope, now: NOW_2026 });
    expect(p.wouldImport).toBe(0);
    expect(p.existing).toBe(1); // only the week row; the offer is deleted, not existing

    const second = commit(scope, snapshot, { now: NOW_2026 });
    expect(second.offersImported).toBe(0);
    expect(second.offersSkipped).toBe(1);
    expect(second.errors).toEqual([]);
    expect(second.skippedPreExisting).toHaveLength(1);
    expect(second.skippedPreExisting[0].message).toContain('har slettet det');
    expect(scope.offers.list()).toEqual([]);

    /* Explicit overwrite is the way back — and it clears the tombstone. */
    const allowed = commit(scope, snapshot, { now: NOW_2026, overwrite: true });
    expect(allowed.offersImported).toBe(1);
    expect(allowed.errors).toEqual([]);
    expect(scope.offers.list()).toHaveLength(1);
    expect(scope.offers.listTombstones()).toEqual([]);
  });
});

/* ───────── Issue #50, criterion 2: no dead "overskriv" reference in the import texts ───────── */

describe('issue #50: import texts never refer to a non-existent "overskriv"', () => {
  it('neither import file contains "overskriv", and the tombstone-skip message still explains why it was skipped', () => {
    const component = fs
      .readFileSync(path.join(process.cwd(), 'components', 'import-browserstate.tsx'), 'utf8')
      .toLowerCase();
    const browserstate = fs
      .readFileSync(path.join(process.cwd(), 'lib', 'import', 'browserstate.ts'), 'utf8')
      .toLowerCase();
    expect(component).not.toContain('overskriv');
    expect(browserstate).not.toContain('overskriv');

    /* The user-facing tombstone-skip message itself: it must still say
       that the post was skipped because the household deleted it. */
    const { scope } = scopeFor('I50-tekst-husstand');
    const saved = scope.offers.upsert({
      store: 'lidl',
      item_key: 'kylling',
      label: 'Hel kylling',
      price_ore: 3995,
      valid_from: '2026-12-14',
      valid_to: '2026-12-20',
      imported_at: '2026-12-13T09:00:00.000Z',
      source: 'json',
      source_id: 'i50-kylling',
      provenance: 'user-imported',
      raw_json: null,
    });
    expect(scope.offers.remove(saved.id)).toBe(true);
    expect(scope.offers.listTombstones()).toHaveLength(1);

    const post = {
      store: 'lidl',
      itemKey: 'kylling',
      label: 'Hel kylling',
      priceOre: 3995,
      validFrom: '2026-12-14',
      validTo: '2026-12-20',
      importedAt: '2026-12-13T09:00:00.000Z',
      source: 'json',
      sourceId: 'i50-kylling',
      provenance: 'user-imported',
    };
    const result = commit(
      scope,
      {
        'gaffel-uge-46-v1': JSON.stringify({
          ...week46,
          offers: { lidl: { live: true, day: '', count: 1, items: [post] } },
        }),
      },
      { now: NOW_2026 },
    );
    expect(result.offersSkipped).toBe(1);
    expect(result.skippedPreExisting).toHaveLength(1);
    const message = result.skippedPreExisting[0].message;
    expect(message).toContain('blev sprunget over');
    expect(message).toContain('har slettet det');
    expect(message.toLowerCase()).not.toContain('overskriv');
    expect(scope.offers.list()).toEqual([]);
  });
});
