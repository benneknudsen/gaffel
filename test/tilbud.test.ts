import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addOffer, importOffers } from '../app/tilbud/actions';
import { createHousehold, getDb, migrate, withHousehold } from '../lib/db';
import { provenanceBlocksModel, validateStep } from '../lib/gaffel-weekflow';
import { collectStoredOffers, mergeOffers, validateImport } from '../lib/tilbud/import';
import {
  isCurrent,
  statusOf,
  summarizeOffers,
  type Offer,
} from '../lib/tilbud/model';

const NOW = new Date('2026-12-13T10:00:00.000Z');

function validOfferJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    store: 'lidl',
    itemKey: 'kylling',
    label: 'Hel kylling',
    priceOre: 3995,
    validFrom: '2026-12-14',
    validTo: '2026-12-20',
    importedAt: '2026-12-13T09:00:00.000Z',
    source: 'json',
    sourceId: 'test-kylling-1',
    provenance: 'user-imported',
    ...overrides,
  };
}

function makeOffer(overrides: Partial<Offer> = {}): Offer {
  return {
    store: 'lidl',
    itemKey: 'kylling',
    label: 'Hel kylling',
    priceOre: 3995,
    validFrom: '2026-12-14',
    validTo: '2026-12-20',
    importedAt: '2026-12-13T09:00:00.000Z',
    source: 'json',
    sourceId: 'test-kylling-1',
    provenance: 'user-imported',
    ...overrides,
  };
}

/* ───────── Temporary database (same pattern as test/setup.test.ts) ───────── */

const tempDirs: string[] = [];

function freshDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-tilbud-test-'));
  tempDirs.push(dir);
  return path.join(dir, 'test.db');
}

beforeEach(() => {
  process.env.GFAFFEL_DB_PATH = freshDbPath();
});

