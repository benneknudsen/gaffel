import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addOffer, importOffers, removeOffer } from '../app/tilbud/actions';
import TilbudPage from '../app/tilbud/page';
import {
  OwnershipError,
  backfillOffersFromWeeks,
  createHousehold,
  getDb,
  listHouseholds,
  migrate,
  withHousehold,
  type NewOffer,
} from '../lib/db';
import { buildPlan, planStats, seedWeek, setup0 } from '../lib/gaffel-state';
import {
  canGenerateFromOffers,
  genToastFor,
  offersFromRealOffers,
  offersInWeekRange,
  plannedWeekRange,
  plannedWeeksRange,
  provenanceBlocksModel,
  resolveHouseholdSelection,
  selForWeek,
  validateStep,
  withRealOffers,
} from '../lib/gaffel-weekflow';
import { isoWeekAndYear as browserIsoWeekAndYear } from '../lib/import/browserstate';
import {
  newOfferFromOffer,
  offerFromRecord,
  parseOfferIdentityString,
  parseStoredOffers,
  validateImport,
  validateTombstone,
} from '../lib/tilbud/import';
import {
  danishDay,
  isCurrent,
  isoWeekAndYear,
  isoWeekRange,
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

function makeNewOffer(overrides: Partial<NewOffer> = {}): NewOffer {
  return {
    store: 'lidl',
    item_key: 'kylling',
    label: 'Hel kylling',
    price_ore: 3995,
    valid_from: '2026-12-14',
    valid_to: '2026-12-20',
    imported_at: '2026-12-13T09:00:00.000Z',
    source: 'json',
    source_id: 'test-kylling-1',
    provenance: 'user-imported',
    raw_json: JSON.stringify(validOfferJson()),
    ...overrides,
  };
}

/* Seed an offers-table row directly (the table-world equivalent of the old
   weeks.offers fixtures). */
function seedOfferRecord(householdId: string, offer: Offer): void {
  withHousehold(householdId).offers.upsert(newOfferFromOffer(offer));
}

function listOffers(householdId: string): Offer[] {
  return withHousehold(householdId).offers.list().map(offerFromRecord);
}

/* Seed a pre-#25 legacy week row: its offers blob lives in the dead
   weeks.offers column, which the repository no longer writes (weeks.create
   strips `offers`, #25 round 9 fund 4) — so backfill fixtures insert the
   row directly, exactly as a database written before the offers table
   existed holds it. */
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

/* test/db.test.ts briefly writes a broken migration into a temp copy of
   db/migrations/ while test files run in parallel; retry through that
   window instead of racing it (same helper pattern as test/setup.test.ts). */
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

/* Simulate a pre-backfill database (round 4, fund 6): the marker written
   by the empty-db migrate above — or by a successful backfill run itself —
   is removed so the next migrate()/direct backfill actually replays. */
function resetBackfillMarker(): void {
  getDb()
    .$client.prepare("DELETE FROM _migrations WHERE version = 'backfill-offers-v1'")
    .run();
}

/* Walk a server component's returned element tree without rendering the
   client islands (which need a browser/router). The page-local
   HouseholdChooser is a plain function component with no hooks, so it is
   invoked directly to expose its links. */
interface ElementLike {
  type: unknown;
  props: Record<string, unknown> | null;
}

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

describe('validateImport (criterion 1)', () => {
  it('accepts a valid array and normalises origin fields', () => {
    const result = validateImport([validOfferJson()], { now: NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.offers).toHaveLength(1);
    expect(result.offers[0]).toMatchObject({
      store: 'lidl',
      item_key: 'kylling',
      label: 'Hel kylling',
      price_ore: 3995,
      valid_from: '2026-12-14',
      valid_to: '2026-12-20',
      imported_at: '2026-12-13T09:00:00.000Z',
      source: 'json',
      source_id: 'test-kylling-1',
      provenance: 'user-imported',
    });
    expect(result.skipped).toBe(0);
    expect(result.droppedFields).toEqual([]);
  });

  it('accepts a missing price as an unknown price (null), stamped with now when importedAt is absent', () => {
    const withoutPrice = validOfferJson({ priceOre: undefined, importedAt: undefined });
    const result = validateImport([withoutPrice], { now: NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.offers[0].price_ore).toBeNull();
    expect(result.offers[0].imported_at).toBe(NOW.toISOString());
  });

  it('rejects priceOre 12.5 with the concrete path', () => {
    const result = validateImport([validOfferJson({ priceOre: 12.5 })], { now: NOW });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.errors.join('\n')).toContain('offers[0].priceOre: skal være heltal i øre');
    expect(result.skipped).toBe(1);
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

    const reloaded = listOffers(household.id);
    expect(reloaded).toHaveLength(2);
    expect(scope.offers.list()).toHaveLength(2);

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
    expect(listOffers(household.id)).toHaveLength(2);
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
    expect(source).toContain('.offers.listValid(');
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

  it('parseStoredOffers preserves a price-invalid item as a NULL-price row and reports it', () => {
    const valid = validOfferJson({ validFrom: '2026-12-13', validTo: '2026-12-19' });
    const invalid = validOfferJson({
      itemKey: 'tofu',
      label: 'Tofu',
      priceOre: 0,
      sourceId: 'test-tofu-bad',
    });
    const parsed = parseStoredOffers(JSON.stringify([valid, invalid]));
    /* Round 9: a post that fails only on its price is preserved (not
       skipped) as a NULL-price row with its original JSON; `skipped` now
       counts only posts that cannot be preserved at all. */
    expect(parsed.skipped).toBe(0);
    expect(parsed.offers).toHaveLength(1);
    expect(parsed.offers[0].itemKey).toBe('kylling');
    expect(parsed.preservedInvalid).toHaveLength(1);
    expect(parsed.preservedInvalid[0]).toMatchObject({
      store: 'lidl',
      item_key: 'tofu',
      label: 'Tofu',
      price_ore: null,
      valid_from: '2026-12-14',
      valid_to: '2026-12-20',
    });
    expect(JSON.parse(parsed.preservedInvalid[0].raw_json ?? '{}').priceOre).toBe(0);
    expect(parsed.invalidItems).toHaveLength(1);
    expect(parsed.invalidItems[0].identity).toBe('lidl|tofu|2026-12-14|2026-12-20');
    expect(parsed.invalidItems[0].preservedRow).not.toBeNull();
  });

  it('parseStoredOffers reads the stored map shape item by item', () => {
    const valid = validOfferJson({ validFrom: '2026-12-13', validTo: '2026-12-19' });
    const invalid = validOfferJson({ itemKey: 'tofu', priceOre: 12.5, sourceId: 'test-tofu-bad-2' });
    const raw = JSON.stringify({ lidl: { live: true, day: '', count: 2, items: [valid, invalid] } });
    const parsed = parseStoredOffers(raw);
    expect(parsed.offers).toHaveLength(1);
    expect(parsed.preservedInvalid).toHaveLength(1);
    expect(parsed.skipped).toBe(0);
  });

  it('parseStoredOffers counts a wholly unreadable column as one skipped value', () => {
    expect(parseStoredOffers('det er ikke json {')).toMatchObject({ offers: [], skipped: 1 });
    expect(parseStoredOffers('det er ikke json {').invalidItems).toHaveLength(1);
    expect(parseStoredOffers('42')).toMatchObject({ offers: [], skipped: 1 });
    expect(parseStoredOffers('')).toMatchObject({ offers: [], skipped: 0 });
    expect(parseStoredOffers('').invalidItems).toEqual([]);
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
    expect(source).toContain('withRealOffers(plannedState, offers, plannedRange)');
    expect(source).toContain('plannedWeekRange(plannedState.week)');
  });
});

/* ───────── Household selection: explicit, never by index ───────── */

describe('household is selected explicitly, never by index', () => {
  async function seedTwoHouseholds() {
    await migrateWithRetry();
    const a = createHousehold('Husstand A');
    const b = createHousehold('Husstand B');
    seedOfferRecord(a.id, makeOffer({ itemKey: 'a-vare', label: 'A tilbud', sourceId: 'round3-a' }));
    seedOfferRecord(b.id, makeOffer({ itemKey: 'b-vare', label: 'B tilbud', sourceId: 'round3-b' }));
    return { a, b };
  }

  function offersSnapshot(aId: string, bId: string): string {
    return JSON.stringify([aId, bId].map((id) => withHousehold(id).offers.list()));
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
    const { a, b } = await seedTwoHouseholds();

    const treeB = await withRetry(() =>
      TilbudPage({ searchParams: Promise.resolve({ husstand: b.id }) }),
    );
    const editors = elementsNamed(collectElements(treeB), 'OfferEditor');
    expect(editors).toHaveLength(1);
    expect(editors[0].props?.householdId).toBe(b.id);
    const initialOffers = editors[0].props?.initialOffers as Offer[];
    expect(initialOffers.map((o) => o.label)).toEqual(['B tilbud']);

    /* What the editor submits: the household id it was handed by the page. */
    const aBefore = JSON.stringify(withHousehold(a.id).offers.list());
    const written = await withRetry(() =>
      importOffers(
        String(editors[0].props?.householdId ?? ''),
        JSON.stringify([
          validOfferJson({ itemKey: 'b-ny', label: 'B ny', sourceId: 'round3-b-ny' }),
        ]),
      ),
    );
    expect(written.ok).toBe(true);
    expect(listOffers(b.id).map((o) => o.itemKey)).toEqual(
      expect.arrayContaining(['b-vare', 'b-ny']),
    );
    expect(JSON.stringify(withHousehold(a.id).offers.list())).toBe(aBefore);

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

/* ───────── Danish calendar day governs status and week ───────── */

describe('Danish day (Europe/Copenhagen), not UTC', () => {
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

/* ───────── No household is created by a GET ───────── */

describe('/tilbud creates no household on GET', () => {
  it('with zero households the page shows the neutral state with a /setup link and writes nothing', async () => {
    await migrateWithRetry();
    expect(listHouseholds()).toHaveLength(0);

    const countRows = (table: string): number =>
      (getDb().$client.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
    const weeksBefore = countRows('weeks');
    const offersBefore = countRows('offers');
    expect(weeksBefore).toBe(0);
    expect(offersBefore).toBe(0);

    const tree = await withRetry(() => TilbudPage({ searchParams: Promise.resolve({}) }));
    const elements = collectElements(tree);
    expect(elementsNamed(elements, 'OfferEditor')).toHaveLength(0);
    expect(anchorHrefs(elements)).toContain('/setup');

    /* The GET itself created no household, week or offer rows. */
    expect(listHouseholds()).toHaveLength(0);
    expect(countRows('weeks')).toBe(weeksBefore);
    expect(countRows('offers')).toBe(offersBefore);
  });

  it('the page source no longer calls ensureHousehold', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'app', 'tilbud', 'page.tsx'), 'utf8');
    expect(source).not.toContain('ensureHousehold');
    expect(source).toContain("selection.kind === 'none'");
    expect(source).toContain('href="/setup"');
    /* The comment promises only that no household/week rows are created —
       migrate() still runs on this GET. */
    expect(source).toContain('ingen husstands-/ugerækker oprettes');
    expect(source).not.toContain('no database write happens here');
  });
});

/* ───────── An empty import is refused and writes nothing ───────── */

describe('empty import is rejected', () => {
  it('validateImport rejects [] (array, JSON text and { offers: [] }) with a clear message', () => {
    for (const empty of [[], '[]', { offers: [] }, '{"offers":[]}'] as const) {
      const result = validateImport(empty, { now: NOW });
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error('expected failure');
      expect(result.errors.join('\n')).toContain('tom import');
      expect(result.errors.join('\n')).toContain('mindst ét tilbud');
    }
  });

  it('importOffers with [] fails and writes no offers', async () => {
    await migrateWithRetry();
    const household = createHousehold('Tom-import-husstand');
    const scope = withHousehold(household.id);

    const result = await withRetry(() => importOffers(household.id, '[]'));
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.errors.join('\n')).toContain('tom import');
    expect(result.errors.join('\n')).toContain('mindst ét tilbud');

    expect(scope.offers.list()).toHaveLength(0);
    expect(scope.weeks.list()).toHaveLength(0);
  });
});

/* ───────── Danish week agreement, pinned to UTC ───────── */

describe('browserstate and tilbud agree on the Danish week', () => {
  /* Pin the process timezone to UTC for this suite. On a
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

/* ───────── Migration 0002 + backfill from weeks.offers ───────── */

describe('migration and backfill: mixed valid/invalid blob becomes table rows', () => {
  it('migrate() backfills the valid posts, preserves unknown fields in raw_json, leaves weeks.offers unchanged, and a second run inserts nothing', async () => {
    await migrateWithRetry();
    const household = createHousehold('Backfill-husstand');
    const scope = withHousehold(household.id);

    const validWithNote = { ...validOfferJson(), note: 'bevar mig', flyerDay: 'man' };
    const invalid = validOfferJson({
      itemKey: 'tofu',
      label: 'Tofu',
      priceOre: 0,
      sourceId: 'backfill-tofu-bad',
    });
    const blob = JSON.stringify({
      lidl: { live: true, day: '', count: 2, items: [validWithNote, invalid] },
    });
    seedLegacyWeek(scope.householdId, 2026, 51, blob);
    expect(scope.weeks.getByYearWeek(2026, 51)?.offers).toBe(blob);
    expect(scope.offers.list()).toHaveLength(0);

    /* Simulate a pre-backfill database: the marker from the first migrate
       (run on the empty database) is removed, so the next migrate() runs
       the backfill against the seeded blob. */
    getDb()
      .$client.prepare("DELETE FROM _migrations WHERE version = 'backfill-offers-v1'")
      .run();

    const applied = migrate();
    expect(applied.applied).toHaveLength(0);

    const rows = scope.offers.list();
    /* Round 9: the price-0 post is no longer dropped — it is preserved as
       a NULL-price row (its bad price survives only inside raw_json). */
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      household_id: household.id,
      store: 'lidl',
      item_key: 'kylling',
      label: 'Hel kylling',
      price_ore: 3995,
      valid_from: '2026-12-14',
      valid_to: '2026-12-20',
      imported_at: '2026-12-13T09:00:00.000Z',
      source: 'json',
      source_id: 'test-kylling-1',
      provenance: 'user-imported',
    });
    expect(rows[1]).toMatchObject({
      store: 'lidl',
      item_key: 'tofu',
      label: 'Tofu',
      price_ore: null,
    });
    expect(JSON.parse(rows[1].raw_json ?? '{}').priceOre).toBe(0);
    /* Unknown fields survive in raw_json, never lost. */
    const rawParsed = JSON.parse(rows[0].raw_json ?? '{}') as Record<string, unknown>;
    expect(rawParsed.note).toBe('bevar mig');
    expect(rawParsed.flyerDay).toBe('man');

    /* The dead column is untouched by the backfill. */
    expect(scope.weeks.getByYearWeek(2026, 51)?.offers).toBe(blob);

    const marker = getDb()
      .$client.prepare("SELECT version FROM _migrations WHERE version = 'backfill-offers-v1'")
      .get();
    expect(marker).toBeTruthy();

    /* Idempotent: a second migrate() inserts nothing, and a direct
       backfill call after the marker is the already-applied no-op
       (round 4, fund 6) — households 0, nothing logged. */
    migrate();
    expect(scope.offers.list()).toHaveLength(2);
    const direct = backfillOffersFromWeeks();
    expect(direct).toEqual({
      inserted: 0,
      updated: 0,
      skipped: 0,
      households: 0,
      skippedBecause: 'already-applied',
    });
    expect(scope.offers.list()).toHaveLength(2);
  });
});

/* ───────── Identity: upsert updates, new period inserts ───────── */

describe('offers identity: same store+item+period updates instead of duplicating', () => {
  it('upsert on the same identity keeps one row (same id and created_at) with the corrected fields', async () => {
    await migrateWithRetry();
    const household = createHousehold('Identitet-husstand');
    const scope = withHousehold(household.id);

    const first = scope.offers.upsert(makeNewOffer());
    const second = scope.offers.upsert(
      makeNewOffer({ price_ore: 3495, label: 'Hel kylling, rettet pris', imported_at: '2026-12-13T18:45:00.000Z' }),
    );

    expect(scope.offers.list()).toHaveLength(1);
    expect(second.id).toBe(first.id);
    expect(second.created_at).toBe(first.created_at);
    expect(second.price_ore).toBe(3495);
    expect(second.label).toBe('Hel kylling, rettet pris');
    /* Round 9: imported_at is preserved on the same identity (the old
       mergeOffers rule) — a re-import does not restamp it. */
    expect(second.imported_at).toBe(first.imported_at);
    expect(second.imported_at).toBe('2026-12-13T09:00:00.000Z');
  });

  it('a different validity period is a new row', async () => {
    await migrateWithRetry();
    const household = createHousehold('Identitet-periode-husstand');
    const scope = withHousehold(household.id);

    scope.offers.upsert(makeNewOffer());
    const later = scope.offers.upsert(
      makeNewOffer({ valid_from: '2026-12-21', valid_to: '2026-12-27', price_ore: 4495, source_id: 'test-kylling-2' }),
    );

    expect(scope.offers.list()).toHaveLength(2);
    expect(later.valid_from).toBe('2026-12-21');
  });

  it('listValid returns only overlapping periods, newest valid_to first', async () => {
    await migrateWithRetry();
    const household = createHousehold('ListValid-husstand');
    const scope = withHousehold(household.id);
    scope.offers.upsert(makeNewOffer());
    scope.offers.upsert(
      makeNewOffer({ item_key: 'tofu', source_id: 'lv-tofu', valid_from: '2026-11-01', valid_to: '2026-11-07' }),
    );

    const valid = scope.offers.listValid('2026-12-14', '2026-12-20');
    expect(valid.map((r) => r.item_key)).toEqual(['kylling']);

    const all = scope.offers.list();
    expect(all.map((r) => r.item_key)).toEqual(['kylling', 'tofu']);
  });
});

/* ───────── Provenance: manual stays manual on import ───────── */

describe('provenance: a manual entry never becomes user-imported on import', () => {
  it('repository upsert preserves user-entered source/provenance while landing the correction', async () => {
    await migrateWithRetry();
    const household = createHousehold('Proveniens-husstand');
    const scope = withHousehold(household.id);

    scope.offers.upsert(
      makeNewOffer({ source: 'manual', provenance: 'user-entered', source_id: 'manual:1', price_ore: 2795 }),
    );
    const after = scope.offers.upsert(makeNewOffer({ price_ore: 3495, label: 'Hel kylling, rettet pris' }));

    expect(scope.offers.list()).toHaveLength(1);
    expect(after.source).toBe('manual');
    expect(after.provenance).toBe('user-entered');
    expect(after.price_ore).toBe(3495);
    expect(after.label).toBe('Hel kylling, rettet pris');
  });

  it('through the actions: importing over a manual entry keeps manual source/provenance', async () => {
    await migrateWithRetry();
    const household = createHousehold('Proveniens-action-husstand');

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

    const rows = withHousehold(household.id).offers.list();
    expect(rows).toHaveLength(1);
    expect(rows[0].source).toBe('manual');
    expect(rows[0].provenance).toBe('user-entered');
    expect(rows[0].price_ore).toBe(3495);
  });
});

/* ───────── Deletion: household-scoped, hard delete ───────── */

describe('offers.remove is household-scoped', () => {
  it('removing A\'s post throws OwnershipError for B, returns false for a missing id, and leaves B untouched', async () => {
    await migrateWithRetry();
    const a = createHousehold('Slet-husstand A');
    const b = createHousehold('Slet-husstand B');
    const scopeA = withHousehold(a.id);
    const scopeB = withHousehold(b.id);

    const aRow = scopeA.offers.upsert(makeNewOffer({ price_ore: 1111 }));
    const bRow = scopeB.offers.upsert(makeNewOffer({ price_ore: 2222 }));

    expect(() => scopeB.offers.remove(aRow.id)).toThrow(OwnershipError);
    expect(scopeA.offers.list().map((r) => r.id)).toEqual([aRow.id]);

    expect(scopeA.offers.remove('findes-ikke')).toBe(false);

    expect(scopeA.offers.remove(aRow.id)).toBe(true);
    expect(scopeA.offers.list()).toHaveLength(0);
    /* B's identical-identity row is untouched. */
    expect(scopeB.offers.list().map((r) => r.id)).toEqual([bRow.id]);
    expect(scopeB.offers.list()[0].price_ore).toBe(2222);
  });

  it('through the actions: removeOffer by identity deletes the row; removing again fails cleanly', async () => {
    await migrateWithRetry();
    const household = createHousehold('Slet-action-husstand');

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
    expect(withHousehold(household.id).offers.list()).toHaveLength(1);

    const removed = await withRetry(() =>
      removeOffer(household.id, {
        store: 'lidl',
        itemKey: 'kylling',
        validFrom: '2026-12-14',
        validTo: '2026-12-20',
      }),
    );
    expect(removed.ok).toBe(true);
    if (!removed.ok) throw new Error('expected ok');
    expect(removed.offers).toHaveLength(0);
    expect(withHousehold(household.id).offers.list()).toHaveLength(0);

    const again = await withRetry(() =>
      removeOffer(household.id, {
        store: 'lidl',
        itemKey: 'kylling',
        validFrom: '2026-12-14',
        validTo: '2026-12-20',
      }),
    );
    expect(again.ok).toBe(false);
    if (again.ok) throw new Error('expected failure');
    expect(again.errors.join('\n')).toContain('ikke fundet');
  });
});

/* ───────── The new write path never touches weeks.offers ───────── */

describe('weeks.offers is dead data for the new write path', () => {
  it('add/import/remove leave every weeks row byte-identical and create no week rows', async () => {
    await migrateWithRetry();
    const household = createHousehold('Ugerækker-urørt-husstand');
    const scope = withHousehold(household.id);

    const blob = JSON.stringify({ lidl: { live: true, day: 'man', count: 1, items: [validOfferJson()] } });
    seedLegacyWeek(scope.householdId, 2026, 51, blob);
    const snapshot = () => scope.weeks.list().map((w) => `${w.year}/${w.week_number}:${w.offers}`);
    const before = snapshot();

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
    expect(snapshot()).toEqual(before);

    const imported = await withRetry(() =>
      importOffers(household.id, JSON.stringify([validOfferJson({ itemKey: 'ny-vare', sourceId: 'urørt-ny' })])),
    );
    expect(imported.ok).toBe(true);
    expect(snapshot()).toEqual(before);

    const removed = await withRetry(() =>
      removeOffer(household.id, {
        store: 'rema',
        itemKey: 'salsiccia',
        validFrom: '2026-12-14',
        validTo: '2026-12-20',
      }),
    );
    expect(removed.ok).toBe(true);
    expect(snapshot()).toEqual(before);
    expect(scope.weeks.list()).toHaveLength(1);
  });

  it('actions create no week row when the household has none', async () => {
    await migrateWithRetry();
    const household = createHousehold('Ingen-ugerække-husstand');
    const scope = withHousehold(household.id);
    expect(scope.weeks.list()).toHaveLength(0);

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
    expect(scope.weeks.list()).toHaveLength(0);
    expect(scope.offers.list()).toHaveLength(1);
  });
});

/* ───────── /uge/start plan path: removed offer, zero current, no demo ───────── */

describe('/uge/start plan path reads listValid from the same table as /tilbud', () => {
  it('after removing the only offer there are 0 current offers in the plan path (no demo fallback)', async () => {
    await migrateWithRetry();
    const household = createHousehold('Planvej-husstand');
    const scope = withHousehold(household.id);
    /* The planned week (46), not today: status is measured against it. */
    const { from, to } = plannedWeekRange(46);

    seedOfferRecord(
      household.id,
      makeOffer({ validFrom: from, validTo: to, sourceId: 'plan-current' }),
    );

    const before = scope.offers.listValid(from, to).map(offerFromRecord);
    expect(summarizeOffers(before, { from, to }).current).toHaveLength(1);
    const liveBefore = offersFromRealOffers(before, { from, to });
    expect(Object.values(liveBefore).some((entry) => entry.live)).toBe(true);

    const removed = await withRetry(() =>
      removeOffer(household.id, {
        store: 'lidl',
        itemKey: 'kylling',
        validFrom: from,
        validTo: to,
      }),
    );
    expect(removed.ok).toBe(true);

    const after = scope.offers.listValid(from, to).map(offerFromRecord);
    expect(after).toHaveLength(0);
    expect(summarizeOffers(after, { from, to }).current).toEqual([]);
    const liveAfter = offersFromRealOffers(after, { from, to });
    for (const entry of Object.values(liveAfter)) {
      expect(entry.live).toBe(false);
      expect(entry.count).toBe(0);
    }
    const clean = withRealOffers(seedWeek(46, setup0()), after, { from, to });
    expect(selForWeek(clean)).toEqual([]);
    expect(canGenerateFromOffers('avis', summarizeOffers(after, { from, to }).current.length)).toBe(false);
  });

  it('the page source reads offers.listValid and feeds the same offers to the plan seed', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'app', 'uge', 'start', 'page.tsx'),
      'utf8',
    );
    expect(source).toContain('.offers.listValid(fetchRange.from, fetchRange.to)');
    expect(source).toContain('plannedWeekRange(plannedState.week)');
    expect(source).toContain('withRealOffers(plannedState, offers, plannedRange)');
    expect(source).not.toContain('collectStoredOffers');
    expect(source).not.toContain('.weeks.list()');
    expect(source).not.toContain('currentWeekRange');
  });
});

/* ───────── Unknown fields survive import in raw_json ───────── */

describe('unknown fields (note/flyerDay) are preserved, never lost', () => {
  const withExtras = { ...validOfferJson(), note: 'bevar mig', flyerDay: 'man' };

  it('validateImport reports them as droppedFields and keeps their values in raw_json', () => {
    const result = validateImport([withExtras], { now: NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.droppedFields).toEqual(['flyerDay', 'note']);
    const rawParsed = JSON.parse(result.offers[0].raw_json ?? '{}') as Record<string, unknown>;
    expect(rawParsed.note).toBe('bevar mig');
    expect(rawParsed.flyerDay).toBe('man');
    expect(result.offers[0].price_ore).toBe(3995);
  });

  it('through the actions: importing a post with note/flyerDay stores those fields in raw_json', async () => {
    await migrateWithRetry();
    const household = createHousehold('Felter-husstand');

    const imported = await withRetry(() =>
      importOffers(household.id, JSON.stringify([withExtras])),
    );
    expect(imported.ok).toBe(true);

    const rows = withHousehold(household.id).offers.list();
    expect(rows).toHaveLength(1);
    expect(rows[0].raw_json).toContain('bevar mig');
    expect(rows[0].raw_json).toContain('man');
    const offer = offerFromRecord(rows[0]);
    expect(offerIdentity(offer)).toBe('lidl|kylling|2026-12-14|2026-12-20');
  });
});

/* ───────── Import skipped: validation result, all-or-nothing ───────── */

describe('import validation reports skipped and writes nothing on failure', () => {
  it('one invalid item fails the import with skipped=1, concrete errors, and no rows written', async () => {
    await migrateWithRetry();
    const household = createHousehold('Skipped-husstand');

    const payload = JSON.stringify([
      validOfferJson(),
      validOfferJson({ itemKey: 'tofu', label: 'Tofu', priceOre: 0, sourceId: 'skipped-tofu' }),
    ]);
    const result = await withRetry(() => importOffers(household.id, payload));
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.errors.join('\n')).toContain('offers[1].priceOre: skal være heltal i øre');
    expect(result.skipped).toBe(1);
    expect(withHousehold(household.id).offers.list()).toHaveLength(0);

    /* The same count is available directly from validateImport. */
    const direct = validateImport(payload, { now: NOW });
    expect(direct.ok).toBe(false);
    if (direct.ok) throw new Error('expected failure');
    expect(direct.skipped).toBe(1);
    expect(direct.offers).toHaveLength(1);
  });

  it('the editor still surfaces skipped from results', () => {
    const editor = fs.readFileSync(
      path.join(process.cwd(), 'components', 'tilbud', 'offer-editor.tsx'),
      'utf8',
    );
    expect(editor).toContain('initialSkipped');
    expect(editor).toContain('result.skipped');
    expect(editor).toContain('kunne ikke læses og blev sprunget over');
  });
});

/* ───────── Round 9, funds 1+2: backfill follows the old read model ───────── */

describe('backfill last-wins in ascending week order (funds 1+2)', () => {
  function blobWithItems(items: unknown[]): string {
    return JSON.stringify({ lidl: { live: true, day: '', count: items.length, items } });
  }

  it('a corrected price in week 50 merges over the week-49 post (fund 2: same rules as upsertOffer)', async () => {
    await migrateWithRetry();
    const household = createHousehold('Sidste-vinder-husstand');
    const scope = withHousehold(household.id);

    const w49blob = blobWithItems([
      validOfferJson({ priceOre: 3995, label: 'Hel kylling', sourceId: 'w49-kylling' }),
    ]);
    const w50blob = blobWithItems([
      validOfferJson({
        priceOre: 2995,
        label: 'Hel kylling, rettet pris',
        sourceId: 'w50-kylling',
        importedAt: '2026-12-14T09:00:00.000Z',
      }),
    ]);
    seedLegacyWeek(scope.householdId, 2026, 49, w49blob);
    seedLegacyWeek(scope.householdId, 2026, 50, w50blob);

    resetBackfillMarker();
    const result = backfillOffersFromWeeks();
    expect(result).toMatchObject({ inserted: 1, updated: 1, households: 1, skipped: 0 });

    const rows = scope.offers.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      price_ore: 2995,
      label: 'Hel kylling, rettet pris',
      source_id: 'w50-kylling',
      /* Fund 2: imported_at of the same identity is preserved by the common
         merge — the week-49 post's stamp, not the week-50 re-import's. */
      imported_at: '2026-12-13T09:00:00.000Z',
    });
    /* And listValid (the /uge/start read) sees only the corrected price. */
    expect(scope.offers.listValid('2026-12-14', '2026-12-20').map((r) => r.price_ore)).toEqual([
      2995,
    ]);
    /* The dead column is untouched by the backfill. */
    expect(scope.weeks.getByYearWeek(2026, 49)?.offers).toBe(w49blob);
    expect(scope.weeks.getByYearWeek(2026, 50)?.offers).toBe(w50blob);
  });

  it('a tombstone in a later week deletes the identity; a still later week may restore it', async () => {
    await migrateWithRetry();
    const household = createHousehold('Tombstone-husstand');
    const scope = withHousehold(household.id);
    const identity = 'lidl|kylling|2026-12-14|2026-12-20';

    seedLegacyWeek(scope.householdId, 2026, 49, blobWithItems([validOfferJson({ priceOre: 3995 })]));
    seedLegacyWeek(
      scope.householdId,
      2026,
      50,
      JSON.stringify({
        lidl: { live: false, day: '', count: 0, items: [], removedIdentities: [identity] },
      }),
    );

    resetBackfillMarker();
    backfillOffersFromWeeks();
    expect(scope.offers.list()).toHaveLength(0);
    expect(scope.offers.listValid('2026-12-14', '2026-12-20')).toHaveLength(0);
    /* parseStoredOffers hands the tombstones out for the order to hold. */
    const parsed = parseStoredOffers(
      JSON.stringify({ lidl: { items: [], removedIdentities: [identity] } }),
    );
    expect(parsed.removedIdentities).toEqual([identity]);

    /* A post in an even later week restores the identity. */
    seedLegacyWeek(
      scope.householdId,
      2026,
      51,
      blobWithItems([
        validOfferJson({ priceOre: 2995, label: 'Hel kylling, genoprettet', sourceId: 'w51-kylling' }),
      ]),
    );
    /* The first run wrote the marker (fund 6), so replaying the restored
       week needs the marker reset — a bare re-run is a no-op by design. */
    resetBackfillMarker();
    const again = backfillOffersFromWeeks();
    expect(again.inserted).toBe(1);
    const rows = scope.offers.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ price_ore: 2995, label: 'Hel kylling, genoprettet' });
  });
});

