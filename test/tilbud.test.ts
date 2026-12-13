import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addOffer, importOffers, removeOffer } from '../app/tilbud/actions';
import TilbudPage from '../app/tilbud/page';
import { createHousehold, getDb, listHouseholds, migrate, withHousehold } from '../lib/db';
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
import { isoWeekAndYear as browserIsoWeekAndYear } from '../lib/import/browserstate';
import {
  collectStoredOffers,
  collectStoredOffersDetailed,
  collectWeekOffersDetailed,
  mergeOffers,
  parseStoredOffers,
  serializeStoredOffers,
  serializeStoredOffersDetailed,
  validateImport,
} from '../lib/tilbud/import';
import {
  danishDay,
  isCurrent,
  isoWeekAndYear,
  offerIdentity,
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
    if (
      typeof el.type === 'function' &&
      ((el.type as { name?: string }).name === 'HouseholdChooser' ||
        (el.type as { name?: string }).name === 'NoHouseholdState')
    ) {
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
  /* Round 5 (fund 6): the week is explicit, never captured from the wall
     clock at collection time — a run crossing a week boundary would
     otherwise seed one week and write to the next. Freeze Date at NOW
     (2026-12-13, ISO week 50) so seed and action agree deterministically;
     only Date is faked, timers (withRetry) stay real. */
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const { year, week } = isoWeekAndYear(NOW);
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
  /* Round 5 (fund 6): explicit week (Date frozen at NOW) — see round 3
     fund 1 above. */
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  async function seedTwoHouseholds() {
    await migrateWithRetry();
    const a = createHousehold('Husstand A');
    const b = createHousehold('Husstand B');
    const { year: y, week: w } = isoWeekAndYear(NOW);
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

/* ───────── Round 4, fund 1: removal hits only the current ISO week ───────── */

describe('round 4 fund 1: Fjern writes only to the current ISO week', () => {
  /* Round 5 (fund 6): explicit week — Date is frozen at NOW (2026-12-13,
     ISO week 50) so the seeded "current" week and the week the actions
     compute internally can never straddle a week boundary mid-run.
     Only Date is faked; timers stay real for withRetry. */
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const { year, week } = isoWeekAndYear(NOW);
  const otherYearWeek = { year: year - 1, week: 1 };

  async function seedSameOfferInTwoWeeks(currentStatus: 'new' | 'locked' = 'new') {
    await migrateWithRetry();
    const household = createHousehold('Runde 4 fjern-husstand');
    const scope = withHousehold(household.id);
    const shared = makeOffer({ sourceId: 'round4-shared' });
    scope.weeks.create({
      year: otherYearWeek.year,
      week_number: otherYearWeek.week,
      offers: JSON.stringify([shared]),
    });
    scope.weeks.create({
      year,
      week_number: week,
      status: currentStatus,
      offers: JSON.stringify([shared]),
    });
    return { household, scope, shared };
  }

  function identityOf(offer: Offer) {
    return {
      store: offer.store,
      itemKey: offer.itemKey,
      validFrom: offer.validFrom,
      validTo: offer.validTo,
    };
  }

  it('removing in the current week leaves the other week byte-identical', async () => {
    const { household, scope, shared } = await seedSameOfferInTwoWeeks();
    const otherBefore = scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers;

    const removed = await withRetry(() => removeOffer(household.id, identityOf(shared)));
    expect(removed.ok).toBe(true);

    expect(scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers).toBe(
      otherBefore,
    );
    const currentOffers = parseStoredOffers(scope.weeks.getByYearWeek(year, week)?.offers ?? '').offers;
    expect(currentOffers.map((o) => offerIdentity(o))).not.toContain(offerIdentity(shared));
    /* Round 6 fund 2: the flattened read no longer resurrects the other
       week's untouched copy — the removal tombstone in the current week
       hides that identity, so the list and Fjern talk about the same post. */
    if (!removed.ok) throw new Error('expected ok');
    expect(removed.offers.map((o) => offerIdentity(o))).not.toContain(offerIdentity(shared));
  });

  /* Round 7 fund 2 supersedes the original expectation here: a post that
     only exists in another week is shown by the flattened read, so Fjern
     must work on it — via a tombstone in the current week (the only row
     written), leaving the other week byte-identical. */
  it('removing an offer that only exists in another week tombstones it in the current week; the other week stays byte-identical', async () => {
    await migrateWithRetry();
    const household = createHousehold('Runde 4 fjern-anden-uge');
    const scope = withHousehold(household.id);
    const otherOnly = makeOffer({ itemKey: 'kun-anden-uge', sourceId: 'round4-other-only' });
    scope.weeks.create({
      year: otherYearWeek.year,
      week_number: otherYearWeek.week,
      offers: JSON.stringify([otherOnly]),
    });
    scope.weeks.create({ year, week_number: week, offers: JSON.stringify([]) });
    const otherBefore = scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers;

    const removed = await withRetry(() => removeOffer(household.id, identityOf(otherOnly)));
    expect(removed.ok).toBe(true);
    if (!removed.ok) throw new Error('expected ok');
    expect(removed.offers.map((o) => offerIdentity(o))).not.toContain(offerIdentity(otherOnly));
    expect(scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers).toBe(
      otherBefore,
    );
    const reread = collectWeekOffersDetailed(scope.weeks.list(), NOW);
    expect(reread.offers.map((o) => offerIdentity(o))).not.toContain(offerIdentity(otherOnly));
  });

  it('a locked current week rejects removal without writing anywhere', async () => {
    const { household, scope, shared } = await seedSameOfferInTwoWeeks('locked');
    const otherBefore = scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers;
    const currentBefore = scope.weeks.getByYearWeek(year, week)?.offers;

    const removed = await withRetry(() => removeOffer(household.id, identityOf(shared)));
    expect(removed.ok).toBe(false);
    if (removed.ok) throw new Error('expected failure');
    expect(removed.errors.join('\n')).toContain('låst');
    expect(scope.weeks.getByYearWeek(otherYearWeek.year, otherYearWeek.week)?.offers).toBe(
      otherBefore,
    );
    expect(scope.weeks.getByYearWeek(year, week)?.offers).toBe(currentBefore);
  });
});

/* ───────── Round 4, fund 2: import never clobbers price or importedAt ───────── */

describe('round 4 fund 2: field-wise merge preserves price and importedAt', () => {
  /* Round 5 (fund 6): explicit week (Date frozen at NOW) — see round 3
     fund 1 above. */
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  it('an incoming null price keeps the existing (manual) price', () => {
    const manual = makeOffer({ source: 'manual', provenance: 'user-entered', priceOre: 2795 });
    const priceless = makeOffer({ priceOre: null, label: 'Hel kylling' });
    const merged = mergeOffers([manual], [priceless]);
    expect(merged).toHaveLength(1);
    expect(merged[0].priceOre).toBe(2795);
  });

  it('an incoming missing (undefined) price keeps the existing price', () => {
    const existing = makeOffer({ priceOre: 3995 });
    const incoming = { ...makeOffer(), priceOre: undefined } as unknown as Offer;
    const merged = mergeOffers([existing], [incoming]);
    expect(merged[0].priceOre).toBe(3995);
  });

  it('a real incoming price still wins (correction)', () => {
    const merged = mergeOffers([makeOffer({ priceOre: 3995 })], [makeOffer({ priceOre: 3495 })]);
    expect(merged).toHaveLength(1);
    expect(merged[0].priceOre).toBe(3495);
  });

  it('importedAt is preserved on re-import of the same identity', () => {
    const first = makeOffer({ importedAt: '2026-12-13T09:00:00.000Z' });
    const reimported = makeOffer({ importedAt: '2026-12-13T18:45:00.000Z', priceOre: 3495 });
    const merged = mergeOffers([first], [reimported]);
    expect(merged).toHaveLength(1);
    expect(merged[0].importedAt).toBe('2026-12-13T09:00:00.000Z');
    expect(merged[0].priceOre).toBe(3495);
  });

  it('only a new identity gets its own (fresh) importedAt', () => {
    const fresh = makeOffer({
      itemKey: 'ny-vare',
      sourceId: 'round4-fresh',
      importedAt: '2026-12-13T18:45:00.000Z',
    });
    const merged = mergeOffers([makeOffer()], [fresh]);
    const kept = merged.find((o) => o.itemKey === 'ny-vare');
    expect(kept?.importedAt).toBe('2026-12-13T18:45:00.000Z');
  });

  it('through the actions: a priceless re-import keeps the manual price and the first importedAt', async () => {
    await migrateWithRetry();
    const household = createHousehold('Runde 4 merge-husstand');
    const scope = withHousehold(household.id);
    const { year: y, week: w } = isoWeekAndYear(NOW);
    scope.weeks.create({ year: y, week_number: w });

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
    expect(added.ok).toBe(true);
    const manualStamp = (added.ok ? added.offers : []).find((o) => o.itemKey === 'kylling')?.importedAt;
    expect(manualStamp).toBeTruthy();

    /* Same identity, no price, no importedAt in the JSON (validateImport
       stamps a fresh one) — the stored row must not change price or stamp. */
    const priceless = validOfferJson({ priceOre: undefined, importedAt: undefined });
    delete priceless.priceOre;
    delete priceless.importedAt;
    const imported = await withRetry(() =>
      importOffers(household.id, JSON.stringify([priceless])),
    );
    expect(imported.ok).toBe(true);

    const stored = parseStoredOffers(scope.weeks.getByYearWeek(y, w)?.offers ?? '').offers;
    expect(stored).toHaveLength(1);
    expect(stored[0].priceOre).toBe(3995);
    expect(stored[0].importedAt).toBe(manualStamp);
  });
});

/* ───────── Round 4, fund 3: Danish calendar day governs status and week ───────── */

describe('round 4 fund 3: Danish day (Europe/Copenhagen), not UTC', () => {
  /* 2026-10-24T22:30Z is 00:30 CEST on Sunday 2026-10-25 — the night the
     clocks go back. The UTC day is still the 24th. */
  const dstStartNight = new Date('2026-10-24T22:30:00.000Z');

  it('danishDay gives the Danish day at 00:30 across the DST transition', () => {
    expect(danishDay(dstStartNight)).toBe('2026-10-25');
    expect(dstStartNight.toISOString().slice(0, 10)).toBe('2026-10-24');
    /* Spring: 2026-03-29T23:30Z is 01:30 CEST on Monday 2026-03-30. */
    expect(danishDay(new Date('2026-03-29T23:30:00.000Z'))).toBe('2026-03-30');
  });

  it('statusOf uses the Danish day: starting today is current, expired yesterday is expired', () => {
    const startingToday = makeOffer({ validFrom: '2026-10-25', validTo: '2026-10-25' });
    expect(statusOf(startingToday, dstStartNight)).toBe('current');

    const expiredYesterday = makeOffer({ validFrom: '2026-10-19', validTo: '2026-10-24' });
    expect(statusOf(expiredYesterday, dstStartNight)).toBe('expired');
    expect(isCurrent(expiredYesterday, dstStartNight)).toBe(false);
  });

  it('isoWeekAndYear uses the Danish day: 00:30 Monday Danish is the new week, not the UTC Sunday', () => {
    /* 2026-10-25T23:30Z is 00:30 CET on Monday 2026-10-26 (week 44);
       the UTC day is Sunday 2026-10-25 (week 43). */
    expect(danishDay(new Date('2026-10-25T23:30:00.000Z'))).toBe('2026-10-26');
    expect(isoWeekAndYear(new Date('2026-10-25T23:30:00.000Z'))).toEqual({ year: 2026, week: 44 });
    expect(isoWeekAndYear(dstStartNight)).toEqual({ year: 2026, week: 43 });
  });
});

/* ───────── Round 4, fund 4: no household is created by a GET ───────── */

describe('round 4 fund 4: /tilbud creates no household on GET', () => {
  it('with zero households the page shows the neutral state with a /setup link and writes nothing', async () => {
    await migrateWithRetry();
    expect(listHouseholds()).toHaveLength(0);

    /* Round 5 (fund 3): weeks rows are counted too, before/after render —
       migrate() may run, but no household or week rows are created. */
    const countWeeks = (): number =>
      (getDb().$client.prepare('SELECT COUNT(*) AS c FROM weeks').get() as { c: number }).c;
    const weeksBefore = countWeeks();
    expect(weeksBefore).toBe(0);

    const tree = await withRetry(() => TilbudPage({ searchParams: Promise.resolve({}) }));
    const elements = collectElements(tree);
    expect(elementsNamed(elements, 'OfferEditor')).toHaveLength(0);
    expect(anchorHrefs(elements)).toContain('/setup');

    /* The GET itself created no household row and no week rows. */
    expect(listHouseholds()).toHaveLength(0);
    expect(countWeeks()).toBe(weeksBefore);
  });

  it('the page source no longer calls ensureHousehold', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'app', 'tilbud', 'page.tsx'), 'utf8');
    expect(source).not.toContain('ensureHousehold');
    expect(source).toContain("selection.kind === 'none'");
    expect(source).toContain('href="/setup"');
    /* Round 5 (fund 3): the comment promises only that no household/week
       rows are created — migrate() still runs on this GET. */
    expect(source).toContain('ingen husstands-/ugerækker oprettes');
    expect(source).not.toContain('no database write happens here');
  });
});

