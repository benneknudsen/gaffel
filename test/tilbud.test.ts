import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addOffer, importOffers } from '../app/tilbud/actions';
import TilbudPage from '../app/tilbud/page';
import { createHousehold, getDb, migrate, withHousehold } from '../lib/db';
import { isoWeekAndYear } from '../lib/import/browserstate';
import { buildPlan, planStats, seedWeek, setup0 } from '../lib/gaffel-state';
import {
  canGenerateFromOffers,
  genToastFor,
  offersFromRealOffers,
  provenanceBlocksModel,
  resolveHouseholdSelection,
  selForWeek,
  validateStep,
  withRealOffers,
} from '../lib/gaffel-weekflow';
import {
  collectStoredOffers,
  collectStoredOffersDetailed,
  mergeOffers,
  parseStoredOffers,
  validateImport,
} from '../lib/tilbud/import';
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

/* ───────── Round 2, fund 1: price validation on the read path ───────── */

describe('round 2 fund 1: invalid priceOre is never current', () => {
  const invalidPrices = [0, -1, 12.5, 20000000, 999999999, 10000001];

  it.each(invalidPrices)('priceOre %s is unknown-price, not current', (priceOre) => {
    const offer = makeOffer({ priceOre, validFrom: '2026-12-13', validTo: '2026-12-19' });
    expect(statusOf(offer, NOW)).toBe('unknown-price');
    expect(isCurrent(offer, NOW)).toBe(false);
    expect(summarizeOffers([offer], NOW).current).toEqual([]);
  });

  it('accepts the boundary prices 1 and 10_000_000 øre as current', () => {
    for (const priceOre of [1, 10000000]) {
      const offer = makeOffer({ priceOre, validFrom: '2026-12-13', validTo: '2026-12-19' });
      expect(statusOf(offer, NOW)).toBe('current');
      expect(isCurrent(offer, NOW)).toBe(true);
    }
  });

  it('validateImport rejects zero, negative and over-ceiling prices', () => {
    for (const priceOre of [0, -1, 20000000]) {
      const result = validateImport([validOfferJson({ priceOre })], { now: NOW });
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error('expected failure');
      expect(result.errors.join('\n')).toContain('offers[0].priceOre: skal være heltal i øre');
    }
  });

  it('parseStoredOffers skips only the invalid item and reports how many', () => {
    const valid = validOfferJson({ validFrom: '2026-12-13', validTo: '2026-12-19' });
    const invalid = validOfferJson({
      itemKey: 'tofu',
      label: 'Tofu',
      priceOre: 0,
      sourceId: 'test-tofu-bad',
    });
    const parsed = parseStoredOffers(JSON.stringify([valid, invalid]));
    expect(parsed.skipped).toBe(1);
    expect(parsed.offers).toHaveLength(1);
    expect(parsed.offers[0].itemKey).toBe('kylling');
  });

  it('parseStoredOffers reads the stored map shape item by item', () => {
    const valid = validOfferJson({ validFrom: '2026-12-13', validTo: '2026-12-19' });
    const invalid = validOfferJson({ itemKey: 'tofu', priceOre: 12.5, sourceId: 'test-tofu-bad-2' });
    const raw = JSON.stringify({ lidl: { live: true, day: '', count: 2, items: [valid, invalid] } });
    const parsed = parseStoredOffers(raw);
    expect(parsed.offers).toHaveLength(1);
    expect(parsed.skipped).toBe(1);
  });

  it('collectStoredOffers keeps the valid offer across a week with a bad item', () => {
    const valid = validOfferJson({ validFrom: '2026-12-13', validTo: '2026-12-19' });
    const invalid = validOfferJson({ itemKey: 'tofu', priceOre: 20000000, sourceId: 'test-tofu-bad-3' });
    const detailed = collectStoredOffersDetailed([JSON.stringify([valid, invalid])]);
    expect(detailed.skipped).toBe(1);
    expect(detailed.offers).toHaveLength(1);
    expect(collectStoredOffers([JSON.stringify([valid, invalid])])).toHaveLength(1);
  });
});

/* ───────── Round 2, fund 2: no demo data reaches plan generation ───────── */