/* ───────── Round 9, fund 6: invalid posts preserved or counted+logged ───────── */

describe('backfill preserves price-invalid posts and counts the unusable (fund 6)', () => {
  it('price 0 ends as a NULL-price row with raw JSON kept; an unknown store is skipped and logged', async () => {
    await migrateWithRetry();
    const household = createHousehold('Bevar-ugyldig-husstand');
    const scope = withHousehold(household.id);

    const priceZero = validOfferJson({
      itemKey: 'tofu',
      label: 'Tofu',
      priceOre: 0,
      sourceId: 'r9-tofu-0',
      note: 'bevar mig',
    });
    const unknownStore = validOfferJson({
      store: 'spar',
      itemKey: 'mystisk',
      label: 'Mystisk vare',
      priceOre: 1995,
      sourceId: 'r9-spar',
    });
    const blob = JSON.stringify({
      lidl: { live: true, day: '', count: 2, items: [priceZero, unknownStore] },
    });
    seedLegacyWeek(scope.householdId, 2026, 51, blob);

    resetBackfillMarker();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const result = backfillOffersFromWeeks();
      expect(result).toMatchObject({ inserted: 1, households: 1, skipped: 1 });
    } finally {
      const logged = warn.mock.calls.map((call) => String(call[0] ?? '')).join('\n');
      warn.mockRestore();
      expect(logged).toContain('[offers-backfill] skipped unusable offer');
      expect(logged).toContain('spar|mystisk|2026-12-14|2026-12-20');
      expect(logged).toContain(household.id);
    }

    const rows = scope.offers.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      store: 'lidl',
      item_key: 'tofu',
      label: 'Tofu',
      price_ore: null,
    });
    const rawParsed = JSON.parse(rows[0].raw_json ?? '{}') as Record<string, unknown>;
    expect(rawParsed.priceOre).toBe(0);
    expect(rawParsed.note).toBe('bevar mig');
    /* The unknown-store post is nowhere in the table. */
    expect(rows.some((r) => r.store === 'spar')).toBe(false);
  });
});