afterEach(() => {
  try {
    const db = getDb();
    if (db.$client.open) db.close();
  } catch {
    // No connection was opened in this test.
  }
  delete process.env.GFAFFEL_DB_PATH;
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* test/db.test.ts briefly writes a broken migration into db/migrations/
   while test files run in parallel; retry through that window instead of
   racing it (same helper pattern as test/setup.test.ts). */
async function withRetry<T>(fn: () => T | Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt === 99) throw err;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  throw new Error('unreachable');
}

async function migrateWithRetry(): Promise<void> {
  await withRetry(() => migrate());
}

describe('validateImport (criterion 1)', () => {
  it('accepts a valid array and normalises origin fields', () => {
    const result = validateImport([validOfferJson()], { now: NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.offers).toHaveLength(1);
    expect(result.offers[0]).toMatchObject({
      store: 'lidl',
      itemKey: 'kylling',
      label: 'Hel kylling',
      priceOre: 3995,
      validFrom: '2026-12-14',
      validTo: '2026-12-20',
      importedAt: '2026-12-13T09:00:00.000Z',
      source: 'json',
      sourceId: 'test-kylling-1',
      provenance: 'user-imported',
    });
  });

  it('accepts a missing price as an unknown price (null), stamped with now when importedAt is absent', () => {
    const withoutPrice = validOfferJson({ priceOre: undefined, importedAt: undefined });
    const result = validateImport([withoutPrice], { now: NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.offers[0].priceOre).toBeNull();
    expect(result.offers[0].importedAt).toBe(NOW.toISOString());
  });

  it('rejects priceOre 12.5 with the concrete path', () => {
    const result = validateImport([validOfferJson({ priceOre: 12.5 })], { now: NOW });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.errors.join('\n')).toContain('offers[0].priceOre: skal være heltal i øre');
  });

  it('rejects a missing validTo with the concrete path', () => {
    const offer = validOfferJson();
    delete offer.validTo;
    const result = validateImport([offer], { now: NOW });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.errors.join('\n')).toContain('offers[0].validTo:');
  });

  it('rejects an unknown store with the concrete path', () => {
    const result = validateImport([validOfferJson({ store: 'spar' })], { now: NOW });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.errors.join('\n')).toContain('offers[0].store:');
    expect(result.errors.join('\n')).toContain('ukendt butik');
  });

  it('rejects unknown provenance instead of laundering it into an approved one', () => {
    const result = validateImport([validOfferJson({ provenance: 'tredjepart-scrapet' })], {
      now: NOW,
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.errors.join('\n')).toContain('offers[0].provenance:');
  });

  it('rejects a validity period ending before it starts', () => {
    const result = validateImport([validOfferJson({ validFrom: '2026-12-20', validTo: '2026-12-14' })], {
      now: NOW,
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.errors.join('\n')).toContain('offers[0].validTo:');
  });
});

describe('mergeOffers (criterion 2)', () => {
  it('is idempotent: the same input twice yields the same offers', () => {
    const offer = makeOffer();
    const once = mergeOffers([], [offer]);
    const twice = mergeOffers(once, [offer]);
    expect(twice).toHaveLength(1);
    expect(twice).toEqual(once);
  });

  it('keeps different validity periods for the same item apart', () => {
    const first = makeOffer();
    const later = makeOffer({
      validFrom: '2026-12-21',
      validTo: '2026-12-27',
      priceOre: 4495,
      sourceId: 'test-kylling-2',
    });
    const merged = mergeOffers([first], [later]);
    expect(merged).toHaveLength(2);
    expect(merged.map((o) => o.validFrom)).toEqual(['2026-12-14', '2026-12-21']);
    expect(merged.map((o) => o.priceOre)).toEqual([3995, 4495]);
  });

  it('replaces the price on an identity conflict (correction) without duplicating', () => {
    const corrected = makeOffer({ priceOre: 3495, label: 'Hel kylling, rettet pris' });
    const merged = mergeOffers([makeOffer()], [corrected]);
    expect(merged).toHaveLength(1);
    expect(merged[0].priceOre).toBe(3495);
    expect(merged[0].label).toBe('Hel kylling, rettet pris');
  });
});

describe('isCurrent / statusOf (criterion 3)', () => {
  it('reports current offers as current', () => {
    const offer = makeOffer({ validFrom: '2026-12-13', validTo: '2026-12-19' });
    expect(isCurrent(offer, NOW)).toBe(true);
    expect(statusOf(offer, NOW)).toBe('current');
  });

  it('reports expired offers as not current', () => {
    const offer = makeOffer({ validFrom: '2026-12-01', validTo: '2026-12-07' });
    expect(isCurrent(offer, NOW)).toBe(false);
    expect(statusOf(offer, NOW)).toBe('expired');
  });

  it('reports offers without a price as unknown-price and not current', () => {
    const offer = makeOffer({ priceOre: null, validFrom: '2026-12-13', validTo: '2026-12-19' });
    expect(isCurrent(offer, NOW)).toBe(false);
    expect(statusOf(offer, NOW)).toBe('unknown-price');
  });

  it('reports not-yet-valid offers as not current', () => {
    const offer = makeOffer({ validFrom: '2026-12-20', validTo: '2026-12-26' });
    expect(isCurrent(offer, NOW)).toBe(false);
    /* v1 has no upcoming state: outside the window is the expired bucket. */
    expect(statusOf(offer, NOW)).toBe('expired');
  });
});

describe('provenanceBlocksModel (criterion 4)', () => {
  it('allows only user-entered and user-imported provenance', () => {
    expect(provenanceBlocksModel(makeOffer({ provenance: 'user-entered', source: 'manual' }))).toBe(
      false,
    );
    expect(provenanceBlocksModel(makeOffer({ provenance: 'user-imported', source: 'json' }))).toBe(
      false,
    );
  });

  it('blocks unknown or unapproved third-party provenance, even with source json', () => {
    const scraped = makeOffer({ provenance: 'user-imported' });
    (scraped as { provenance: string }).provenance = 'scrapet-fra-tredjepart';
    expect(provenanceBlocksModel(scraped)).toBe(true);
    expect(provenanceBlocksModel({ provenance: 'demo' } as unknown as Offer)).toBe(true);
    expect(provenanceBlocksModel({ provenance: '' } as unknown as Offer)).toBe(true);
    expect(provenanceBlocksModel({} as unknown as Offer)).toBe(true);
    expect(provenanceBlocksModel(null)).toBe(true);
    expect(provenanceBlocksModel(undefined)).toBe(true);
  });
});

describe('persistence through withHousehold (criterion 5)', () => {
  it('offers saved via the actions are still there after reload, with importedAt and source', async () => {
    await migrateWithRetry();
    const household = createHousehold('Tilbudstest husstand');
    const scope = withHousehold(household.id);
    scope.weeks.create({ year: 2026, week_number: 51 });

    const added = await withRetry(() =>
      addOffer(household.id, {
        store: 'rema',
        itemKey: 'salsiccia',
        label: 'Salsiccia',
        priceOre: 2795,
        validFrom: '2026-12-14',
        validTo: '2026-12-20',
      }),
    );
    expect(added.ok).toBe(true);

    const imported = await withRetry(() =>
      importOffers(household.id, JSON.stringify([validOfferJson()])),
    );
    expect(imported.ok).toBe(true);

    const reloaded = collectStoredOffers(scope.weeks.list().map((week) => week.offers));
    expect(reloaded).toHaveLength(2);

    const manual = reloaded.find((o) => o.itemKey === 'salsiccia');
    expect(manual).toMatchObject({
      store: 'rema',
      priceOre: 2795,
      source: 'manual',
      provenance: 'user-entered',
    });
    expect(manual?.importedAt).toBeTruthy();
    expect(Number.isNaN(new Date(manual?.importedAt ?? '').getTime())).toBe(false);

    const fromJson = reloaded.find((o) => o.itemKey === 'kylling');
    expect(fromJson).toMatchObject({
      source: 'json',
      provenance: 'user-imported',
      importedAt: '2026-12-13T09:00:00.000Z',
    });

    /* Repeating the same import through the action stays idempotent. */
    const repeated = await withRetry(() =>
      importOffers(household.id, JSON.stringify([validOfferJson()])),
    );
    expect(repeated.ok).toBe(true);
    const afterRepeat = collectStoredOffers(scope.weeks.list().map((week) => week.offers));
    expect(afterRepeat).toHaveLength(2);
  });
});

describe('week start reads setup server-side (criterion 6)', () => {
  it('app/uge/start/page.tsx does not import the browser setup helpers and reads via withHousehold', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'app', 'uge', 'start', 'page.tsx'),
      'utf8',
    );
    expect(source).not.toContain('setup0');
    expect(source).not.toContain('loadSetup');
    expect(source).toContain('withHousehold');
    expect(source).toContain('.setups.get()');
    expect(source).toContain('.weeks.list()');
  });
});