describe('round 2 fund 2: demo flyers never reach step 04 / generation', () => {
  it('withRealOffers strips the seed demo flyers when there are no current offers', () => {
    const demo = seedWeek(46, setup0());
    /* Sanity: the seed really does carry demo flyers before cleaning. */
    expect(demo.offers.lidl.live).toBe(true);

    const clean = withRealOffers(demo, [], NOW);
    for (const entry of Object.values(clean.offers)) {
      expect(entry.live).toBe(false);
      expect(entry.count).toBe(0);
    }
    expect(selForWeek(clean)).toEqual([]);
  });

  it('week offers are fed only from real current offers, per shop', () => {
    const currentRema = makeOffer({
      store: 'rema',
      priceOre: 100,
      validFrom: '2026-12-13',
      validTo: '2026-12-19',
    });
    const offers = offersFromRealOffers([currentRema], NOW);
    expect(offers.rema).toEqual({ live: true, day: '', count: 1 });
    expect(offers.lidl.live).toBe(false);
    expect(offers.netto.live).toBe(false);

    const clean = withRealOffers(seedWeek(46, setup0()), [currentRema], NOW);
    expect(selForWeek(clean)).toEqual(['rema']);
  });

  it('expired and unknown-price offers do not make a shop live', () => {
    const expired = makeOffer({ store: 'lidl', validFrom: '2026-12-01', validTo: '2026-12-07' });
    const unknownPrice = makeOffer({
      store: 'netto',
      priceOre: null,
      validFrom: '2026-12-13',
      validTo: '2026-12-19',
    });
    const offers = offersFromRealOffers([expired, unknownPrice], NOW);
    expect(offers.lidl.live).toBe(false);
    expect(offers.netto.live).toBe(false);
  });

  it('avis generation is refused with zero current offers, other modes are not', () => {
    expect(canGenerateFromOffers('avis', 0)).toBe(false);
    expect(canGenerateFromOffers('avis', 1)).toBe(true);
    expect(canGenerateFromOffers('foreslaa', 0)).toBe(true);
    expect(canGenerateFromOffers('overrask', 0)).toBe(true);
  });

  it('buildPlan(avis) yields nothing on the cleaned zero-offer state', () => {
    const clean = withRealOffers(seedWeek(46, setup0()), [], NOW);
    expect(buildPlan(clean, 'avis', setup0())).toBeNull();

    /* Planning without offers still works, but counts zero offer matches. */
    const ids = buildPlan(clean, 'foreslaa', setup0());
    expect(ids).not.toBeNull();
    if (!ids) throw new Error('expected a demo-marked plan without offers');
    expect(planStats(clean, ids, []).offers).toBe(0);
  });

  it('genToastFor says demo and never counts demo matches as offers', () => {
    const avisNoReal = genToastFor('avis', { offers: 7, total: 198.35 }, { currentOfferCount: 0 });
    expect(avisNoReal).toContain('demo');
    expect(avisNoReal).not.toContain('7 tilbudsmatcher');
    expect(avisNoReal).not.toContain('7 aktuelle tilbud');

    const suggestNoReal = genToastFor('foreslaa', { offers: 7, total: 198.35 }, { currentOfferCount: 0 });
    expect(suggestNoReal).toContain('demo');
    expect(suggestNoReal).not.toContain('7 tilbudsmatcher');

    /* Even without the new option (legacy callers), no demo count leaks. */
    const legacy = genToastFor('avis', { offers: 7, total: 198.35 });
    expect(legacy).toContain('demo');
    expect(legacy).not.toContain('7 tilbudsmatcher');

    /* With real offers, only the real count is shown — never the demo 7. */
    const avisReal = genToastFor('avis', { offers: 7, total: 198.35 }, { currentOfferCount: 3 });
    expect(avisReal).toContain('3 aktuelle tilbud');
    expect(avisReal).not.toContain('7 tilbudsmatcher');
  });

  it('week-start view disables Ud fra tilbud and the demo shops at zero offers', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'components', 'week-start-view.tsx'),
      'utf8',
    );
    expect(source).toContain('withRealOffers');
    expect(source).toContain('canGenerateFromOffers');
    expect(source).toMatch(/id="suggOffers"[^>]*disabled=\{!hasCurrentOffers\}/);
    expect(source).toContain('demo-butikkerne er deaktiveret');
    expect(source).toContain('er deaktiveret, indtil du indtaster');
    expect(source).toContain('demoShopDisabled');
  });

  it('server page feeds the seed week state from the server-read offers', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'app', 'uge', 'start', 'page.tsx'),
      'utf8',
    );
    expect(source).toContain('withRealOffers(seedWeek(46, setup), offers)');
  });
});

/* ───────── Round 3, fund 1: import writes only to the current ISO week ───────── */

interface ElementLike {
  type: unknown;
  props: Record<string, unknown> | null;
}