/* ───────── Round 9, fund 3: priceless re-import never erases a price ───────── */

describe('upsert merge: price, imported_at and raw_json survive a priceless re-import (fund 3)', () => {
  it('price_ore null keeps the known price, imported_at is preserved, raw_json merges key-wise', async () => {
    await migrateWithRetry();
    const household = createHousehold('Prisbevar-husstand');
    const scope = withHousehold(household.id);

    const first = scope.offers.upsert(
      makeNewOffer({
        price_ore: 3995,
        raw_json: JSON.stringify({ note: 'bevar mig', priceOre: 3995 }),
      }),
    );
    const second = scope.offers.upsert(
      makeNewOffer({
        price_ore: null,
        label: 'Hel kylling, rettet label',
        imported_at: '2026-12-13T18:45:00.000Z',
        raw_json: JSON.stringify({ flyerDay: 'man', priceOre: null }),
      }),
    );

    expect(second.id).toBe(first.id);
    expect(second.price_ore).toBe(3995);
    expect(second.imported_at).toBe(first.imported_at);
    expect(second.label).toBe('Hel kylling, rettet label');
    const rawParsed = JSON.parse(second.raw_json ?? '{}') as Record<string, unknown>;
    expect(rawParsed.note).toBe('bevar mig'); // unknown field from before survives
    expect(rawParsed.flyerDay).toBe('man'); // new key lands on top
    expect(rawParsed.priceOre).toBeNull(); // new value wins where both carry the key
    expect(scope.offers.list()).toHaveLength(1);
  });

  it('the other way round: a priceless first post takes the price of a later priced re-import', async () => {
    await migrateWithRetry();
    const household = createHousehold('Pris-fra-reimport-husstand');
    const scope = withHousehold(household.id);

    scope.offers.upsert(
      makeNewOffer({ price_ore: null, raw_json: JSON.stringify({ note: 'kun kendt fra før' }) }),
    );
    const after = scope.offers.upsert(
      makeNewOffer({ price_ore: 2995, raw_json: JSON.stringify({ priceOre: 2995 }) }),
    );

    expect(after.price_ore).toBe(2995);
    const rawParsed = JSON.parse(after.raw_json ?? '{}') as Record<string, unknown>;
    expect(rawParsed.note).toBe('kun kendt fra før');
    expect(rawParsed.priceOre).toBe(2995);
  });
});