/* ───────── Round 5, fund 1: a manual entry keeps its provenance on merge ───────── */

describe('round 5 fund 1: merge preserves user-entered source/provenance', () => {
  it('an imported offer merging into a manual one does not re-stamp source/provenance', () => {
    const manual = makeOffer({
      source: 'manual',
      provenance: 'user-entered',
      sourceId: 'manual:round5-1',
      priceOre: 2795,
      importedAt: '2026-12-13T09:00:00.000Z',
    });
    const incoming = makeOffer({
      priceOre: 3495,
      label: 'Hel kylling, rettet pris',
      importedAt: '2026-12-13T18:45:00.000Z',
    });
    const merged = mergeOffers([manual], [incoming]);
    expect(merged).toHaveLength(1);
    expect(merged[0].source).toBe('manual');
    expect(merged[0].provenance).toBe('user-entered');
    /* The import still lands its corrections, and importedAt is kept. */
    expect(merged[0].priceOre).toBe(3495);
    expect(merged[0].label).toBe('Hel kylling, rettet pris');
    expect(merged[0].importedAt).toBe('2026-12-13T09:00:00.000Z');
  });

  it('through the actions: importing over a manual entry keeps manual source/provenance', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    try {
      await migrateWithRetry();
      const household = createHousehold('Runde 5 proveniens-husstand');
      const scope = withHousehold(household.id);
      const { year: y, week: w } = isoWeekAndYear(NOW);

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
      expect(added.ok).toBe(true);

      const imported = await withRetry(() =>
        importOffers(household.id, JSON.stringify([validOfferJson({ priceOre: 3495 })])),
      );
      expect(imported.ok).toBe(true);

      const stored = parseStoredOffers(scope.weeks.getByYearWeek(y, w)?.offers ?? '').offers;
      expect(stored).toHaveLength(1);
      expect(stored[0].source).toBe('manual');
      expect(stored[0].provenance).toBe('user-entered');
      expect(stored[0].priceOre).toBe(3495);
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ───────── Round 5, fund 2: one Danish week calculation for both paths ───────── */

describe('round 5 fund 2: browserstate and tilbud agree on the Danish week', () => {
  /* Round 6 fund 4: pin the process timezone to UTC for this suite. On a
     Europe/Copenhagen host the old local-time week calculation and the
     Danish one give the same answer, so without the pin this test cannot
     catch a regression that stops delegating — under UTC the local day
     still lags the Danish day at these instants. */
  beforeEach(() => {
    vi.stubEnv('TZ', 'UTC');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('the local timezone is pinned to UTC, where the local week disagrees', () => {
    expect(process.env.TZ).toBe('UTC');
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC');
    /* 23:30Z is still Sunday the 25th locally in UTC (ISO week 43), but
       already 00:30 Monday the 26th in Denmark (week 44) — the delegation
       must follow Denmark, not the pinned local zone. */
    const at = new Date('2026-10-25T23:30:00.000Z');
    expect(at.getDate()).toBe(25);
    expect(at.getDay()).toBe(0);
    expect(browserIsoWeekAndYear(at)).toEqual({ year: 2026, week: 44 });
    expect(isoWeekAndYear(at)).toEqual({ year: 2026, week: 44 });
  });

  /* Danish midnight ±30 min, winter (CET, UTC+1) and summer (CEST, UTC+2):
     00:30 Danish Monday is already the new ISO week, 23:30 Danish Sunday
     is still the old one — on a UTC server the local day lags behind. */
  const cases: Array<{ instant: string; expected: { year: number; week: number } }> = [
    { instant: '2026-10-25T22:30:00.000Z', expected: { year: 2026, week: 43 } },
    { instant: '2026-10-25T23:30:00.000Z', expected: { year: 2026, week: 44 } },
    { instant: '2026-07-05T21:30:00.000Z', expected: { year: 2026, week: 27 } },
    { instant: '2026-07-05T22:30:00.000Z', expected: { year: 2026, week: 28 } },
  ];

  it.each(cases)('$instant gives week $expected.week in both paths', ({ instant, expected }) => {
    const at = new Date(instant);
    expect(browserIsoWeekAndYear(at)).toEqual(expected);
    expect(isoWeekAndYear(at)).toEqual(expected);
    expect(browserIsoWeekAndYear(at)).toEqual(isoWeekAndYear(at));
  });
});

/* ───────── Round 5, fund 4: the write path never deletes items it cannot parse ───────── */

describe('round 5 fund 4: serialize preserves invalid stored items and reports them skipped', () => {
  const invalidRaw = {
    ...validOfferJson({
      itemKey: 'tofu',
      label: 'Tofu',
      priceOre: 0,
      sourceId: 'round5-tofu-bad',
      validFrom: '2026-12-13',
      validTo: '2026-12-19',
    }),
    note: 'bevares uændret',
  };

  it('serializeStoredOffers writes invalid items back unchanged and detailed reports skipped', () => {
    const valid = validOfferJson({ validFrom: '2026-12-13', validTo: '2026-12-19' });
    const existingRaw = JSON.stringify({
      lidl: { live: true, day: '', count: 2, items: [valid, invalidRaw] },
    });

    const detailed = serializeStoredOffersDetailed([makeOffer({ validFrom: '2026-12-13', validTo: '2026-12-19' })], existingRaw);
    expect(detailed.skipped).toBe(1);

    const parsed = JSON.parse(detailed.raw) as {
      lidl: { items: Array<Record<string, unknown>> };
    };
    expect(parsed.lidl.items).toHaveLength(2);
    expect(parsed.lidl.items).toContainEqual(invalidRaw);
    expect(
      parsed.lidl.items.find((item) => item.itemKey === 'kylling'),
    ).toMatchObject({ itemKey: 'kylling', priceOre: 3995 });

    /* The string form carries the same preserved raw item. */
    expect(serializeStoredOffers([makeOffer()], existingRaw)).toContain('tofu');
    expect(serializeStoredOffers([makeOffer()], existingRaw)).toContain('bevares uændret');
  });

  it('a store holding only an invalid item keeps it instead of being emptied', () => {
    const existingRaw = JSON.stringify({
      netto: { live: true, day: '', count: 1, items: [invalidRaw] },
    });
    const detailed = serializeStoredOffersDetailed([makeOffer()], existingRaw);
    expect(detailed.skipped).toBe(1);
    const parsed = JSON.parse(detailed.raw) as {
      netto: { items: Array<Record<string, unknown>> };
    };
    expect(parsed.netto.items).toEqual([invalidRaw]);
  });

  it('through the actions: importing another offer leaves the invalid stored item untouched', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    try {
      await migrateWithRetry();
      const household = createHousehold('Runde 5 bevar-husstand');
      const scope = withHousehold(household.id);
      const { year: y, week: w } = isoWeekAndYear(NOW);
      const valid = validOfferJson({ validFrom: '2026-12-13', validTo: '2026-12-19' });
      scope.weeks.create({
        year: y,
        week_number: w,
        offers: JSON.stringify({
          lidl: { live: true, day: '', count: 2, items: [valid, invalidRaw] },
        }),
      });

      const imported = await withRetry(() =>
        importOffers(
          household.id,
          JSON.stringify([
            validOfferJson({
              store: 'rema',
              itemKey: 'ny-vare',
              label: 'Ny vare',
              sourceId: 'round5-ny-vare',
            }),
          ]),
        ),
      );
      expect(imported.ok).toBe(true);

      const storedRaw = scope.weeks.getByYearWeek(y, w)?.offers ?? '';
      const storedItems = (
        JSON.parse(storedRaw) as { lidl: { items: Array<Record<string, unknown>> } }
      ).lidl.items;
      expect(storedItems).toContainEqual(invalidRaw);

      const reparsed = parseStoredOffers(storedRaw);
      expect(reparsed.skipped).toBe(1);
      expect(reparsed.offers.map((o) => o.itemKey)).toEqual(
        expect.arrayContaining(['kylling', 'ny-vare']),
      );
      expect(reparsed.offers.map((o) => o.itemKey)).not.toContain('tofu');
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ───────── Round 5, fund 5: an empty import is refused and writes nothing ───────── */

describe('round 5 fund 5: empty import is rejected', () => {
  it('validateImport rejects [] (array, JSON text and { offers: [] }) with a clear message', () => {
    for (const empty of [[], '[]', { offers: [] }, '{"offers":[]}'] as const) {
      const result = validateImport(empty, { now: NOW });
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error('expected failure');
      expect(result.errors.join('\n')).toContain('tom import');
      expect(result.errors.join('\n')).toContain('mindst ét tilbud');
    }
  });

  it('importOffers with [] fails and creates no current-week row', async () => {
    await migrateWithRetry();
    const household = createHousehold('Runde 5 tom-import-husstand');
    const scope = withHousehold(household.id);
    expect(scope.weeks.list()).toHaveLength(0);

    const result = await withRetry(() => importOffers(household.id, '[]'));
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.errors.join('\n')).toContain('tom import');
    expect(result.errors.join('\n')).toContain('mindst ét tilbud');

    expect(scope.weeks.list()).toHaveLength(0);
  });
});

/* ───────── Round 6, fund 1: legacy `offers` never shadows the new buckets ───────── */

describe('round 6 fund 1: legacy top-level offers is normalised away on write', () => {
  it('serialize drops the legacy offers key and reading back shows the new post', () => {
    const legacyOffer = makeOffer({
      itemKey: 'gammel-vare',
      label: 'Gammel vare',
      sourceId: 'round6-gammel',
    });
    const existingRaw = JSON.stringify({ offers: [validOfferJson({ itemKey: 'gammel-vare', label: 'Gammel vare', sourceId: 'round6-gammel' })] });
    const newOffer = makeOffer({
      store: 'rema',
      itemKey: 'ny-vare',
      label: 'Ny vare',
      sourceId: 'round6-ny',
    });

    const detailed = serializeStoredOffersDetailed([legacyOffer, newOffer], existingRaw);
    const written = JSON.parse(detailed.raw) as Record<string, unknown>;
    expect(Object.hasOwn(written, 'offers')).toBe(false);

    const reparsed = parseStoredOffers(detailed.raw);
    expect(reparsed.offers.map((o) => o.itemKey)).toEqual(
      expect.arrayContaining(['gammel-vare', 'ny-vare']),
    );
  });

  it('preserved invalid buckets named constructor/toString survive (Object.hasOwn, not `in`)', () => {
    for (const bucket of ['constructor', 'toString'] as const) {
      const invalid = validOfferJson({
        store: bucket,
        priceOre: 0,
        sourceId: `round6-${bucket}`,
      });
      const detailed = serializeStoredOffersDetailed([], JSON.stringify([invalid]));
      expect(detailed.skipped).toBe(1);
      expect(detailed.raw).toContain(bucket);
      expect(detailed.raw).toContain(`round6-${bucket}`);
      const reparsed = parseStoredOffers(detailed.raw);
      expect(reparsed.offers).toHaveLength(0);
      expect(reparsed.skipped).toBe(1);
    }
  });

  it('through the actions: saving into a legacy-shaped column keeps the new post visible', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    try {
      await migrateWithRetry();
      const household = createHousehold('Runde 6 legacy-husstand');
      const scope = withHousehold(household.id);
      const { year: y, week: w } = isoWeekAndYear(NOW);
      scope.weeks.create({
        year: y,
        week_number: w,
        offers: JSON.stringify({
          offers: [
            validOfferJson({
              itemKey: 'gammel-vare',
              label: 'Gammel vare',
              sourceId: 'round6-gammel',
            }),
          ],
        }),
      });

      const added = await withRetry(() =>
        addOffer(household.id, {
          store: 'rema',
          itemKey: 'ny-vare',
          label: 'Ny vare',
          priceOre: 1995,
          validFrom: '2026-12-14',
          validTo: '2026-12-20',
        }),
      );
      expect(added.ok).toBe(true);
      if (!added.ok) throw new Error('expected ok');
      expect(added.offers.map((o) => o.itemKey)).toEqual(
        expect.arrayContaining(['gammel-vare', 'ny-vare']),
      );

      const storedRaw = scope.weeks.getByYearWeek(y, w)?.offers ?? '';
      expect(Object.hasOwn(JSON.parse(storedRaw) as Record<string, unknown>, 'offers')).toBe(false);
      const reparsed = parseStoredOffers(storedRaw);
      expect(reparsed.offers.map((o) => o.itemKey)).toEqual(
        expect.arrayContaining(['gammel-vare', 'ny-vare']),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ───────── Round 6, fund 2: the current week shadows older weeks ───────── */

describe('round 6 fund 2: current week post shadows older identical posts', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const { year, week } = isoWeekAndYear(NOW);
  const olderYearWeek = { year: year - 1, week: 1 };

  const olderOffer = makeOffer({
    label: 'Ældre kylling',
    priceOre: 2995,
    importedAt: '2026-12-01T09:00:00.000Z',
    sourceId: 'round6-aeldre',
  });
  const currentOffer = makeOffer({
    label: 'Aktuel kylling',
    priceOre: 3495,
    importedAt: '2026-12-13T09:00:00.000Z',
    sourceId: 'round6-aktuel',
  });

  it('collectWeekOffersDetailed shows one post: the current week wholesale', () => {
    const weeks = [
      { year: olderYearWeek.year, week_number: olderYearWeek.week, offers: JSON.stringify([olderOffer]) },
      { year, week_number: week, offers: JSON.stringify([currentOffer]) },
    ];
    const detailed = collectWeekOffersDetailed(weeks, NOW);
    expect(detailed.offers).toHaveLength(1);
    expect(detailed.offers[0]).toMatchObject({
      label: 'Aktuel kylling',
      priceOre: 3495,
      importedAt: '2026-12-13T09:00:00.000Z',
      sourceId: 'round6-aktuel',
    });
    /* In ascending list order the plain collect also ends on the current
       week's post alone. */
    const plain = collectStoredOffersDetailed(weeks.map((w) => w.offers));
    expect(plain.offers).toHaveLength(1);
    expect(plain.offers[0].priceOre).toBe(3495);
  });

  it('the page list shows one post and Fjern removes exactly that one; the older week stays byte-identical', async () => {
    await migrateWithRetry();
    const household = createHousehold('Runde 6 skygge-husstand');
    const scope = withHousehold(household.id);
    scope.weeks.create({
      year: olderYearWeek.year,
      week_number: olderYearWeek.week,
      offers: JSON.stringify([olderOffer]),
    });
    scope.weeks.create({
      year,
      week_number: week,
      offers: JSON.stringify([currentOffer]),
    });
    const olderBefore = scope.weeks.getByYearWeek(olderYearWeek.year, olderYearWeek.week)?.offers;

    const tree = await withRetry(() => TilbudPage({ searchParams: Promise.resolve({}) }));
    const editors = elementsNamed(collectElements(tree), 'OfferEditor');
    expect(editors).toHaveLength(1);
    const shown = editors[0].props?.initialOffers as Offer[];
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ label: 'Aktuel kylling', priceOre: 3495 });

    const removed = await withRetry(() =>
      removeOffer(household.id, {
        store: currentOffer.store,
        itemKey: currentOffer.itemKey,
        validFrom: currentOffer.validFrom,
        validTo: currentOffer.validTo,
      }),
    );
    expect(removed.ok).toBe(true);
    if (!removed.ok) throw new Error('expected ok');
    /* The post that was shown is gone from the returned list — the older
       week's copy does not resurrect under a tombstone. */
    expect(removed.offers).toHaveLength(0);

    const currentStored = parseStoredOffers(scope.weeks.getByYearWeek(year, week)?.offers ?? '').offers;
    expect(currentStored.map((o) => offerIdentity(o))).not.toContain(offerIdentity(currentOffer));
    /* Round 4 invariant preserved: the older row is never rewritten. */
    expect(scope.weeks.getByYearWeek(olderYearWeek.year, olderYearWeek.week)?.offers).toBe(olderBefore);
  });
});

/* ───────── Round 6, fund 3: skipped reaches the result and the UI ───────── */

describe('round 6 fund 3: skipped is reported, shown, and corrupt raw text preserved', () => {
  const invalidRaw = {
    ...validOfferJson({
      itemKey: 'tofu',
      label: 'Tofu',
      priceOre: 0,
      sourceId: 'round6-tofu-bad',
      validFrom: '2026-12-13',
      validTo: '2026-12-19',
    }),
    note: 'bevares uændret',
  };

  it('a wholly unreadable column counts as one skipped value', () => {
    expect(parseStoredOffers('det er ikke json {')).toEqual({ offers: [], skipped: 1 });
    expect(parseStoredOffers('42')).toEqual({ offers: [], skipped: 1 });
    expect(parseStoredOffers('')).toEqual({ offers: [], skipped: 0 });
  });

  it('through the actions: an invalid stored item reports skipped: 1 and stays in the column', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    try {
      await migrateWithRetry();
      const household = createHousehold('Runde 6 skipped-husstand');
      const scope = withHousehold(household.id);
      const { year: y, week: w } = isoWeekAndYear(NOW);
      scope.weeks.create({
        year: y,
        week_number: w,
        offers: JSON.stringify({
          lidl: {
            live: true,
            day: '',
            count: 2,
            items: [validOfferJson({ validFrom: '2026-12-13', validTo: '2026-12-19' }), invalidRaw],
          },
        }),
      });

      const imported = await withRetry(() =>
        importOffers(
          household.id,
          JSON.stringify([
            validOfferJson({ store: 'rema', itemKey: 'ny-vare', label: 'Ny vare', sourceId: 'round6-ny-vare' }),
          ]),
        ),
      );
      expect(imported.ok).toBe(true);
      if (!imported.ok) throw new Error('expected ok');
      expect(imported.skipped).toBe(1);
      expect(imported.offers.map((o) => o.itemKey)).toEqual(
        expect.arrayContaining(['kylling', 'ny-vare']),
      );

      const storedRaw = scope.weeks.getByYearWeek(y, w)?.offers ?? '';
      const lidlItems = (JSON.parse(storedRaw) as { lidl: { items: Array<Record<string, unknown>> } }).lidl.items;
      expect(lidlItems).toContainEqual(invalidRaw);
      expect(parseStoredOffers(storedRaw).skipped).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('through the actions: a corrupt column is preserved and reported, not overwritten silently', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    try {
      await migrateWithRetry();
      const household = createHousehold('Runde 6 korrupt-husstand');
      const scope = withHousehold(household.id);
      const { year: y, week: w } = isoWeekAndYear(NOW);
      scope.weeks.create({ year: y, week_number: w, offers: 'det er ikke json {' });

      const imported = await withRetry(() =>
        importOffers(household.id, JSON.stringify([validOfferJson()])),
      );
      expect(imported.ok).toBe(true);
      if (!imported.ok) throw new Error('expected ok');
      expect(imported.skipped).toBe(1);
      expect(imported.offers.map((o) => o.itemKey)).toContain('kylling');

      const storedRaw = scope.weeks.getByYearWeek(y, w)?.offers ?? '';
      expect(storedRaw).toContain('det er ikke json');
      const reparsed = parseStoredOffers(storedRaw);
      expect(reparsed.skipped).toBe(1);
      expect(reparsed.offers.map((o) => o.itemKey)).toContain('kylling');
    } finally {
      vi.useRealTimers();
    }
  });

  it('the page hands the skipped count to the editor, and the editor displays it', async () => {
    await migrateWithRetry();
    const household = createHousehold('Runde 6 skipped-ui-husstand');
    const scope = withHousehold(household.id);
    const { year: y, week: w } = isoWeekAndYear(NOW);
    scope.weeks.create({
      year: y,
      week_number: w,
      offers: JSON.stringify({
        lidl: {
          live: true,
          day: '',
          count: 2,
          items: [validOfferJson({ validFrom: '2026-12-13', validTo: '2026-12-19' }), invalidRaw],
        },
      }),
    });

    const tree = await withRetry(() => TilbudPage({ searchParams: Promise.resolve({}) }));
    const editors = elementsNamed(collectElements(tree), 'OfferEditor');
    expect(editors).toHaveLength(1);
    expect(editors[0].props?.initialSkipped).toBe(1);
    const shown = editors[0].props?.initialOffers as Offer[];
    expect(shown.map((o) => o.itemKey)).toEqual(['kylling']);

    const editor = fs.readFileSync(
      path.join(process.cwd(), 'components', 'tilbud', 'offer-editor.tsx'),
      'utf8',
    );
    expect(editor).toContain('initialSkipped');
    expect(editor).toContain('result.skipped');
    expect(editor).toContain('kunne ikke læses og blev sprunget over');
  });
});

/* ───────── Round 7, fund 1: a mixed column is read in BOTH forms ───────── */

describe('round 7 fund 1: mixed legacy + bucket column reads both forms', () => {
  const legacyValid = validOfferJson({
    itemKey: 'legacy-vare',
    label: 'Legacy vare',
    sourceId: 'round7-legacy',
  });
  const legacyInvalid = validOfferJson({
    store: 'rema',
    itemKey: 'legacy-tofu',
    label: 'Legacy tofu',
    priceOre: 0,
    sourceId: 'round7-legacy-tofu',
  });
  const bucketValid = validOfferJson({
    store: 'rema',
    itemKey: 'bucket-vare',
    label: 'Bucket vare',
    sourceId: 'round7-bucket',
  });
  const bucketInvalid = validOfferJson({
    store: 'lidl',
    itemKey: 'bucket-tofu',
    label: 'Bucket tofu',
    priceOre: 12.5,
    sourceId: 'round7-bucket-tofu',
  });
  const dupLegacy = validOfferJson({
    store: 'netto',
    itemKey: 'dup-vare',
    label: 'Dup legacy',
    priceOre: 1111,
    sourceId: 'round7-dup-legacy',
  });
  const dupBucket = validOfferJson({
    store: 'netto',
    itemKey: 'dup-vare',
    label: 'Dup bucket',
    priceOre: 2222,
    sourceId: 'round7-dup-bucket',
  });

  function mixedRaw(): string {
    return JSON.stringify({
      offers: [legacyValid, legacyInvalid, dupLegacy],
      lidl: { live: true, day: '', count: 1, items: [bucketInvalid] },
      netto: { live: true, day: '', count: 1, items: [dupBucket] },
      rema: { live: true, day: '', count: 1, items: [bucketValid] },
    });
  }

  it('parseStoredOffers merges the legacy array and the buckets, deduped on identity (bucket wins)', () => {
    const parsed = parseStoredOffers(mixedRaw());
    expect(parsed.offers.map((o) => o.itemKey)).toEqual(
      expect.arrayContaining(['legacy-vare', 'bucket-vare', 'dup-vare']),
    );
    expect(parsed.offers).toHaveLength(3);
    const dup = parsed.offers.find((o) => o.itemKey === 'dup-vare');
    expect(dup).toMatchObject({ label: 'Dup bucket', priceOre: 2222 });
    /* Invalid items in BOTH forms are counted. */
    expect(parsed.skipped).toBe(2);
  });

  it('through the actions: saving into a mixed column keeps both posts visible, drops the legacy key, preserves invalid items from both forms', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    try {
      await migrateWithRetry();
      const household = createHousehold('Runde 7 blandet-husstand');
      const scope = withHousehold(household.id);
      const { year: y, week: w } = isoWeekAndYear(NOW);
      scope.weeks.create({ year: y, week_number: w, offers: mixedRaw() });

      const added = await withRetry(() =>
        addOffer(household.id, {
          store: 'netto',
          itemKey: 'ny-vare',
          label: 'Ny vare',
          priceOre: 1995,
          validFrom: '2026-12-14',
          validTo: '2026-12-20',
        }),
      );
      expect(added.ok).toBe(true);
      if (!added.ok) throw new Error('expected ok');
      expect(added.offers.map((o) => o.itemKey)).toEqual(
        expect.arrayContaining(['legacy-vare', 'bucket-vare', 'ny-vare']),
      );
      expect(added.skipped).toBe(2);

      const storedRaw = scope.weeks.getByYearWeek(y, w)?.offers ?? '';
      expect(Object.hasOwn(JSON.parse(storedRaw) as Record<string, unknown>, 'offers')).toBe(false);
      /* Invalid items from both forms survive the write. */
      expect(storedRaw).toContain('legacy-tofu');
      expect(storedRaw).toContain('bucket-tofu');
      const reparsed = parseStoredOffers(storedRaw);
      expect(reparsed.offers.map((o) => o.itemKey)).toEqual(
        expect.arrayContaining(['legacy-vare', 'bucket-vare', 'ny-vare']),
      );
      expect(reparsed.skipped).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ───────── Round 7, fund 2: Fjern hits the row/set that actually shows ───────── */

describe('round 7 fund 2: Fjern removes a historical-only post without touching other weeks', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const { year, week } = isoWeekAndYear(NOW);
  const hist1 = { year: year - 1, week: 1 };
  const hist2 = { year: year - 1, week: 2 };

  function identityOf(offer: Offer) {
    return {
      store: offer.store,
      itemKey: offer.itemKey,
      validFrom: offer.validFrom,
      validTo: offer.validTo,
    };
  }

  it('post only in a historical week: Fjern works via a current-week tombstone, historical weeks byte-identical', async () => {
    await migrateWithRetry();
    const household = createHousehold('Runde 7 historisk-husstand');
    const scope = withHousehold(household.id);
    const historicalOnly = makeOffer({
      itemKey: 'kun-historisk',
      label: 'Kun historisk',
      sourceId: 'round7-historical-only',
    });
    const otherHistorical = makeOffer({
      itemKey: 'anden-historisk',
      label: 'Anden historisk',
      sourceId: 'round7-other-historical',
    });
    scope.weeks.create({
      year: hist1.year,
      week_number: hist1.week,
      offers: JSON.stringify([historicalOnly]),
    });
    scope.weeks.create({
      year: hist2.year,
      week_number: hist2.week,
      offers: JSON.stringify([otherHistorical]),
    });
    scope.weeks.create({ year, week_number: week, offers: JSON.stringify([]) });
    const hist1Before = scope.weeks.getByYearWeek(hist1.year, hist1.week)?.offers;
    const hist2Before = scope.weeks.getByYearWeek(hist2.year, hist2.week)?.offers;

    const removed = await withRetry(() => removeOffer(household.id, identityOf(historicalOnly)));
    expect(removed.ok).toBe(true);
    if (!removed.ok) throw new Error('expected ok');
    expect(removed.offers.map((o) => offerIdentity(o))).not.toContain(
      offerIdentity(historicalOnly),
    );
    expect(removed.offers.map((o) => o.itemKey)).toContain('anden-historisk');

    /* No other week's offers changed beyond the chosen (current) row. */
    expect(scope.weeks.getByYearWeek(hist1.year, hist1.week)?.offers).toBe(hist1Before);
    expect(scope.weeks.getByYearWeek(hist2.year, hist2.week)?.offers).toBe(hist2Before);

    /* The current week carries the tombstone shadowing the shown identity. */
    const currentRaw = scope.weeks.getByYearWeek(year, week)?.offers ?? '';
    expect(currentRaw).toContain(offerIdentity(historicalOnly));
    const reread = collectWeekOffersDetailed(scope.weeks.list(), NOW);
    expect(reread.offers.map((o) => offerIdentity(o))).not.toContain(
      offerIdentity(historicalOnly),
    );
  });

  it('post only in a historical week with no current row yet: Fjern creates the current tombstone row, historical row byte-identical', async () => {
    await migrateWithRetry();
    const household = createHousehold('Runde 7 historisk-uden-uge');
    const scope = withHousehold(household.id);
    const historicalOnly = makeOffer({
      itemKey: 'kun-historisk-2',
      label: 'Kun historisk 2',
      sourceId: 'round7-historical-only-2',
    });
    scope.weeks.create({
      year: hist1.year,
      week_number: hist1.week,
      offers: JSON.stringify([historicalOnly]),
    });
    const histBefore = scope.weeks.getByYearWeek(hist1.year, hist1.week)?.offers;
    expect(scope.weeks.getByYearWeek(year, week)).toBeNull();

    const removed = await withRetry(() => removeOffer(household.id, identityOf(historicalOnly)));
    expect(removed.ok).toBe(true);
    if (!removed.ok) throw new Error('expected ok');
    expect(removed.offers).toHaveLength(0);
    expect(scope.weeks.getByYearWeek(hist1.year, hist1.week)?.offers).toBe(histBefore);
    expect(scope.weeks.getByYearWeek(year, week)).not.toBeNull();
  });

  it('the same post in two historical weeks disappears with one Fjern', async () => {
    await migrateWithRetry();
    const household = createHousehold('Runde 7 historisk-dobbelt');
    const scope = withHousehold(household.id);
    const first = makeOffer({ label: 'Første kopi', priceOre: 1111, sourceId: 'round7-copy-1' });
    const second = makeOffer({ label: 'Anden kopi', priceOre: 2222, sourceId: 'round7-copy-2' });
    scope.weeks.create({
      year: hist1.year,
      week_number: hist1.week,
      offers: JSON.stringify([first]),
    });
    scope.weeks.create({
      year: hist2.year,
      week_number: hist2.week,
      offers: JSON.stringify([second]),
    });
    scope.weeks.create({ year, week_number: week, offers: JSON.stringify([]) });
    const hist1Before = scope.weeks.getByYearWeek(hist1.year, hist1.week)?.offers;
    const hist2Before = scope.weeks.getByYearWeek(hist2.year, hist2.week)?.offers;

    const removed = await withRetry(() => removeOffer(household.id, identityOf(first)));
    expect(removed.ok).toBe(true);
    if (!removed.ok) throw new Error('expected ok');
    expect(removed.offers.map((o) => offerIdentity(o))).not.toContain(offerIdentity(first));
    expect(scope.weeks.getByYearWeek(hist1.year, hist1.week)?.offers).toBe(hist1Before);
    expect(scope.weeks.getByYearWeek(hist2.year, hist2.week)?.offers).toBe(hist2Before);
  });

  it('an identity held by no week returns ok:false and writes nothing', async () => {
    await migrateWithRetry();
    const household = createHousehold('Runde 7 fjern-ingenting');
    const scope = withHousehold(household.id);
    const present = makeOffer({ itemKey: 'findes', sourceId: 'round7-present' });
    const missing = makeOffer({ itemKey: 'findes-ikke', sourceId: 'round7-missing' });
    scope.weeks.create({
      year: hist1.year,
      week_number: hist1.week,
      offers: JSON.stringify([present]),
    });
    scope.weeks.create({ year, week_number: week, offers: JSON.stringify([]) });
    const snapshot = () =>
      scope.weeks.list().map((row) => `${row.year}/${row.week_number}:${row.offers}`);
    const before = snapshot();

    const removed = await withRetry(() => removeOffer(household.id, identityOf(missing)));
    expect(removed.ok).toBe(false);
    expect(snapshot()).toEqual(before);
  });

  it('a locked current week still rejects a historical-only removal without writing anywhere', async () => {
    await migrateWithRetry();
    const household = createHousehold('Runde 7 historisk-laast');
    const scope = withHousehold(household.id);
    const historicalOnly = makeOffer({
      itemKey: 'kun-historisk-laast',
      sourceId: 'round7-historical-locked',
    });
    scope.weeks.create({
      year: hist1.year,
      week_number: hist1.week,
      offers: JSON.stringify([historicalOnly]),
    });
    scope.weeks.create({
      year,
      week_number: week,
      status: 'locked',
      offers: JSON.stringify([]),
    });
    const histBefore = scope.weeks.getByYearWeek(hist1.year, hist1.week)?.offers;
    const currentBefore = scope.weeks.getByYearWeek(year, week)?.offers;

    const removed = await withRetry(() => removeOffer(household.id, identityOf(historicalOnly)));
    expect(removed.ok).toBe(false);
    if (removed.ok) throw new Error('expected failure');
    expect(removed.errors.join('\n')).toContain('låst');
    expect(scope.weeks.getByYearWeek(hist1.year, hist1.week)?.offers).toBe(histBefore);
    expect(scope.weeks.getByYearWeek(year, week)?.offers).toBe(currentBefore);
  });
});

/* ───────── Round 7, fund 3: data-driven keys cannot pollute/lose the prototype ───────── */

describe('round 7 fund 3: __proto__/constructor/toString store keys are real keys', () => {
  it('a __proto__ bucket in the stored map survives serialize as a real key', () => {
    const invalid = {
      ...validOfferJson({
        store: '__proto__',
        itemKey: 'proto-vare',
        label: 'Proto vare',
        priceOre: 0,
        sourceId: 'round7-proto',
      }),
      note: 'proto-note',
    };
    const existingRaw = `{"__proto__":{"live":true,"count":1,"items":[${JSON.stringify(invalid)}]}}`;
    const detailed = serializeStoredOffersDetailed([], existingRaw);
    expect(detailed.skipped).toBe(1);
    expect(detailed.raw).toContain('proto-vare');
    const written = JSON.parse(detailed.raw) as Record<string, unknown>;
    expect(Object.hasOwn(written, '__proto__')).toBe(true);
    expect(written['__proto__']).toMatchObject({ items: [invalid] });
    const reparsed = parseStoredOffers(detailed.raw);
    expect(reparsed.offers).toHaveLength(0);
    expect(reparsed.skipped).toBe(1);
    /* Nothing leaked onto Object.prototype. */
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect((Object.prototype as Record<string, unknown>)['live']).toBeUndefined();
  });

  it.each(['__proto__', 'constructor', 'toString'] as const)(
    'a preserved invalid item stored under %s survives serialize and re-read',
    (bucket) => {
      const invalid = validOfferJson({
        store: bucket,
        itemKey: `vare-${bucket}`,
        priceOre: 0,
        sourceId: `round7-${bucket}`,
      });
      const detailed = serializeStoredOffersDetailed(
        [makeOffer()],
        JSON.stringify([invalid]),
      );
      expect(detailed.skipped).toBe(1);
      const written = JSON.parse(detailed.raw) as Record<string, unknown>;
      expect(Object.hasOwn(written, bucket)).toBe(true);
      expect(written[bucket]).toMatchObject({ items: [invalid] });
      const reparsed = parseStoredOffers(detailed.raw);
      expect(reparsed.offers.map((o) => o.itemKey)).toEqual(['kylling']);
      expect(reparsed.skipped).toBe(1);
    },
  );

  it('an offer object with store __proto__ (cast past OfferStore) is written as a real key and re-read as preserved-skipped', () => {
    const protoOffer = { ...makeOffer(), store: '__proto__' } as unknown as Offer;
    const detailed = serializeStoredOffersDetailed([protoOffer], '{}');
    const written = JSON.parse(detailed.raw) as Record<string, unknown>;
    expect(Object.hasOwn(written, '__proto__')).toBe(true);
    expect(detailed.raw).toContain('kylling');
    const reparsed = parseStoredOffers(detailed.raw);
    expect(reparsed.offers).toHaveLength(0);
    expect(reparsed.skipped).toBe(1);
  });

  it('through the actions: a __proto__ bucket in the column survives importing another offer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    try {
      await migrateWithRetry();
      const household = createHousehold('Runde 7 proto-husstand');
      const scope = withHousehold(household.id);
      const { year: y, week: w } = isoWeekAndYear(NOW);
      const invalid = validOfferJson({
        store: '__proto__',
        itemKey: 'proto-vare',
        priceOre: 0,
        sourceId: 'round7-proto-action',
      });
      scope.weeks.create({
        year: y,
        week_number: w,
        offers: `{"__proto__":{"live":true,"count":1,"items":[${JSON.stringify(invalid)}]}}`,
      });

      const imported = await withRetry(() =>
        importOffers(
          household.id,
          JSON.stringify([
            validOfferJson({ store: 'rema', itemKey: 'ny-vare', label: 'Ny vare', sourceId: 'round7-proto-ny' }),
          ]),
        ),
      );
      expect(imported.ok).toBe(true);
      if (!imported.ok) throw new Error('expected ok');
      expect(imported.skipped).toBe(1);

      const storedRaw = scope.weeks.getByYearWeek(y, w)?.offers ?? '';
      expect(Object.hasOwn(JSON.parse(storedRaw) as Record<string, unknown>, '__proto__')).toBe(
        true,
      );
      expect(storedRaw).toContain('proto-vare');
      const reparsed = parseStoredOffers(storedRaw);
      expect(reparsed.offers.map((o) => o.itemKey)).toEqual(['ny-vare']);
      expect(reparsed.skipped).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ───────── Round 7, fund 4: unknown fields on valid posts survive ───────── */

describe('round 7 fund 4: unknown fields (note/flyerDay) on valid posts are preserved', () => {
  const withExtras = {
    ...validOfferJson(),
    note: 'bevar mig',
    flyerDay: 'man',
  };

  it('validateImport keeps note/flyerDay on the normalized offer', () => {
    const result = validateImport([withExtras], { now: NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    const offer = result.offers[0] as unknown as Record<string, unknown>;
    expect(offer.note).toBe('bevar mig');
    expect(offer.flyerDay).toBe('man');
    expect(offer.priceOre).toBe(3995);
  });

  it('serialize merges known fields into the original item: a corrected price wins, unknown fields survive', () => {
    const existingRaw = JSON.stringify({
      lidl: { live: true, day: '', count: 1, items: [withExtras] },
    });
    const detailed = serializeStoredOffersDetailed([makeOffer({ priceOre: 2222 })], existingRaw);
    expect(detailed.skipped).toBe(0);
    const written = JSON.parse(detailed.raw) as {
      lidl: { items: Array<Record<string, unknown>> };
    };
    expect(written.lidl.items).toHaveLength(1);
    expect(written.lidl.items[0]).toMatchObject({
      itemKey: 'kylling',
      priceOre: 2222,
      note: 'bevar mig',
      flyerDay: 'man',
    });
  });

  it('mergeOffers keeps previous unknown fields when the re-import carries none', () => {
    const previous = {
      ...makeOffer(),
      note: 'gammel note',
      flyerDay: 'tir',
    } as unknown as Offer;
    const merged = mergeOffers([previous], [makeOffer({ priceOre: 3495 })]);
    expect(merged).toHaveLength(1);
    expect(merged[0].priceOre).toBe(3495);
    const offer = merged[0] as unknown as Record<string, unknown>;
    expect(offer.note).toBe('gammel note');
    expect(offer.flyerDay).toBe('tir');
  });

  it('serialize reports skipped for an unknown field that cannot be represented in JSON', () => {
    const offer = { ...makeOffer(), note: () => 'x' } as unknown as Offer;
    const detailed = serializeStoredOffersDetailed([offer], '{}');
    expect(detailed.skipped).toBe(1);
    const written = JSON.parse(detailed.raw) as {
      lidl: { items: Array<Record<string, unknown>> };
    };
    expect(written.lidl.items[0]).toMatchObject({ itemKey: 'kylling', priceOre: 3995 });
    expect(Object.hasOwn(written.lidl.items[0], 'note')).toBe(false);
  });

  it('through the actions: a stored valid post with note/flyerDay keeps them after saving another offer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    try {
      await migrateWithRetry();
      const household = createHousehold('Runde 7 felter-husstand');
      const scope = withHousehold(household.id);
      const { year: y, week: w } = isoWeekAndYear(NOW);
      scope.weeks.create({
        year: y,
        week_number: w,
        offers: JSON.stringify({
          lidl: { live: true, day: '', count: 1, items: [withExtras] },
        }),
      });

      const added = await withRetry(() =>
        addOffer(household.id, {
          store: 'rema',
          itemKey: 'ny-vare',
          label: 'Ny vare',
          priceOre: 1295,
          validFrom: '2026-12-14',
          validTo: '2026-12-20',
        }),
      );
      expect(added.ok).toBe(true);

      const storedRaw = scope.weeks.getByYearWeek(y, w)?.offers ?? '';
      const written = JSON.parse(storedRaw) as {
        lidl: { items: Array<Record<string, unknown>> };
      };
      const stored = written.lidl.items.find((item) => item.itemKey === 'kylling');
      expect(stored).toMatchObject({ note: 'bevar mig', flyerDay: 'man' });
      const reparsed = parseStoredOffers(storedRaw);
      const offer = reparsed.offers.find((o) => o.itemKey === 'kylling') as unknown as
        | Record<string, unknown>
        | undefined;
      expect(offer?.note).toBe('bevar mig');
      expect(offer?.flyerDay).toBe('man');
    } finally {
      vi.useRealTimers();
    }
  });

  it('through the actions: importing a new post with note/flyerDay stores those fields', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    try {
      await migrateWithRetry();
      const household = createHousehold('Runde 7 import-felter-husstand');
      const scope = withHousehold(household.id);
      const { year: y, week: w } = isoWeekAndYear(NOW);
      scope.weeks.create({ year: y, week_number: w });

      const imported = await withRetry(() =>
        importOffers(household.id, JSON.stringify([withExtras])),
      );
      expect(imported.ok).toBe(true);

      const storedRaw = scope.weeks.getByYearWeek(y, w)?.offers ?? '';
      expect(storedRaw).toContain('bevar mig');
      expect(storedRaw).toContain('man');
      const reparsed = parseStoredOffers(storedRaw);
      const offer = reparsed.offers.find((o) => o.itemKey === 'kylling') as unknown as
        | Record<string, unknown>
        | undefined;
      expect(offer?.note).toBe('bevar mig');
      expect(offer?.flyerDay).toBe('man');
    } finally {
      vi.useRealTimers();
    }
  });
});