/* Walk a server component's returned element tree without rendering the
   client islands (which need a browser/router). The page-local
   HouseholdChooser is a plain function component with no hooks, so it is
   invoked directly to expose its links. */
function collectElements(node: unknown, out: ElementLike[] = []): ElementLike[] {
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, out);
    return out;
  }
  if (node && typeof node === 'object' && 'type' in node && 'props' in node) {
    const el = node as ElementLike;
    out.push(el);
    if (typeof el.type === 'function' && (el.type as { name?: string }).name === 'HouseholdChooser') {
      collectElements((el.type as (props: Record<string, unknown> | null) => unknown)(el.props), out);
    } else {
      collectElements(el.props?.children, out);
    }
  }
  return out;
}

function elementsNamed(elements: ElementLike[], name: string): ElementLike[] {
  return elements.filter(
    (el) => typeof el.type === 'function' && (el.type as { name?: string }).name === name,
  );
}

function anchorHrefs(elements: ElementLike[]): string[] {
  return elements
    .filter((el) => el.type === 'a')
    .map((el) => String(el.props?.href ?? ''));
}

describe('round 3 fund 1: import writes only to the current ISO week', () => {
  const { year, week } = isoWeekAndYear(new Date());
  const otherYearWeek = { year: year - 1, week: 1 };

  async function seedHouseholdWithTwoWeeks(currentStatus: 'new' | 'locked' = 'new') {
    await migrateWithRetry();
    const household = createHousehold('Runde 3 ugehusstand');
    const scope = withHousehold(household.id);
    const otherOffer = makeOffer({
      itemKey: 'anden-uge',
      label: 'Anden uge',
      sourceId: 'round3-anden-uge',
    });
    const currentOffer = makeOffer({
      itemKey: 'denne-uge',
      label: 'Denne uge',
      sourceId: 'round3-denne-uge',
    });
    scope.weeks.create({
      year: otherYearWeek.year,
      week_number: otherYearWeek.week,
      offers: JSON.stringify([otherOffer]),
    });
    scope.weeks.create({
      year,
      week_number: week,
      status: currentStatus,
      offers: JSON.stringify([currentOffer]),
    });
    return { household, scope };
  }

  it('importing leaves the other week byte-identical and writes only the current week', async () => {
    const { household, scope } = await seedHouseholdWithTwoWeeks();
    const otherBefore = scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers;

    const imported = await withRetry(() =>
      importOffers(
        household.id,
        JSON.stringify([
          validOfferJson({ itemKey: 'importeret-vare', label: 'Importeret vare', sourceId: 'round3-importeret' }),
        ]),
      ),
    );
    expect(imported.ok).toBe(true);

    expect(scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers).toBe(otherBefore);

    const currentOffers = parseStoredOffers(
      scope.weeks.getByYearWeek(year, week)?.offers ?? '',
    ).offers;
    expect(currentOffers.map((o) => o.itemKey)).toEqual(
      expect.arrayContaining(['denne-uge', 'importeret-vare']),
    );
    expect(currentOffers.map((o) => o.itemKey)).not.toContain('anden-uge');

    if (!imported.ok) throw new Error('expected ok');
    expect(imported.offers.map((o) => o.itemKey)).toEqual(
      expect.arrayContaining(['anden-uge', 'denne-uge', 'importeret-vare']),
    );
  });

  it('manual entry also writes only the current week', async () => {
    const { household, scope } = await seedHouseholdWithTwoWeeks();
    const otherBefore = scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers;

    const added = await withRetry(() =>
      addOffer(household.id, {
        store: 'netto',
        itemKey: 'manuel-vare',
        label: 'Manuel vare',
        priceOre: 1295,
        validFrom: '2026-12-14',
        validTo: '2026-12-20',
      }),
    );
    expect(added.ok).toBe(true);
    expect(scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers).toBe(otherBefore);

    const currentOffers = parseStoredOffers(
      scope.weeks.getByYearWeek(year, week)?.offers ?? '',
    ).offers;
    expect(currentOffers.map((o) => o.itemKey)).toEqual(
      expect.arrayContaining(['denne-uge', 'manuel-vare']),
    );
    expect(currentOffers.map((o) => o.itemKey)).not.toContain('anden-uge');
  });

  it('a locked current week rejects import and manual entry without writing anywhere', async () => {
    const { household, scope } = await seedHouseholdWithTwoWeeks('locked');
    const otherBefore = scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers;
    const currentBefore = scope.weeks.getByYearWeek(year, week)?.offers;
    const weekCountBefore = scope.weeks.list().length;

    const imported = await withRetry(() =>
      importOffers(household.id, JSON.stringify([validOfferJson()])),
    );
    expect(imported.ok).toBe(false);
    if (imported.ok) throw new Error('expected failure');
    expect(imported.errors.join('\n')).toContain('låst');

    const added = await withRetry(() =>
      addOffer(household.id, {
        store: 'lidl',
        itemKey: 'kylling',
        label: 'Hel kylling',
        priceOre: 3995,
        validFrom: '2026-12-14',
        validTo: '2026-12-20',
      }),
    );
    expect(added.ok).toBe(false);
    if (added.ok) throw new Error('expected failure');
    expect(added.errors.join('\n')).toContain('låst');

    expect(scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers).toBe(otherBefore);
    expect(scope.weeks.getByYearWeek(year, week)?.offers).toBe(currentBefore);
    expect(scope.weeks.list()).toHaveLength(weekCountBefore);
  });

  it('import creates the current ISO week row when missing and touches no other week', async () => {
    await migrateWithRetry();
    const household = createHousehold('Runde 3 ny ugehusstand');
    const scope = withHousehold(household.id);
    const otherOffer = makeOffer({
      itemKey: 'anden-uge',
      label: 'Anden uge',
      sourceId: 'round3-anden-uge',
    });
    scope.weeks.create({
      year: otherYearWeek.year,
      week_number: otherYearWeek.week,
      offers: JSON.stringify([otherOffer]),
    });
    const otherBefore = scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers;

    const imported = await withRetry(() =>
      importOffers(
        household.id,
        JSON.stringify([
          validOfferJson({ itemKey: 'importeret-vare', label: 'Importeret vare', sourceId: 'round3-importeret' }),
        ]),
      ),
    );
    expect(imported.ok).toBe(true);
    expect(scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers).toBe(otherBefore);

    const created = scope.weeks.getByYearWeek(year, week);
    expect(created).not.toBeNull();
    const currentOffers = parseStoredOffers(created?.offers ?? '').offers;
    expect(currentOffers.map((o) => o.itemKey)).toEqual(['importeret-vare']);
  });
});