/* ───────── Round 9, fund 4: the repository enforces the invariants ───────── */

describe('offers.upsert validates like validateImport (fund 4)', () => {
  it('rejects invalid posts naming the field, writes nothing, and saves a valid post unchanged', async () => {
    await migrateWithRetry();
    const household = createHousehold('Valider-husstand');
    const scope = withHousehold(household.id);

    const cases: Array<{ overrides: Partial<NewOffer>; field: RegExp }> = [
      { overrides: { price_ore: 0 }, field: /price_ore/ },
      { overrides: { price_ore: 12.5 }, field: /price_ore/ },
      { overrides: { price_ore: -100 }, field: /price_ore/ },
      { overrides: { store: 'spar' }, field: /store/ },
      { overrides: { store: '' }, field: /store/ },
      { overrides: { valid_from: '2026-12-20', valid_to: '2026-12-14' }, field: /valid_to/ },
      { overrides: { valid_from: '' }, field: /valid_from/ },
      { overrides: { valid_to: 'snart' }, field: /valid_to/ },
      { overrides: { provenance: 'scrapet-fra-tredjepart' }, field: /provenance/ },
      { overrides: { label: '' }, field: /label/ },
      { overrides: { label: '   ' }, field: /label/ },
      { overrides: { item_key: '' }, field: /item_key/ },
      { overrides: { item_key: '  ' }, field: /item_key/ },
    ];
    for (const { overrides, field } of cases) {
      expect(() => scope.offers.upsert(makeNewOffer(overrides))).toThrow(field);
    }
    expect(scope.offers.list()).toHaveLength(0);

    /* A valid post is saved unchanged, column for column. */
    const valid = makeNewOffer({
      label: 'Hel kylling, uændret',
      raw_json: JSON.stringify({ note: 'bevar mig', priceOre: 3995 }),
    });
    const saved = scope.offers.upsert(valid);
    expect(saved).toMatchObject({
      household_id: household.id,
      store: valid.store,
      item_key: valid.item_key,
      label: valid.label,
      price_ore: valid.price_ore,
      valid_from: valid.valid_from,
      valid_to: valid.valid_to,
      imported_at: valid.imported_at,
      source: valid.source,
      source_id: valid.source_id,
      provenance: valid.provenance,
      raw_json: valid.raw_json,
    });
    expect(scope.offers.list()).toHaveLength(1);
  });
});