describe('empty offers state (criterion 7)', () => {
  it('without current offers the summary has no current offers — expired and unknown-price do not count', () => {
    expect(summarizeOffers([], NOW).current).toEqual([]);

    const expiredOnly = summarizeOffers(
      [makeOffer({ validFrom: '2026-12-01', validTo: '2026-12-07' })],
      NOW,
    );
    expect(expiredOnly.current).toEqual([]);
    expect(expiredOnly.expired).toHaveLength(1);

    const unknownOnly = summarizeOffers(
      [makeOffer({ priceOre: null, validFrom: '2026-12-13', validTo: '2026-12-19' })],
      NOW,
    );
    expect(unknownOnly.current).toEqual([]);
    expect(unknownOnly.unknownPrice).toHaveLength(1);
  });

  it('week-start view shows the empty state and no demo match as a real offer', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'components', 'week-start-view.tsx'),
      'utf8',
    );
    expect(source).toContain('Ingen aktuelle tilbud');
    expect(source).toContain('statusOf');
    expect(source).not.toContain('MATCH[');
    expect(source).not.toContain('Simulerer avislæsning');
    expect(source).not.toContain('simulerer avislæsning');
  });

  it('planning without offers is allowed past the shops step', () => {
    const result = validateStep(1, {
      weekStatus: 'new',
      days: ['man', 'tir', 'tor'],
      zip: '2100',
      liveCount: 0,
      readSig: '',
      sig: '',
    });
    expect(result.ok).toBe(true);
    expect(result.shopError).toBe(false);
  });
});