/* ───────── Round 3, fund 2: household selected explicitly, never by index ───────── */

describe('round 3 fund 2: household is selected explicitly, never by index', () => {
  async function seedTwoHouseholds() {
    await migrateWithRetry();
    const a = createHousehold('Husstand A');
    const b = createHousehold('Husstand B');
    const { year: y, week: w } = isoWeekAndYear(new Date());
    const aOffer = makeOffer({ itemKey: 'a-vare', label: 'A tilbud', sourceId: 'round3-a' });
    const bOffer = makeOffer({ itemKey: 'b-vare', label: 'B tilbud', sourceId: 'round3-b' });
    withHousehold(a.id).weeks.create({ year: y, week_number: w, offers: JSON.stringify([aOffer]) });
    withHousehold(b.id).weeks.create({ year: y, week_number: w, offers: JSON.stringify([bOffer]) });
    return { a, b, y, w };
  }

  function offersSnapshot(aId: string, bId: string): string {
    return JSON.stringify(
      [aId, bId].map((id) => withHousehold(id).weeks.list().map((weekRow) => weekRow.offers)),
    );
  }

  it('resolveHouseholdSelection: 0 none, 1 the sole household, several only an explicit valid id', () => {
    const a = { id: 'a-id', name: 'A' };
    const b = { id: 'b-id', name: 'B' };
    const lookup = (id: string) => [a, b].find((h) => h.id === id) ?? null;

    expect(resolveHouseholdSelection([], undefined, lookup).kind).toBe('none');
    expect(resolveHouseholdSelection([a], undefined, lookup)).toEqual({
      kind: 'selected',
      household: a,
    });
    expect(resolveHouseholdSelection([a, b], undefined, lookup).kind).toBe('choose');
    expect(resolveHouseholdSelection([a, b], 'findes-ikke', lookup).kind).toBe('choose');
    expect(resolveHouseholdSelection([a, b], b.id, lookup)).toEqual({
      kind: 'selected',
      household: b,
    });
    expect(resolveHouseholdSelection([a, b], ` ${b.id} `, lookup)).toEqual({
      kind: 'selected',
      household: b,
    });
  });

  it('/tilbud?husstand=B shows B offers and writes in B; without parameter shows chooser and writes nothing', async () => {
    const { a, b, y, w } = await seedTwoHouseholds();

    const treeB = await withRetry(() =>
      TilbudPage({ searchParams: Promise.resolve({ husstand: b.id }) }),
    );
    const editors = elementsNamed(collectElements(treeB), 'OfferEditor');
    expect(editors).toHaveLength(1);
    expect(editors[0].props?.householdId).toBe(b.id);
    const initialOffers = editors[0].props?.initialOffers as Offer[];
    expect(initialOffers.map((o) => o.label)).toEqual(['B tilbud']);

    /* What the editor submits: the household id it was handed by the page. */
    const aBefore = withHousehold(a.id).weeks.getByYearWeek(y, w)?.offers;
    const written = await withRetry(() =>
      importOffers(
        String(editors[0].props?.householdId ?? ''),
        JSON.stringify([
          validOfferJson({ itemKey: 'b-ny', label: 'B ny', sourceId: 'round3-b-ny' }),
        ]),
      ),
    );
    expect(written.ok).toBe(true);
    const bAfter = parseStoredOffers(withHousehold(b.id).weeks.getByYearWeek(y, w)?.offers ?? '').offers;
    expect(bAfter.map((o) => o.itemKey)).toEqual(expect.arrayContaining(['b-vare', 'b-ny']));
    expect(withHousehold(a.id).weeks.getByYearWeek(y, w)?.offers).toBe(aBefore);

    const beforeRender = offersSnapshot(a.id, b.id);
    const treeNone = await withRetry(() => TilbudPage({ searchParams: Promise.resolve({}) }));
    const elementsNone = collectElements(treeNone);
    expect(elementsNamed(elementsNone, 'OfferEditor')).toHaveLength(0);
    expect(anchorHrefs(elementsNone)).toContain(`/tilbud?husstand=${encodeURIComponent(a.id)}`);
    expect(anchorHrefs(elementsNone)).toContain(`/tilbud?husstand=${encodeURIComponent(b.id)}`);
    expect(offersSnapshot(a.id, b.id)).toBe(beforeRender);

    const treeInvalid = await withRetry(() =>
      TilbudPage({ searchParams: Promise.resolve({ husstand: 'findes-ikke' }) }),
    );
    const elementsInvalid = collectElements(treeInvalid);
    expect(elementsNamed(elementsInvalid, 'OfferEditor')).toHaveLength(0);
    expect(anchorHrefs(elementsInvalid)).toContain(`/tilbud?husstand=${encodeURIComponent(b.id)}`);
    expect(offersSnapshot(a.id, b.id)).toBe(beforeRender);
  });

  /* The /uge/start page itself cannot be imported here: its client island
     chain uses the "@/…" alias (and files outside this issue's scope),
     which Vitest's alias-free config cannot resolve — the same reason the
     round-2 tests assert that page by source. Its selection behaviour is
     the shared resolveHouseholdSelection tested above plus these source
     facts: chooser branch returns before WeekStartView, selected household
     is handed to the view, and tilbud links keep ?husstand=. */
  it('/uge/start selects by ?husstand=, shows chooser instead of the week view, and keeps the household in tilbud links', () => {
    const page = fs.readFileSync(path.join(process.cwd(), 'app', 'uge', 'start', 'page.tsx'), 'utf8');
    expect(page).toContain('resolveHouseholdSelection(households, requested, getHousehold)');
    expect(page).toContain('const requested = sp.husstand;');
    expect(page).toContain('/uge/start?husstand=${encodeURIComponent(household.id)}');
    expect(page).toContain("selection.kind === 'choose'");
    expect(page).toContain('householdId={selected ? selected.id : null}');
    expect(page).toContain('assertOwnership(selected.id, saved)');

    const view = fs.readFileSync(path.join(process.cwd(), 'components', 'week-start-view.tsx'), 'utf8');
    expect(view).toContain('householdId?: string | null');
    expect(view).toContain('/tilbud?husstand=${encodeURIComponent(householdId)}');
    expect(view).toContain('href={tilbudHref}');
    expect(view).not.toContain('href="/tilbud"');
  });

  it('neither page binds listHouseholds()[0] any more', () => {
    for (const pagePath of [
      path.join(process.cwd(), 'app', 'tilbud', 'page.tsx'),
      path.join(process.cwd(), 'app', 'uge', 'start', 'page.tsx'),
    ]) {
      const source = fs.readFileSync(pagePath, 'utf8');
      expect(source).not.toContain('listHouseholds()[0]');
      expect(source).toContain('searchParams');
      expect(source).toContain('husstand');
      expect(source).toContain('getHousehold');
      expect(source).toContain('Vælg husstand');
    }
  });
});