/* ───────── Round 3, fund 1: the planned week, not today ───────── */

describe('round 3 fund 1: /uge/start uses the planned week, not today', () => {
  it('plannedWeekRange gives Monday..Sunday for ISO weeks 45–47 (2026) and the fetch span covers all three', () => {
    expect(plannedWeekRange(45)).toEqual({ from: '2026-11-02', to: '2026-11-08' });
    expect(plannedWeekRange(46)).toEqual({ from: '2026-11-09', to: '2026-11-15' });
    expect(plannedWeekRange(47)).toEqual({ from: '2026-11-16', to: '2026-11-22' });
    expect(plannedWeeksRange()).toEqual({ from: '2026-11-02', to: '2026-11-22' });
    /* ISO week 1 of 2026 starts on Monday 2025-12-29. */
    expect(isoWeekRange(2026, 1)).toEqual({ from: '2025-12-29', to: '2026-01-04' });
  });

  it('an offer valid in week 46 is visible when week 46 is planned and invisible in week 45', () => {
    const week46Offer = makeOffer({ validFrom: '2026-11-09', validTo: '2026-11-15' });

    expect(offersInWeekRange([week46Offer], plannedWeekRange(46))).toHaveLength(1);
    expect(offersInWeekRange([week46Offer], plannedWeekRange(45))).toHaveLength(0);

    /* Status measured against the planned week: */
    expect(statusOf(week46Offer, plannedWeekRange(46))).toBe('current');
    expect(statusOf(week46Offer, plannedWeekRange(45))).toBe('expired');
    expect(offersFromRealOffers([week46Offer], plannedWeekRange(46)).lidl.live).toBe(true);
    expect(offersFromRealOffers([week46Offer], plannedWeekRange(45)).lidl.live).toBe(false);

    const clean45 = withRealOffers(seedWeek(45, setup0()), [week46Offer], plannedWeekRange(45));
    expect(clean45.offers.lidl).toEqual({ live: false, day: '', count: 0 });
    /* And planning week 46 selects the shop holding the week-46 offer. */
    const clean46 = withRealOffers(seedWeek(46, setup0()), [week46Offer], plannedWeekRange(46));
    expect(selForWeek(clean46)).toEqual(['lidl']);
  });

  it('an offer valid today but not in week 45 does not make a shop live in week 45', () => {
    /* 2026-12-13 is "today" for this suite (NOW) — week 50, not week 45. */
    const todayOffer = makeOffer({ validFrom: '2026-12-07', validTo: '2026-12-13' });
    expect(statusOf(todayOffer, NOW)).toBe('current'); // sanity: current today
    expect(statusOf(todayOffer, plannedWeekRange(45))).toBe('expired');
    expect(offersFromRealOffers([todayOffer], plannedWeekRange(45)).lidl.live).toBe(false);
    expect(offersInWeekRange([todayOffer], plannedWeekRange(45))).toHaveLength(0);
  });

  it('historical planned-week offers are readable via listValid on the planned range', async () => {
    await migrateWithRetry();
    const household = createHousehold('Planlagt-uge-husstand');
    const scope = withHousehold(household.id);
    seedOfferRecord(
      household.id,
      makeOffer({
        itemKey: 'uge46-vare',
        label: 'Uge 46 vare',
        validFrom: '2026-11-09',
        validTo: '2026-11-15',
        sourceId: 'fund1-w46',
      }),
    );
    seedOfferRecord(
      household.id,
      makeOffer({
        itemKey: 'dags-vare',
        label: 'Dags vare',
        validFrom: '2026-12-07',
        validTo: '2026-12-13',
        sourceId: 'fund1-today',
      }),
    );

    const range46 = plannedWeekRange(46);
    const range45 = plannedWeekRange(45);
    expect(scope.offers.listValid(range46.from, range46.to).map((r) => r.item_key)).toEqual([
      'uge46-vare',
    ]);
    expect(scope.offers.listValid(range45.from, range45.to)).toHaveLength(0);
    /* The server fetch span (all plannable weeks) sees the week-46 offer
       but still not today's: */
    const span = plannedWeeksRange();
    expect(scope.offers.listValid(span.from, span.to).map((r) => r.item_key)).toEqual([
      'uge46-vare',
    ]);
  });

  it('page and view measure against the planned week — no today-based range, no new Date() in the view', () => {
    const page = fs.readFileSync(path.join(process.cwd(), 'app', 'uge', 'start', 'page.tsx'), 'utf8');
    expect(page).not.toContain('currentWeekRange');
    expect(page).toContain('plannedWeekRange(plannedState.week)');
    expect(page).toContain('.offers.listValid(fetchRange.from, fetchRange.to)');

    const view = fs.readFileSync(path.join(process.cwd(), 'components', 'week-start-view.tsx'), 'utf8');
    expect(view).not.toContain('new Date()');
    expect(view).toContain('plannedWeekRange(weekState.week)');
    expect(view).toContain('offersInWeekRange(offers, plannedRange)');
    expect(view).toContain('statusOf(offer, plannedRange)');
  });
});

/* ───────── Round 3, fund 2: backfill merges like upsertOffer ───────── */

describe('round 3 fund 2: backfill merges instead of overwriting', () => {
  function blobWithItems(items: unknown[]): string {
    return JSON.stringify({ lidl: { live: true, day: '', count: items.length, items } });
  }

  it('week 50 priceless/manual-overriding post keeps week-49 price, note, imported_at and user-entered provenance', async () => {
    await migrateWithRetry();
    const household = createHousehold('Flet-backfill-husstand');
    const scope = withHousehold(household.id);

    const w49 = validOfferJson({
      priceOre: 2990,
      note: 'bevar mig',
      source: 'manual',
      provenance: 'user-entered',
      sourceId: 'w49-manual',
      importedAt: '2026-12-01T09:00:00.000Z',
    });
    const w50 = validOfferJson({
      priceOre: undefined,
      label: 'Hel kylling, omskrevet',
      source: 'json',
      provenance: 'user-imported',
      sourceId: 'w50-json',
      importedAt: '2026-12-08T09:00:00.000Z',
    });
    seedLegacyWeek(scope.householdId, 2026, 49, blobWithItems([w49]));
    seedLegacyWeek(scope.householdId, 2026, 50, blobWithItems([w50]));

    resetBackfillMarker();
    const result = backfillOffersFromWeeks();
    expect(result).toMatchObject({ inserted: 1, updated: 1, households: 1, skipped: 0 });

    const rows = scope.offers.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      price_ore: 2990, // COALESCE: priceless re-import keeps the known price
      label: 'Hel kylling, omskrevet', // incoming label still lands
      imported_at: '2026-12-01T09:00:00.000Z', // preserved, not restamped
      source: 'manual', // user-entered never restamped to json/user-imported
      provenance: 'user-entered',
      source_id: 'w50-json', // incoming source_id when set
    });
    const rawParsed = JSON.parse(rows[0].raw_json ?? '{}') as Record<string, unknown>;
    expect(rawParsed.note).toBe('bevar mig'); // old key survives the merge
    expect(rawParsed.priceOre).toBeNull(); // new key lands on top
  });
});

/* ───────── Round 3, fund 3: a re-run never overwrites user corrections ───────── */

describe('round 3 fund 3: backfill re-run leaves user corrections alone', () => {
  it('correcting the price via the repository, then re-running backfill, keeps the correction and reports skipped', async () => {
    await migrateWithRetry();
    const household = createHousehold('Genkoersel-husstand');
    const scope = withHousehold(household.id);

    const blob = JSON.stringify({
      lidl: {
        live: true,
        day: '',
        count: 1,
        items: [validOfferJson({ priceOre: 3995 })],
      },
    });
    seedLegacyWeek(scope.householdId, 2026, 51, blob);

    resetBackfillMarker();
    const first = backfillOffersFromWeeks();
    expect(first).toMatchObject({ inserted: 1, updated: 0, skipped: 0 });
    expect(scope.offers.list()[0].price_ore).toBe(3995);

    /* The user corrects the price through /tilbud (repository upsert). */
    scope.offers.upsert(
      makeNewOffer({ price_ore: 1995, source: 'manual', provenance: 'user-entered', source_id: 'manual:correction' }),
    );
    expect(scope.offers.list()[0].price_ore).toBe(1995);

    /* Round 4, fund 6: the first run wrote the marker, so the re-run is
       now the already-applied no-op — the correction survives untouched
       (previously it was the pre-existing guard that skipped the post). */
    const second = backfillOffersFromWeeks();
    expect(second).toEqual({
      inserted: 0,
      updated: 0,
      skipped: 0,
      households: 0,
      skippedBecause: 'already-applied',
    });

    const rows = scope.offers.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      price_ore: 1995,
      source: 'manual',
      provenance: 'user-entered',
    });
  });
});

/* ───────── Round 3, fund 4: migrate() surfaces the backfill result ───────── */

describe('round 3 fund 4: migrate() returns MigrationResult.backfill and counts malformed tombstones', () => {
  it('a malformed tombstone is counted in backfill.skipped and logged with household, week and identity', async () => {
    await migrateWithRetry();
    const household = createHousehold('Tombstone-malformet-husstand');
    const scope = withHousehold(household.id);

    const blob = JSON.stringify({
      lidl: {
        live: true,
        day: '',
        count: 1,
        items: [validOfferJson({ priceOre: 3995 })],
        removedIdentities: ['kylling|hel'],
      },
    });
    seedLegacyWeek(scope.householdId, 2026, 51, blob);

    /* Simulate a pre-backfill database so migrate() runs the backfill. */
    getDb()
      .$client.prepare("DELETE FROM _migrations WHERE version = 'backfill-offers-v1'")
      .run();

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let result: ReturnType<typeof migrate>;
    try {
      result = migrate();
    } finally {
      const logged = warn.mock.calls.map((call) => String(call[0] ?? '')).join('\n');
      warn.mockRestore();
      expect(logged).toContain('[offers-backfill] skipped malformed tombstone');
      expect(logged).toContain(`household=${household.id}`);
      expect(logged).toContain('week=2026-W51');
      expect(logged).toContain('identity=kylling|hel');
    }

    expect(result.backfill).toMatchObject({ inserted: 1, updated: 0, skipped: 1, households: 1 });
    expect(scope.offers.list()).toHaveLength(1);

    /* The marker now exists: a second migrate() reports an untouched backfill. */
    const again = migrate();
    expect(again.backfill).toEqual({ inserted: 0, updated: 0, households: 0, skipped: 0 });
  });
});

/* ───────── Round 3, fund 6: source/provenance consistency in code and schema ───────── */

describe('round 3 fund 6: crossed source/provenance pairs are rejected in code and by SQLite CHECKs', () => {
  it('offers.upsert rejects manual↔user-imported and json↔user-entered, naming source/provenance', async () => {
    await migrateWithRetry();
    const household = createHousehold('Kryds-proveniens-husstand');
    const scope = withHousehold(household.id);

    expect(() =>
      scope.offers.upsert(makeNewOffer({ source: 'manual', provenance: 'user-imported' })),
    ).toThrow(/source.*provenance|provenance.*source/);
    expect(() =>
      scope.offers.upsert(makeNewOffer({ source: 'json', provenance: 'user-entered' })),
    ).toThrow(/source.*provenance|provenance.*source/);
    expect(scope.offers.list()).toHaveLength(0);

    /* The paired combinations still save. */
    scope.offers.upsert(makeNewOffer({ source: 'manual', provenance: 'user-entered' }));
    expect(scope.offers.list()).toHaveLength(1);
  });

  it('a raw INSERT violating a CHECK (price, validity order, provenance, pairing) is rejected by SQLite', async () => {
    await migrateWithRetry();
    const household = createHousehold('Check-husstand');
    const sqlite = getDb().$client;
    const insert = sqlite.prepare(
      `INSERT INTO offers (id, household_id, store, item_key, label, price_ore,
         valid_from, valid_to, imported_at, source, source_id, provenance,
         raw_json, created_at, updated_at)
       VALUES (?, ?, 'lidl', 'kylling', 'Hel kylling', ?, ?, ?, ?, ?, 'test', ?, NULL, ?, ?)`,
    );
    const stamp = '2026-12-13T09:00:00.000Z';
    const run = (id: string, overrides: { price?: number | null; from?: string; to?: string; source?: string; provenance?: string } = {}) =>
      insert.run(
        id,
        household.id,
        overrides.price ?? 3995,
        overrides.from ?? '2026-12-14',
        overrides.to ?? '2026-12-20',
        stamp,
        overrides.source ?? 'json',
        overrides.provenance ?? 'user-imported',
        stamp,
        stamp,
      );

    /* Control: a valid raw row lands. */
    expect(() => run('check-ok')).not.toThrow();
    expect(() => run('check-price0', { price: 0 })).toThrow(/CHECK/i);
    expect(() => run('check-price-neg', { price: -100 })).toThrow(/CHECK/i);
    expect(() => run('check-order', { from: '2026-12-20', to: '2026-12-14' })).toThrow(/CHECK/i);
    expect(() => run('check-prov', { provenance: 'scrapet-fra-tredjepart' })).toThrow(/CHECK/i);
    expect(() => run('check-pair1', { source: 'manual', provenance: 'user-imported' })).toThrow(/CHECK/i);
    expect(() => run('check-pair2', { source: 'json', provenance: 'user-entered' })).toThrow(/CHECK/i);
    expect(withHousehold(household.id).offers.list()).toHaveLength(1);
  });
});

/* ───────── Round 4, fund 3: malformed tombstones are fully validated ───────── */

describe('round 4 fund 3: malformed tombstones counted and logged, never silent no-ops', () => {
  it('unknown store, reversed period, non-date and unreal-date tombstones each count as skipped', async () => {
    await migrateWithRetry();
    const household = createHousehold('Tombstone-validering-husstand');
    const scope = withHousehold(household.id);
    const malformed = [
      'spar|kylling|2026-11-09|2026-11-15',
      'lidl|kylling|2026-11-15|2026-11-09',
      'lidl|kylling|ikke-en-dato|2026-11-15',
      'lidl|kylling|2026-02-30|2026-03-01',
    ];
    const blob = JSON.stringify({
      lidl: {
        live: true,
        day: '',
        count: 1,
        items: [validOfferJson({ priceOre: 3995 })],
        removedIdentities: malformed,
      },
    });
    seedLegacyWeek(scope.householdId, 2026, 51, blob);

    resetBackfillMarker();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let result: ReturnType<typeof backfillOffersFromWeeks> | undefined;
    try {
      result = backfillOffersFromWeeks();
    } finally {
      const logged = warn.mock.calls.map((call) => String(call[0] ?? '')).join('\n');
      warn.mockRestore();
      expect(logged).toContain('[offers-backfill] skipped malformed tombstone');
      for (const identity of malformed) {
        expect(logged).toContain(`household=${household.id}`);
        expect(logged).toContain('week=2026-W51');
        expect(logged).toContain(`identity=${identity}`);
      }
    }

    expect(result).toMatchObject({ inserted: 1, updated: 0, skipped: 4, households: 1 });
    /* Only the valid post landed; no malformed tombstone deleted anything. */
    expect(scope.offers.list()).toHaveLength(1);
  });
});

/* ───────── Round 4, fund 4: priceless later post keeps the label ───────── */

describe('round 4 fund 4: a priceless later post without a label never degrades the label', () => {
  function blobWithItems(items: unknown[]): string {
    return JSON.stringify({ lidl: { live: true, day: '', count: items.length, items } });
  }

  it('backfill: week-50 priceless, label-less post keeps the week-49 label and price', async () => {
    await migrateWithRetry();
    const household = createHousehold('Label-bevar-husstand');
    const scope = withHousehold(household.id);

    const w49 = validOfferJson({
      label: 'Hel kylling, økologisk',
      priceOre: 3995,
      sourceId: 'label-w49',
    });
    /* label/priceOre undefined: JSON.stringify drops both keys, so the
       week-50 post genuinely carries neither a label nor a price. */
    const w50 = validOfferJson({
      label: undefined,
      priceOre: undefined,
      sourceId: 'label-w50',
    });
    seedLegacyWeek(scope.householdId, 2026, 49, blobWithItems([w49]));
    seedLegacyWeek(scope.householdId, 2026, 50, blobWithItems([w50]));

    resetBackfillMarker();
    const result = backfillOffersFromWeeks();
    expect(result).toMatchObject({ inserted: 1, updated: 1, households: 1, skipped: 0 });

    const rows = scope.offers.list();
    expect(rows).toHaveLength(1);
    expect(rows[0].label).toBe('Hel kylling, økologisk'); // not 'kylling'
    expect(rows[0].price_ore).toBe(3995);
  });

  it('repository: upsert without a label keeps existing label and price; on insert the label defaults to the item key', async () => {
    await migrateWithRetry();
    const household = createHousehold('Label-flet-husstand');
    const scope = withHousehold(household.id);

    const first = scope.offers.upsert(
      makeNewOffer({ label: 'Hel kylling, økologisk', price_ore: 3995 }),
    );
    const second = scope.offers.upsert(makeNewOffer({ label: undefined, price_ore: null }));
    expect(second.id).toBe(first.id);
    expect(second.label).toBe('Hel kylling, økologisk');
    expect(second.price_ore).toBe(3995);

    /* The defaulted form (label === item key) likewise never overwrites. */
    const third = scope.offers.upsert(makeNewOffer({ label: 'kylling', price_ore: null }));
    expect(third.label).toBe('Hel kylling, økologisk');

    /* Insert path: no label carried -> stored under the item key. */
    const inserted = scope.offers.upsert(
      makeNewOffer({
        item_key: 'tofu',
        label: undefined,
        price_ore: 1295,
        source_id: 'label-tofu-insert',
      }),
    );
    expect(inserted.label).toBe('tofu');
  });
});

/* ───────── Round 4, fund 5: CHECKs hold what the migration comment promises ───────── */

describe('round 4 fund 5: raw INSERTs cannot bypass store/label/item_key/date-shape/price invariants', () => {
  it('every violating raw row is rejected by a CHECK; a valid row and a NULL-price row land', async () => {
    await migrateWithRetry();
    const household = createHousehold('Check-r4-husstand');
    const sqlite = getDb().$client;
    const insert = sqlite.prepare(
      `INSERT INTO offers (id, household_id, store, item_key, label, price_ore,
         valid_from, valid_to, imported_at, source, source_id, provenance,
         raw_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'test-r4', ?, NULL, ?, ?)`,
    );
    const stamp = '2026-12-13T09:00:00.000Z';
    const run = (
      id: string,
      o: {
        store?: string;
        item_key?: string;
        label?: string;
        price?: number | null;
        valid_from?: string;
        valid_to?: string;
      } = {},
    ) =>
      insert.run(
        id,
        household.id,
        o.store ?? 'lidl',
        o.item_key ?? 'kylling',
        o.label ?? 'Hel kylling',
        o.price === undefined ? 3995 : o.price,
        o.valid_from ?? '2026-12-14',
        o.valid_to ?? '2026-12-20',
        stamp,
        'json',
        'user-imported',
        stamp,
        stamp,
      );

    /* Controls: a valid row and an unknown-price (NULL) row land. */
    expect(() => run('r4-ok')).not.toThrow();
    expect(() => run('r4-null-price', { price: null, item_key: 'tofu' })).not.toThrow();

    expect(() => run('r4-store', { store: 'spar' })).toThrow(/CHECK/i);
    expect(() => run('r4-label-empty', { label: '' })).toThrow(/CHECK/i);
    expect(() => run('r4-label-blank', { label: '   ' })).toThrow(/CHECK/i);
    expect(() => run('r4-itemkey-empty', { item_key: '' })).toThrow(/CHECK/i);
    expect(() => run('r4-itemkey-blank', { item_key: '  ' })).toThrow(/CHECK/i);
    expect(() => run('r4-from-shape', { valid_from: 'alle-dage' })).toThrow(/CHECK/i);
    expect(() => run('r4-to-shape', { valid_to: '20-12-2026' })).toThrow(/CHECK/i);
    expect(() => run('r4-price-ceiling', { price: 20000000 })).toThrow(/CHECK/i);
    expect(() => run('r4-price-fraction', { price: 12.5 })).toThrow(/CHECK/i);

    expect(withHousehold(household.id).offers.list()).toHaveLength(2);
  });
});

/* ───────── Round 4, fund 6: re-run must not resurrect deleted offers ───────── */

describe('round 4 fund 6: a direct re-run after the marker is a no-op and resurrects nothing', () => {
  it('migrate() applies the backfill, the household deletes the offer via the repository, and backfillOffersFromWeeks() reports already-applied', async () => {
    await migrateWithRetry();
    const household = createHousehold('Genopstandelse-husstand');
    const scope = withHousehold(household.id);

    const blob = JSON.stringify({
      lidl: {
        live: true,
        day: '',
        count: 1,
        items: [validOfferJson({ priceOre: 3995 })],
      },
    });
    seedLegacyWeek(scope.householdId, 2026, 51, blob);

    resetBackfillMarker();
    migrate();
    expect(scope.offers.list()).toHaveLength(1);

    /* The household deletes the offer through /tilbud's delete path. */
    const row = scope.offers.list()[0];
    expect(scope.offers.remove(row.id)).toBe(true);
    expect(scope.offers.list()).toHaveLength(0);

    const rerun = backfillOffersFromWeeks();
    expect(rerun).toEqual({
      inserted: 0,
      updated: 0,
      skipped: 0,
      households: 0,
      skippedBecause: 'already-applied',
    });
    expect(scope.offers.list()).toHaveLength(0);
  });
});

/* ───────── Round 5, funds 3+4: one validateTombstone, `|` in itemKey ───────── */

describe('round 5, fund 4: identities parse from the ends; store may not contain |', () => {
  it('validateTombstone parses itemKey kylling|stor from the middle parts', () => {
    expect(validateTombstone('lidl|kylling|stor|2026-12-14|2026-12-20')).toEqual({
      ok: true,
      identity: {
        store: 'lidl',
        itemKey: 'kylling|stor',
        validFrom: '2026-12-14',
        validTo: '2026-12-20',
      },
    });
    expect(parseOfferIdentityString('lidl|kylling|stor|2026-12-14|2026-12-20')).toEqual({
      store: 'lidl',
      itemKey: 'kylling|stor',
      validFrom: '2026-12-14',
      validTo: '2026-12-20',
    });
  });

  it('validateImport rejects a store containing |', () => {
    const result = validateImport([validOfferJson({ store: 'lidl|rema' })], { now: NOW });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.errors.join('\n')).toContain('offers[0].store');
  });

  it('a kylling|stor post tombstoned in a later week is deleted by the backfill too', async () => {
    await migrateWithRetry();
    const household = createHousehold('R5-pipe-backfill-husstand');
    const scope = withHousehold(household.id);
    seedLegacyWeek(
      scope.householdId,
      2026,
      5,
      JSON.stringify({
        lidl: { live: true, day: '', count: 1, items: [validOfferJson({ itemKey: 'kylling|stor' })] },
      }),
    );
    seedLegacyWeek(
      scope.householdId,
      2026,
      10,
      JSON.stringify({
        lidl: {
          live: false,
          day: '',
          count: 0,
          items: [],
          removedIdentities: ['lidl|kylling|stor|2026-12-14|2026-12-20'],
        },
      }),
    );
    resetBackfillMarker();
    const result = backfillOffersFromWeeks();
    expect(result).toMatchObject({ inserted: 0, skipped: 0, households: 1 });
    expect(scope.offers.list()).toEqual([]);
  });
});

describe('round 5, fund 3: malformed tombstones counted and logged in both paths', () => {
  it('parseStoredOffers surfaces non-string, empty and identity-less tombstones instead of filtering them', () => {
    const parsed = parseStoredOffers(
      JSON.stringify({
        lidl: {
          live: true,
          day: '',
          count: 2,
          items: [validOfferJson({ itemKey: 'tofu' }), { deleted: true }],
          removedIdentities: ['', 42, '   '],
        },
      }),
    );
    expect(parsed.removedIdentities).toEqual([]);
    expect(parsed.invalidTombstones).toHaveLength(4);
    expect(parsed.invalidTombstones.map((t) => t.raw)).toEqual(['', 42, '   ', { deleted: true }]);
    expect(parsed.skipped).toBe(4);
    expect(parsed.offers).toHaveLength(1);
  });

  it('backfill counts them in skipped and logs household, week and raw value', async () => {
    await migrateWithRetry();
    const household = createHousehold('R5-malformet-backfill-husstand');
    const scope = withHousehold(household.id);
    seedLegacyWeek(
      scope.householdId,
      2026,
      51,
      JSON.stringify({
        lidl: {
          live: true,
          day: '',
          count: 2,
          items: [validOfferJson({ priceOre: 3995 }), { deleted: true }],
          removedIdentities: ['', 42, '   '],
        },
      }),
    );
    resetBackfillMarker();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let result: ReturnType<typeof backfillOffersFromWeeks> | undefined;
    try {
      result = backfillOffersFromWeeks();
    } finally {
      const logged = warn.mock.calls.map((call) => String(call[0] ?? '')).join('\n');
      warn.mockRestore();
      expect(logged).toContain('[offers-backfill] skipped malformed tombstone');
      expect(logged).toContain(`household=${household.id}`);
      expect(logged).toContain('week=2026-W51');
      expect(logged).toContain('raw=42');
      expect(logged).toContain('raw=""');
    }
    expect(result).toMatchObject({ inserted: 1, skipped: 4, households: 1 });
    expect(scope.offers.list()).toHaveLength(1);
  });

  it('validateTombstone rejects non-string, empty and identity-less raw values', () => {
    for (const raw of ['', '   ', 42, null, undefined, { deleted: true }, ['lidl|kylling|2026-12-14|2026-12-20']]) {
      expect(validateTombstone(raw).ok).toBe(false);
    }
  });
});

/* ───────── Round 7, fund 1: tombstone segments are not trimmed ───────── */

describe('round 7, fund 1: tombstone normalisation never trims itemKey segments', () => {
  it('validateTombstone preserves the spaces around | inside itemKey (x | y)', () => {
    expect(validateTombstone('lidl|x | y|2026-12-14|2026-12-20')).toEqual({
      ok: true,
      identity: {
        store: 'lidl',
        itemKey: 'x | y',
        validFrom: '2026-12-14',
        validTo: '2026-12-20',
      },
    });
    expect(parseOfferIdentityString('lidl|x | y|2026-12-14|2026-12-20')?.itemKey).toBe('x | y');
    expect(validateTombstone('lidl|kylling|stor|2026-12-14|2026-12-20')).toEqual({
      ok: true,
      identity: {
        store: 'lidl',
        itemKey: 'kylling|stor',
        validFrom: '2026-12-14',
        validTo: '2026-12-20',
      },
    });
  });

  it('removedIdentitiesInParsed (via parseStoredOffers) keeps x | y exact instead of collapsing it to x|y', () => {
    const parsed = parseStoredOffers(
      JSON.stringify({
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
      }),
    );
    expect(parsed.removedIdentities).toEqual([
      'lidl|x | y|2026-12-14|2026-12-20',
      'lidl|kylling|stor|2026-12-14|2026-12-20',
    ]);
    expect(parsed.invalidTombstones).toEqual([]);
  });

  it('the backfill removes only the precise x | y row and leaves x|y standing', async () => {
    await migrateWithRetry();
    const household = createHousehold('R7-præcis-tombstone-husstand');
    const scope = withHousehold(household.id);
    seedLegacyWeek(
      scope.householdId,
      2026,
      5,
      JSON.stringify({
        lidl: {
          live: true,
          day: '',
          count: 2,
          items: [
            validOfferJson({ itemKey: 'x | y', sourceId: 'r7-x-spaces' }),
            validOfferJson({ itemKey: 'x|y', sourceId: 'r7-x-pipe' }),
          ],
        },
      }),
    );
    seedLegacyWeek(
      scope.householdId,
      2026,
      10,
      JSON.stringify({
        lidl: {
          live: false,
          day: '',
          count: 0,
          items: [],
          removedIdentities: ['lidl|x | y|2026-12-14|2026-12-20'],
        },
      }),
    );
    resetBackfillMarker();
    const result = backfillOffersFromWeeks();
    expect(result).toMatchObject({ inserted: 1, skipped: 0, households: 1 });
    expect(scope.offers.list().map((r) => r.item_key)).toEqual(['x|y']);
  });
});

/* ───────── Round 8: the tombstone itemKey is trimmed at the ends like a post ───────── */

describe('round 8: tombstone itemKey ends are trimmed, internal | spaces survive', () => {
  it('validateTombstone trims " x " to x, exactly as a post itemKey is stored', () => {
    expect(validateTombstone('lidl| x |2026-12-14|2026-12-20')).toEqual({
      ok: true,
      identity: {
        store: 'lidl',
        itemKey: 'x',
        validFrom: '2026-12-14',
        validTo: '2026-12-20',
      },
    });
    expect(parseOfferIdentityString('lidl| x |2026-12-14|2026-12-20')?.itemKey).toBe('x');
  });

  it('a post " x " (stored as x) is removed by tombstone lidl| x |…, while x|y survives the x | y tombstone', async () => {
    await migrateWithRetry();
    const household = createHousehold('R8-tombstone-trim-husstand');
    const scope = withHousehold(household.id);
    seedLegacyWeek(
      scope.householdId,
      2026,
      5,
      JSON.stringify({
        lidl: {
          live: true,
          day: '',
          count: 3,
          items: [
            validOfferJson({ itemKey: ' x ', sourceId: 'r8-x-spaces' }),
            validOfferJson({ itemKey: 'x | y', sourceId: 'r8-x-pipe-spaces' }),
            validOfferJson({ itemKey: 'x|y', sourceId: 'r8-x-pipe' }),
          ],
        },
      }),
    );
    seedLegacyWeek(
      scope.householdId,
      2026,
      10,
      JSON.stringify({
        lidl: {
          live: false,
          day: '',
          count: 0,
          items: [],
          removedIdentities: [
            'lidl| x |2026-12-14|2026-12-20',
            'lidl|x | y|2026-12-14|2026-12-20',
          ],
        },
      }),
    );
    resetBackfillMarker();
    const result = backfillOffersFromWeeks();
    expect(result).toMatchObject({ inserted: 1, skipped: 0, households: 1 });
    expect(scope.offers.list().map((r) => r.item_key)).toEqual(['x|y']);
  });
});

/* ───────── Round 9, fund 2: a direct backfill call is atomic ───────── */

describe('round 9, fund 2: en fejl midt i backfill efterlader hverken rækker eller markør', () => {
  it('a thrown error midway through a DIRECT backfillOffersFromWeeks() call rolls back every row and the marker', async () => {
    await migrateWithRetry();
    const household = createHousehold('Atomar-backfill-husstand');
    const scope = withHousehold(household.id);

    seedLegacyWeek(
      household.id,
      2026,
      49,
      JSON.stringify({
        lidl: {
          live: true,
          day: '',
          count: 1,
          items: [validOfferJson({ itemKey: 'kylling', sourceId: 'r9-atomar-kylling' })],
        },
      }),
    );
    seedLegacyWeek(
      household.id,
      2026,
      50,
      JSON.stringify({
        lidl: {
          live: true,
          day: '',
          count: 1,
          items: [validOfferJson({ itemKey: 'boom', label: 'Boom', sourceId: 'r9-atomar-boom' })],
        },
      }),
    );
    resetBackfillMarker();

    /* Force the week-50 upsert to throw AFTER the week-49 row has landed:
       a trigger that aborts inserts of the 'boom' identity. */
    const sqlite = getDb().$client;
    sqlite.exec(
      `CREATE TRIGGER r9_boom BEFORE INSERT ON offers
       WHEN NEW.item_key = 'boom'
       BEGIN SELECT RAISE(ABORT, 'boom'); END`,
    );
    try {
      expect(() => backfillOffersFromWeeks()).toThrow(/boom/);
    } finally {
      sqlite.exec('DROP TRIGGER IF EXISTS r9_boom');
    }

    /* Nothing survived: no week-49 row (rolled back with the rest) and no
       marker — the next run retries the whole backfill from scratch
       instead of treating the half-written row as pre-existing. */
    expect(scope.offers.list()).toEqual([]);
    const marker = sqlite
      .prepare("SELECT version FROM _migrations WHERE version = 'backfill-offers-v1'")
      .get();
    expect(marker).toBeUndefined();

    const retried = backfillOffersFromWeeks();
    expect(retried).toMatchObject({ inserted: 2, skipped: 0, households: 1 });
    expect(scope.offers.list().map((r) => r.item_key).sort()).toEqual(['boom', 'kylling']);
    const markerAfter = sqlite
      .prepare("SELECT version FROM _migrations WHERE version = 'backfill-offers-v1'")
      .get();
    expect(markerAfter).toBeTruthy();
  });
});

/* ───────── Round 9, fund 1: backfill replay respects user tombstones ───────── */

describe('round 9, fund 1: backfill genopliver ikke et slettet tilbud', () => {
  it('delete via /tilbud, reset marker, direct backfill → the post is skipped-tombstoned and 0 rows remain', async () => {
    await migrateWithRetry();
    const household = createHousehold('R9-tombstone-backfill-husstand');
    const scope = withHousehold(household.id);

    seedLegacyWeek(
      household.id,
      2026,
      51,
      JSON.stringify({
        lidl: {
          live: true,
          day: '',
          count: 1,
          items: [validOfferJson({ priceOre: 3995 })],
        },
      }),
    );
    resetBackfillMarker();
    migrate();
    expect(scope.offers.list()).toHaveLength(1);

    /* Delete through /tilbud's action (offers.remove → tombstone). */
    const removed = await withRetry(() =>
      removeOffer(household.id, {
        store: 'lidl',
        itemKey: 'kylling',
        validFrom: '2026-12-14',
        validTo: '2026-12-20',
      }),
    );
    expect(removed.ok).toBe(true);
    expect(scope.offers.list()).toEqual([]);
    expect(scope.offers.listTombstones()).toHaveLength(1);

    /* Even with the marker manually reset, a backfill replay must not
       resurrect the deleted offer: the blob post is skipped-tombstoned. */
    resetBackfillMarker();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let result: ReturnType<typeof backfillOffersFromWeeks> | undefined;
    try {
      result = backfillOffersFromWeeks();
    } finally {
      const logged = warn.mock.calls.map((call) => String(call[0] ?? '')).join('\n');
      warn.mockRestore();
      expect(logged).toContain('skipped offer for user-deleted (tombstoned) identity');
      expect(logged).toContain('lidl|kylling|2026-12-14|2026-12-20');
    }
    expect(result).toMatchObject({ inserted: 0, skipped: 1, households: 1 });
    expect(scope.offers.list()).toEqual([]);
  });
});

/* ───────── Issue #50, criterion 1: upsert + tombstone clearing is atomic ───────── */

describe('issue #50: upsertOffer is atomic (upsert + tombstone DELETE in one transaction)', () => {
  it('a failing tombstone DELETE rolls the upsert back: the call throws and no offers row remains', async () => {
    await migrateWithRetry();
    const household = createHousehold('Atomar-upsert-husstand');
    const scope = withHousehold(household.id);

    const first = scope.offers.upsert(makeNewOffer());
    /* Deleting through the repository writes the tombstone for this
       identity (and removes the row), so the identity below is a fresh
       insert when it is upserted again. */
    expect(scope.offers.remove(first.id)).toBe(true);
    expect(scope.offers.listTombstones()).toHaveLength(1);
    expect(scope.offers.list()).toEqual([]);

    /* Break the second statement of upsertOffer mid-test: without a
       shared transaction the upsert would land and only the tombstone
       DELETE would throw, leaving the row standing next to its
       (now unreachable) tombstone. */
    getDb().$client.exec('DROP TABLE offers_tombstones');

    expect(() => scope.offers.upsert(makeNewOffer())).toThrow();
    expect(
      scope.offers
        .list()
        .filter(
          (r) =>
            r.store === 'lidl' &&
            r.item_key === 'kylling' &&
            r.valid_from === '2026-12-14' &&
            r.valid_to === '2026-12-20',
        ),
    ).toEqual([]);
    expect(scope.offers.list()).toEqual([]);
  });
});
