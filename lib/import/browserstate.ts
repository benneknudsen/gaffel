// Browser-state import (issue #22).
//
// Reads the prototype's localStorage keys ("gaffel-*"), maps them to the
// shape of lib/db, and exposes preview() (count only, never writes) and
// commit() (writes only through the household scope that withHousehold()
// in lib/db returns — this module never opens a database connection
// itself). The source is never mutated: unknown gaffel-* keys are left
// untouched in the browser and only reported, so nothing is lost.
//
// Error strings in ImportError are user-facing, hence Danish; all code
// and comments here are English.

import { DISHES } from '../gaffel-data';
import { isoWeekAndYear as danishIsoWeekAndYear } from '../tilbud/model';
import {
  createOffersReplayGuard,
  newOfferFromOffer,
  parseStoredOffers,
  validateTombstone,
  type InvalidTombstone,
  type ParsedOfferIdentity,
} from '../tilbud/import';
import type {
  NewOffer,
  NewOwnRecipe,
  NewSetup,
  NewWeek,
  NewWeekItem,
  withHousehold,
} from '../db';

/** The scope returned by withHousehold(householdId) in lib/db. */
export type HouseholdScope = ReturnType<typeof withHousehold>;

/** Minimal Storage-like source (window.localStorage qualifies). */
export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
}

export type BrowserStateSource = StorageLike | Record<string, string>;

const GAFFEL_PREFIX = 'gaffel-';

/**
 * The one mapping table for known browser keys (acceptance #1).
 * `gaffel-aktiv-uge` has no database column in the #21 schema (there is
 * no active-week column anywhere), so it maps to a *marker*: it is
 * reported in preview/result and supplies the ISO week-year for weeks,
 * but it does not create a row of its own.
 */
export const BROWSER_KEY_MAPPING = [
  {
    keyPattern: 'gaffel-setup-v1',
    kind: 'setup',
    target: 'setups: one row per household (upsert)',
  },
  {
    keyPattern: 'gaffel-aktiv-uge',
    kind: 'activeWeek',
    target:
      'active-week marker: reported as { weekNumber, year }; derives the week year; no separate row (no active-week column in the db schema)',
  },
  {
    keyPattern: 'gaffel-uge-*-v1',
    kind: 'week',
    target:
      'weeks (one row per week key; its offers column is never written) + week_items (dish/item/extra lines) + offers (the week record\'s offers, as offers rows in the same household)',
  },
  {
    keyPattern: 'gaffel-egne-reter',
    kind: 'ownRecipes',
    target: 'own_recipes: one row per entry, keyed by (household_id, source_id)',
  },
] as const;

export type BrowserKeyKind = (typeof BROWSER_KEY_MAPPING)[number]['kind'];

export interface ImportError {
  key: string;
  message: string;
}

export interface ImportCounts {
  setup: number;
  weeks: number;
  ownRecipes: number;
  weekItems: number;
  /** Valid offers carried by the weeks' records (they import into the offers table). */
  offers: number;
  activeWeek: number;
  /** setup + weeks + ownRecipes (week_items and offers belong to their week). */
  total: number;
}

export interface ActiveWeekInfo {
  weekNumber: number;
  year: number;
  /** Where the year came from: dated aktiv-uge value or the current ISO week-year. */
  yearSource: 'aktiv-uge' | 'current';
}

export interface PreviewRecord {
  key: string;
  type: 'setup' | 'week' | 'ownRecipe';
  label: string;
  status: 'new' | 'existing';
}

export interface ImportPreview {
  counts: ImportCounts;
  foundKeys: string[];
  unknownKeys: string[];
  errors: ImportError[];
  activeWeek: ActiveWeekInfo | null;
  records: PreviewRecord[];
  /** Valid records commit() would write, offers included (#25 round 7,
      fund 2: `counts.total + counts.offers`, minus what already exists
      unless overwrite is set; all of them without a scope). */
  wouldImport: number;
  /** Valid records (offers included) already present when a scope was given. */
  existing: number;
}

export interface CommitResult {
  imported: number;
  skipped: number;
  /** Offers written to the offers table by this commit. */
  offersImported: number;
  /** Offers not written: invalid/malformed offers and tombstones, offers for identities that existed before this import, failed upserts. */
  offersSkipped: number;
  /** Valid tombstones (`removedIdentities`) that actually removed a row
      created earlier in this run, applied before their week's posts
      (#25 round 6, fund 2: an absent identity removed nothing). */
  offersRemoved: number;
  /** Valid tombstones whose identity was absent in this run (never created
      here and not pre-existing): nothing was removed and nothing skipped. */
  offersAbsent: number;
  /**
   * Informational skips (#25 round 7, fund 2): offers/tombstones skipped
   * only because their identity already existed before this import (the
   * idempotent re-import case). They are counted in `offersSkipped` too,
   * but they are NOT errors — a repeated import is expected, not a failure —
   * so they live in this own list instead of `errors`. Since #25 round 9
   * (fund 1) offers skipped because the household deleted the identity
   * through /tilbud (persistent offers_tombstones, message says so) live
   * here too; overwrite: true is the way to bring such an offer back.
   */
  skippedPreExisting: ImportError[];
  errors: ImportError[];
  unknownKeys: string[];
  foundKeys: string[];
  activeWeek: ActiveWeekInfo | null;
  counts: ImportCounts;
  /** Keys skipped because the row already existed (and overwrite was not set). */
  conflicts: string[];
  overwrite: boolean;
}

export interface ImportOptions {
  /** Explicit choice to replace existing rows; default false = never overwrite. */
  overwrite?: boolean;
  /** Reference date for the derived week-year rule; defaults to now. */
  now?: Date;
}

export interface PreviewOptions extends ImportOptions {
  /** When given, preview reports which records already exist. Reads only. */
  scope?: HouseholdScope;
}

/* ───────── ISO week helpers (year derivation rule, fact #1) ───────── */

/**
 * ISO-8601 week-number and week-year for a date.
 * Rule: the week-year is the Gregorian year of the Thursday of the week.
 * Delegates to the one Danish (Europe/Copenhagen) calculation in
 * lib/tilbud/model (#25 round 5) — the server's local calendar day must
 * never pick a different "current week" than the tilbud path does around
 * Danish midnight (on a UTC server getDay()/setDate() still say Sunday
 * at 00:30 Danish Monday). Signature unchanged.
 */
export function isoWeekAndYear(date: Date): { year: number; week: number } {
  return danishIsoWeekAndYear(date);
}

export function isoWeekYear(date: Date): number {
  return isoWeekAndYear(date).year;
}

function dateFromYmd(year: number, month: number, day: number): Date | null {
  const d = new Date(year, month - 1, day, 12);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d;
}

/**
 * Parse a `gaffel-aktiv-uge` value. Accepted shapes (the stored prototype
 * format is a bare JSON number, e.g. `46`):
 *  - `46` / `"46"`            -> week only, year = null (caller derives it)
 *  - `2025-W46`               -> ISO week string with explicit ISO year
 *  - `2025-11-10`             -> calendar date; ISO week/year computed
 *  - `{"week":46,"year":2025}` or `{"week":46,"date":"2025-11-10"}`
 * Returns year = null when the value carries no date/year at all.
 */
function parseActiveWeekValue(
  raw: string,
): { weekNumber: number; year: number | null } | null {
  const text = raw.trim();
  if (!text) return null;

  const checkWeek = (n: number): number | null =>
    Number.isInteger(n) && n >= 1 && n <= 53 ? n : null;

  const isoWeekMatch = /^(\d{4})-W(\d{1,2})$/i.exec(text);
  if (isoWeekMatch) {
    const week = checkWeek(Number(isoWeekMatch[2]));
    return week == null ? null : { weekNumber: week, year: Number(isoWeekMatch[1]) };
  }

  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (dateMatch) {
    const d = dateFromYmd(Number(dateMatch[1]), Number(dateMatch[2]), Number(dateMatch[3]));
    if (!d) return null;
    const { year, week } = isoWeekAndYear(d);
    return { weekNumber: week, year };
  }

  const plainDigits = /^(\d{1,2})$/.exec(text);
  if (plainDigits) {
    const week = checkWeek(Number(plainDigits[1]));
    return week == null ? null : { weekNumber: week, year: null };
  }

  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'number') {
      const week = checkWeek(parsed);
      return week == null ? null : { weekNumber: week, year: null };
    }
    if (typeof parsed === 'string') return parseActiveWeekValue(parsed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      const weekRaw = obj.week ?? obj.weekNumber ?? obj.week_number;
      const week = typeof weekRaw === 'number' ? checkWeek(weekRaw) : null;
      if (week == null) return null;
      if (typeof obj.year === 'number' && Number.isInteger(obj.year)) {
        return { weekNumber: week, year: obj.year };
      }
      const dateText =
        typeof obj.date === 'string' ? obj.date : typeof obj.day === 'string' ? obj.day : null;
      if (dateText) {
        const fromDate = parseActiveWeekValue(dateText);
        if (fromDate && fromDate.year != null) return { weekNumber: week, year: fromDate.year };
      }
      return { weekNumber: week, year: null };
    }
  } catch {
    return null;
  }
  return null;
}

/* ───────── Source normalisation ───────── */

function isStorageLike(source: BrowserStateSource): source is StorageLike {
  return (
    typeof source === 'object' &&
    source !== null &&
    'getItem' in source &&
    'key' in source &&
    'length' in source
  );
}

/** Copy the gaffel-* entries out of a Storage-like or a plain record. Never mutates the source. */
export function snapshotFromSource(source: BrowserStateSource): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    if (isStorageLike(source)) {
      for (let i = 0; i < source.length; i++) {
        const key = source.key(i);
        if (!key || !key.startsWith(GAFFEL_PREFIX)) continue;
        const value = source.getItem(key);
        if (value != null) out[key] = value;
      }
      return out;
    }
    for (const [key, value] of Object.entries(source)) {
      if (!key.startsWith(GAFFEL_PREFIX)) continue;
      if (typeof value === 'string') out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

/* ───────── Parsing helpers ───────── */

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(raw: string, key: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new Error(`Nøglen "${key}" indeholder ikke gyldig JSON og blev sprunget over.`);
  }
}

function stringField(obj: UnknownRecord, field: string, key: string, fallback: string): string {
  const value = obj[field];
  if (value === undefined) return fallback;
  if (typeof value === 'string') return value;
  throw new Error(`Feltet "${field}" i "${key}" skal være tekst og blev sprunget over.`);
}

function numberField(obj: UnknownRecord, field: string, key: string, fallback: number): number {
  const value = obj[field];
  if (value === undefined) return fallback;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  throw new Error(`Feltet "${field}" i "${key}" skal være et tal og blev sprunget over.`);
}

function stringArrayField(obj: UnknownRecord, field: string, key: string): string[] {
  const value = obj[field];
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error(`Feltet "${field}" i "${key}" skal være en liste og blev sprunget over.`);
  }
  return value.filter((v): v is string => typeof v === 'string');
}

function recordField(obj: UnknownRecord, field: string, key: string): UnknownRecord {
  const value = obj[field];
  if (value === undefined) return {};
  if (!isRecord(value)) {
    throw new Error(`Feltet "${field}" i "${key}" skal være et objekt og blev sprunget over.`);
  }
  return value;
}

/* ───────── Per-key parsers ───────── */

function parseSetup(raw: string, key: string): NewSetup {
  const parsed = parseJson(raw, key);
  if (!isRecord(parsed)) {
    throw new Error(`Opsætningen i "${key}" er ikke et objekt og blev sprunget over.`);
  }
  const weekStores = parsed.weekStores;
  return {
    adults: numberField(parsed, 'adults', key, 2),
    kids: numberField(parsed, 'kids', key, 1),
    kid_name: stringField(parsed, 'kidName', key, ''),
    filters: JSON.stringify(stringArrayField(parsed, 'filters', key)),
    zip: stringField(parsed, 'zip', key, ''),
    shops: JSON.stringify(stringArrayField(parsed, 'shops', key)),
    ai: stringField(parsed, 'ai', key, ''),
    week_stores:
      weekStores === undefined || weekStores === null
        ? null
        : JSON.stringify(stringArrayField(parsed, 'weekStores', key)),
    protein: stringField(parsed, 'protein', key, ''),
    avoid: JSON.stringify(stringArrayField(parsed, 'avoid', key)),
    allergens: JSON.stringify(stringArrayField(parsed, 'allergens', key)),
  };
}

interface ParsedWeek {
  key: string;
  weekNumber: number;
  year: number;
  /** The week row, or null when a strict week field failed to parse
      (#25 round 6, fund 1): then weekError carries the message and only
      the week row/week_items are skipped — the week's offers and
      tombstones still run. */
  data: NewWeek | null;
  /** Danish, user-facing error for the failed week row, or null when the
      week row parsed. */
  weekError: string | null;
  items: Array<Omit<NewWeekItem, 'week_id'>>;
  /** Offers of the week record ready for scope.offers.upsert: valid posts
      plus price-invalid posts preserved as NULL-price rows. */
  offers: NewOffer[];
  /** Validated tombstones of the week record, applied before its posts
      (same replay order as the offers backfill, fund 1). */
  removedIdentities: ParsedOfferIdentity[];
  /** Malformed tombstones of the week record, with their raw values
      (#25 round 5, fund 3): counted in offersSkipped and reported. */
  invalidTombstones: InvalidTombstone[];
  /** How many offers of the week record had no preservable row (skipped),
      malformed tombstones included. */
  offersSkipped: number;
  /** Danish, user-facing errors for the skipped offers. */
  offerErrors: string[];
}

/**
 * Week key shapes: `gaffel-uge-<week>-v1` (prototype format, no year) and
 * `gaffel-uge-<year>-<week>-v1` (explicit year in the key).
 *
 * Year rule (fact #1), in precedence order:
 *  1. a year written in the week key itself;
 *  2. the ISO week-year carried by `gaffel-aktiv-uge` when its value
 *     bears a date/year (e.g. `2025-W46`, `2025-11-10`, {"year":2025});
 *  3. the ISO week-year of `now` (the current year).
 */
function parseWeekKey(key: string): { weekNumber: number; year: number | null } {
  const dated = /^gaffel-uge-(\d{4})-(\d{1,2})-v1$/.exec(key);
  if (dated) return { year: Number(dated[1]), weekNumber: Number(dated[2]) };
  const plain = /^gaffel-uge-(\d{1,2})-v1$/.exec(key);
  if (plain) return { year: null, weekNumber: Number(plain[1]) };
  throw new Error(
    `Nøglen "${key}" ligner en uge-nøgle, men ugenummeret kunne ikke læses, og den blev sprunget over.`,
  );
}

/**
 * The strict week row + its week_items (#25 round 6, fund 1): every field
 * here is validated strictly and throws on the first bad one. parseWeek
 * calls this in its own try, after the week's offers/tombstones have been
 * read, so a bad week field fails only this row — never the offers.
 */
function parseWeekRow(
  parsed: UnknownRecord,
  key: string,
  keyWeek: number,
  year: number,
): { data: NewWeek; items: Array<Omit<NewWeekItem, 'week_id'>> } {
  const status = stringField(parsed, 'weekStatus', key, 'new');
  if (status !== 'new' && status !== 'draft' && status !== 'locked') {
    throw new Error(`Status "${status}" i "${key}" kendes ikke, og ugen blev sprunget over.`);
  }
  const pick = recordField(parsed, 'pick', key);
  const recipe = recordField(parsed, 'recipe', key);
  const lock = recordField(parsed, 'lock', key);
  const kept = recordField(parsed, 'kept', key);

  const checkedRaw = parsed.checked ?? [];
  if (!Array.isArray(checkedRaw) || checkedRaw.some((v) => typeof v !== 'string')) {
    throw new Error(`Feltet "checked" i "${key}" skal være en liste af vare-id'er.`);
  }
  const extraRaw = parsed.extra ?? [];
  if (!Array.isArray(extraRaw) || extraRaw.some((v) => !isRecord(v))) {
    throw new Error(`Feltet "extra" i "${key}" skal være en liste af ekstra linjer.`);
  }

  // Dish lines: one per fixed dish slot (1-4), recipe = day override or the slot default.
  const items: Array<Omit<NewWeekItem, 'week_id'>> = DISHES.map((dish) => {
    const override = recipe[dish.key];
    const pickValue = pick[String(dish.id)];
    const lockedBy = lock[String(dish.id)];
    return {
      kind: 'dish',
      slot: dish.id,
      position: dish.id - 1,
      day_key: dish.key,
      recipe_id: typeof override === 'string' && override ? override : dish.def,
      pick_index:
        typeof pickValue === 'number' && Number.isFinite(pickValue) ? Math.trunc(pickValue) : 0,
      locked_by: typeof lockedBy === 'string' ? lockedBy : '',
      kept: kept[String(dish.id)] ? 1 : 0,
      item_id: '',
      payload: '{}',
    };
  });

  // Non-dish lines (fact #2): week_items is unique on (week_id, kind, slot).
  // For kind != 'dish', `slot` is therefore NOT 0 for every line: it is the
  // line's ordinal position within its kind (0-based), which is exactly the
  // browser array index. That keeps every checked/extra line addressable by
  // the unique key, so a repeated import updates the same rows instead of
  // duplicating (or colliding). `position` carries the same ordinal.
  checkedRaw.forEach((itemId, index) => {
    items.push({
      kind: 'item',
      slot: index,
      position: index,
      day_key: '',
      recipe_id: '',
      pick_index: 0,
      locked_by: '',
      kept: 0,
      item_id: itemId as string,
      payload: '{}',
    });
  });
  (extraRaw as UnknownRecord[]).forEach((extra, index) => {
    items.push({
      kind: 'extra',
      slot: index,
      position: index,
      day_key: '',
      recipe_id: '',
      pick_index: 0,
      locked_by: '',
      kept: 0,
      item_id: typeof extra.id === 'string' ? extra.id : '',
      payload: JSON.stringify(extra),
    });
  });

  return {
    items,
    data: {
      year,
      week_number: keyWeek,
      status,
      days: JSON.stringify(stringArrayField(parsed, 'days', key)),
      stores: JSON.stringify(stringArrayField(parsed, 'stores', key)),
      store: stringField(parsed, 'store', key, 'lidl'),
      news: stringField(parsed, 'news', key, ''),
    },
  };
}

function parseWeek(
  raw: string,
  key: string,
  activeYear: number | null,
  now: Date,
): ParsedWeek {
  const { weekNumber: keyWeek, year: keyYear } = parseWeekKey(key);
  if (!Number.isInteger(keyWeek) || keyWeek < 1 || keyWeek > 53) {
    throw new Error(`Ugenummeret i "${key}" er ugyldigt, og nøglen blev sprunget over.`);
  }
  const parsed = parseJson(raw, key);
  if (!isRecord(parsed)) {
    throw new Error(`Ugen i "${key}" er ikke et objekt og blev sprunget over.`);
  }

  /* Offers and tombstones FIRST (#25 round 6, fund 1): the week's offers
     are household-owned rows, not week-owned, so a strict week field that
     fails in parseWeekRow below (checked, weekStatus, pick, days, ...)
     must fail only the week row — never drop the week's tombstones or
     posts with it. parseStoredOffers never throws (it validates item by
     item), so reading the offers before the week fields is safe.
     The week record's offers (#25) import into the offers table through
     the household scope, never into weeks.offers (dead column):
     parseStoredOffers reads every stored shape (store buckets with items,
     a bare array, { offers: [...] }) and validates item by item; valid
     offers become NewOffer rows, and price-invalid ones are preserved as
     NULL-price rows — exactly as the offers backfill preserves them
     (round 3, fund 5), preserved first so valid posts merge over them.
     Only posts with no preservable row are reported and skipped, without
     blocking the rest. A legacy flyer map without items simply carries
     no offers. */
  const storedOffers = parseStoredOffers(JSON.stringify(parsed.offers ?? {}), { now });
  const offers: NewOffer[] = [
    ...storedOffers.preservedInvalid,
    ...storedOffers.offers.map((offer) => newOfferFromOffer(offer)),
  ];
  /* Valid tombstones go through the shared validateTombstone; malformed
     ones carry their raw value and are reported/counted below. */
  const removedIdentities: ParsedOfferIdentity[] = [];
  for (const identity of storedOffers.removedIdentities) {
    const checked = validateTombstone(identity);
    if (checked.ok) removedIdentities.push(checked.identity);
  }
  const offerErrors = [
    ...storedOffers.invalidItems
      .filter((item) => item.preservedRow === null)
      .map(
        (item) =>
          `Tilbuddet ${item.identity} i "${key}" kunne ikke læses ` +
          `(${item.errors.join('; ')}) og blev sprunget over.`,
      ),
    ...storedOffers.invalidTombstones.map(
      (tombstone) =>
        `Tombstonen ${tombstone.identity} i "${key}" kunne ikke læses ` +
        `(ugyldig identitet; rå værdi: ${tombstone.rawJson ?? ''}) og blev sprunget over.`,
    ),
  ];

  const year = keyYear ?? activeYear ?? isoWeekYear(now);

  /* The strict week fields in their own try (fund 1): any failure is
     reported as weekError and skips only the week row and its week_items;
     the offers/tombstones read above still run in commit(). */
  let data: NewWeek | null = null;
  let items: Array<Omit<NewWeekItem, 'week_id'>> = [];
  let weekError: string | null = null;
  try {
    const weekRow = parseWeekRow(parsed, key, keyWeek, year);
    data = weekRow.data;
    items = weekRow.items;
  } catch (err) {
    weekError =
      err instanceof Error
        ? err.message
        : `Ugen i "${key}" kunne ikke læses og blev sprunget over.`;
  }

  return {
    key,
    weekNumber: keyWeek,
    year,
    data,
    weekError,
    items,
    offers,
    removedIdentities,
    invalidTombstones: storedOffers.invalidTombstones,
    /* Only posts without a preservable row count as skipped — preserved
       NULL-price rows import like valid ones (fund 5); malformed
       tombstones are already counted in storedOffers.skipped (fund 3). */
    offersSkipped: storedOffers.skipped,
    offerErrors,
  };
}

/**
 * Own recipes (fact #3): own_recipes is unique on (household_id, source_id).
 * source_id is derived stably from the browser key plus the recipe's own
 * browser id (`gaffel-egne-reter:<id>`), falling back to the entry index
 * for entries without an id — so a re-import finds the same row and
 * updates/skips it instead of duplicating.
 */
interface ParsedOwnRecipeEntry {
  key: string;
  data: NewOwnRecipe | null;
  error?: string;
}

function parseOwnRecipes(raw: string, key: string): ParsedOwnRecipeEntry[] {
  const parsed = parseJson(raw, key);
  if (!Array.isArray(parsed)) {
    throw new Error(`Egne retter i "${key}" er ikke en liste og blev sprunget over.`);
  }
  const out: ParsedOwnRecipeEntry[] = [];
  parsed.forEach((entry, index) => {
    try {
      if (!isRecord(entry)) throw new Error('posten er ikke et objekt');
      const name = typeof entry.name === 'string' ? entry.name.trim() : '';
      if (!name) throw new Error('posten mangler et navn');
      const browserId = typeof entry.id === 'string' && entry.id ? entry.id : null;
      const sourceId = browserId ? `${key}:${browserId}` : `${key}:index-${index}`;
      out.push({
        key,
        data: {
          source_id: sourceId,
          name,
          cat: stringField(entry, 'cat', key, ''),
          protein: stringField(entry, 'protein', key, ''),
          cuisine: stringField(entry, 'cuisine', key, ''),
          minutes: numberField(entry, 'minutes', key, 0),
          difficulty: stringField(entry, 'difficulty', key, ''),
          season: JSON.stringify(stringArrayField(entry, 'season', key)),
          servings: numberField(entry, 'servings', key, 4),
          kid: stringField(entry, 'kid', key, ''),
          offers: JSON.stringify(stringArrayField(entry, 'offers', key)),
          base_json: JSON.stringify(recordField(entry, 'base', key)),
          ingredients_json: JSON.stringify(
            Array.isArray(entry.ing) ? entry.ing : [],
          ),
        },
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'ukendt fejl';
      out.push({
        key,
        data: null,
        error: `Egne retter: post ${index + 1} i "${key}" kunne ikke læses (${detail}) og blev sprunget over.`,
      });
    }
  });
  return out;
}

/* ───────── Parse the whole snapshot ───────── */

interface ParsedImport {
  setup: { key: string; data: NewSetup } | null;
  weeks: ParsedWeek[];
  ownRecipes: Array<{ key: string; data: NewOwnRecipe }>;
  activeWeek: ActiveWeekInfo | null;
  errors: ImportError[];
  unknownKeys: string[];
  foundKeys: string[];
  counts: ImportCounts;
}

function classifyKey(key: string): BrowserKeyKind | null {
  const exact = BROWSER_KEY_MAPPING.find((entry) => entry.keyPattern === key);
  if (exact) return exact.kind;
  return key.startsWith('gaffel-uge-') ? 'week' : null;
}

function parseSnapshot(snapshot: Record<string, string>, now: Date): ParsedImport {
  const errors: ImportError[] = [];
  const unknownKeys: string[] = [];
  const foundKeys = Object.keys(snapshot).sort();

  let activeRawYear: number | null = null;
  let activeWeek: ActiveWeekInfo | null = null;
  const activeKey = 'gaffel-aktiv-uge';
  if (snapshot[activeKey] !== undefined) {
    const parsedActive = parseActiveWeekValue(snapshot[activeKey]);
    if (!parsedActive) {
      errors.push({
        key: activeKey,
        message: `Den aktive uge i "${activeKey}" kunne ikke læses og blev sprunget over.`,
      });
    } else {
      activeRawYear = parsedActive.year;
      activeWeek = {
        weekNumber: parsedActive.weekNumber,
        year: parsedActive.year ?? isoWeekYear(now),
        yearSource: parsedActive.year != null ? 'aktiv-uge' : 'current',
      };
    }
  }

  let setup: ParsedImport['setup'] = null;
  const weeks: ParsedWeek[] = [];
  const ownRecipes: Array<{ key: string; data: NewOwnRecipe }> = [];

  for (const key of foundKeys) {
    const kind = classifyKey(key);
    if (kind === null) {
      unknownKeys.push(key);
      continue;
    }
    if (kind === 'activeWeek') continue; // handled above; not a counted record
    try {
      if (kind === 'setup') {
        setup = { key, data: parseSetup(snapshot[key], key) };
      } else if (kind === 'week') {
        const week = parseWeek(snapshot[key], key, activeRawYear, now);
        weeks.push(week);
        /* A failed week row is reported here (fund 1); the week's offers
           and tombstones still run in commit() and still count below. */
        if (week.weekError) errors.push({ key, message: week.weekError });
        for (const message of week.offerErrors) errors.push({ key, message });
      } else if (kind === 'ownRecipes') {
        for (const entry of parseOwnRecipes(snapshot[key], key)) {
          if (entry.data === null) {
            errors.push({
              key,
              message:
                entry.error ??
                `En egen ret i "${key}" kunne ikke læses og blev sprunget over.`,
            });
          } else {
            ownRecipes.push({ key, data: entry.data });
          }
        }
      }
    } catch (err) {
      errors.push({
        key,
        message: err instanceof Error ? err.message : `Nøglen "${key}" kunne ikke læses.`,
      });
    }
  }

  /* Replay the weeks in (year, weekNumber) order (#25 round 4, fund 2) —
     the same order the backfill's ORDER BY year, week_number uses, so a
     later week's post/tombstone lands on top of an earlier week's exactly
     as in the backfill. Sorting the raw keys lexicographically instead
     would replay week 10 before week 5 ('gaffel-uge-10-v1' < 'gaffel-uge-5-v1'). */
  weeks.sort((a, b) => a.year - b.year || a.weekNumber - b.weekNumber);

  /* Only weeks whose row parsed count as weeks/week_items; the offers of
     every week count, including a failed week row's — they still import
     (fund 1). */
  const validWeeks = weeks.filter((w) => w.data !== null);
  const weekItems = validWeeks.reduce((sum, w) => sum + w.items.length, 0);
  const offers = weeks.reduce((sum, w) => sum + w.offers.length, 0);
  const setupCount = setup ? 1 : 0;
  const counts: ImportCounts = {
    setup: setupCount,
    weeks: validWeeks.length,
    ownRecipes: ownRecipes.length,
    weekItems,
    offers,
    activeWeek: activeWeek ? 1 : 0,
    total: setupCount + validWeeks.length + ownRecipes.length,
  };

  return {
    setup,
    weeks,
    ownRecipes,
    activeWeek,
    errors,
    unknownKeys,
    foundKeys,
    counts,
  };
}

/* ───────── preview() ───────── */

/**
 * Count what would be imported, without writing anything. With a scope,
 * records are also classified as new/existing (reads only). Without one,
 * every valid record counts as wouldImport. Offers count too (#25 round 7,
 * fund 2): a snapshot whose week rows all failed but which still carries
 * offers is importable, so wouldImport is total + offers (minus existing
 * offers/records when a scope is given and overwrite is not set).
 */
export function preview(source: BrowserStateSource, options: PreviewOptions = {}): ImportPreview {
  const now = options.now ?? new Date();
  const parsed = parseSnapshot(snapshotFromSource(source), now);
  const records: PreviewRecord[] = [];

  const scope = options.scope;
  const existingSetup = scope ? scope.setups.get() != null : false;
  if (parsed.setup) {
    records.push({
      key: parsed.setup.key,
      type: 'setup',
      label: 'Opsætning',
      status: existingSetup ? 'existing' : 'new',
    });
  }
  for (const week of parsed.weeks) {
    /* A week whose row failed to parse is not an importable record (its
       error is in preview.errors); its offers still count in counts.offers. */
    if (!week.data) continue;
    const exists = scope
      ? scope.weeks.getByYearWeek(week.year, week.weekNumber) != null
      : false;
    records.push({
      key: week.key,
      type: 'week',
      label: `Uge ${week.weekNumber} (${week.year})`,
      status: exists ? 'existing' : 'new',
    });
  }
  if (parsed.ownRecipes.length) {
    const existingSources = scope
      ? new Set(
          scope.ownRecipes
            .list()
            .map((r) => r.source_id)
            .filter((s): s is string => typeof s === 'string'),
        )
      : new Set<string>();
    for (const recipe of parsed.ownRecipes) {
      const sourceId = recipe.data.source_id;
      records.push({
        key: recipe.key,
        type: 'ownRecipe',
        label: recipe.data.name,
        status: sourceId && existingSources.has(sourceId) ? 'existing' : 'new',
      });
    }
  }

  /* Existing offers count too (fund 2): offers are not PreviewRecords, but
     a scope that already holds an offer identity makes a re-import of that
     offer a skip (unless overwrite), so it must leave wouldImport. Keys come
     from one builder (offerKey), joined with NUL so an itemKey containing
     `|` cannot alias another. User-deleted (tombstoned) offers count the
     same way (#25 round 9, fund 1): without overwrite commit() would skip
     them as 'skipped-tombstoned', so they must leave wouldImport too —
     but they are not "existing" rows, so they stay out of `existing`. */
  const offerKey = (row: Pick<NewOffer, 'store' | 'item_key' | 'valid_from' | 'valid_to'>) =>
    [row.store, row.item_key, row.valid_from, row.valid_to].join('\u0000');
  let existingOfferCount = 0;
  let tombstonedOfferCount = 0;
  if (scope) {
    const existingOfferKeys = new Set(scope.offers.list().map(offerKey));
    const tombstonedOfferKeys = new Set(scope.offers.listTombstones().map(offerKey));
    for (const week of parsed.weeks) {
      for (const offer of week.offers) {
        const key = offerKey(offer);
        if (existingOfferKeys.has(key)) existingOfferCount++;
        else if (tombstonedOfferKeys.has(key)) tombstonedOfferCount++;
      }
    }
  }
  const existingCount =
    records.filter((r) => r.status === 'existing').length + existingOfferCount;
  const overwrite = options.overwrite === true;
  return {
    counts: parsed.counts,
    foundKeys: parsed.foundKeys,
    unknownKeys: parsed.unknownKeys,
    errors: parsed.errors,
    activeWeek: parsed.activeWeek,
    records,
    wouldImport:
      parsed.counts.total +
      parsed.counts.offers -
      (overwrite ? 0 : existingCount + tombstonedOfferCount),
    existing: existingCount,
  };
}

/* ───────── commit() ───────── */

function writeError(key: string, err: unknown): ImportError {
  // OwnershipError (from lib/db) carries household UUIDs in its message and
  // must never reach a client — map it to a generic, explainable error.
  if (err instanceof Error && err.name === 'OwnershipError') {
    return {
      key,
      message: `En række til "${key}" tilhører en anden husstand og blev ikke importeret.`,
    };
  }
  return { key, message: `Nøglen "${key}" kunne ikke importeres og blev sprunget over.` };
}

/**
 * Import the snapshot through the given household scope (the object
 * returned by withHousehold()). Idempotent: a second run with the same
 * source imports 0 and skips every record. Existing rows are never
 * overwritten unless options.overwrite is explicitly true. The source
 * (browser storage / snapshot object) is never mutated; unknown keys
 * are reported and left alone. One bad record never blocks the others.
 * Offers the household deleted through /tilbud since the last import are
 * NOT resurrected (#25 round 9, fund 1): their identities persist in
 * offers_tombstones, the replay guard snapshots them at import start,
 * and only an explicit options.overwrite brings such an offer back —
 * so "a second run imports 0" stays true even when the household
 * deleted an offer in between.
 */
export function commit(
  scope: HouseholdScope,
  source: BrowserStateSource,
  options: ImportOptions = {},
): CommitResult {
  const overwrite = options.overwrite === true;
  const now = options.now ?? new Date();
  const parsed = parseSnapshot(snapshotFromSource(source), now);

  const errors: ImportError[] = [...parsed.errors];
  /* Informational pre-existing skips (round 7, fund 2): kept out of
     `errors` — re-importing the same snapshot is expected idempotence,
     not a failure. */
  const skippedPreExisting: ImportError[] = [];
  const conflicts: string[] = [];
  let imported = 0;
  let skipped = 0;
  let offersImported = 0;
  let offersSkipped = 0;
  let offersRemoved = 0;
  let offersAbsent = 0;

  // setup
  if (parsed.setup) {
    try {
      const existing = scope.setups.get();
      if (existing && !overwrite) {
        skipped++;
        conflicts.push(parsed.setup.key);
      } else {
        scope.setups.upsert(parsed.setup.data);
        imported++;
      }
    } catch (err) {
      errors.push(writeError(parsed.setup.key, err));
    }
  }

  /* The shared snapshot-replay guard (#25 round 5, fund 2): the same
     guard the offers backfill uses, so a tombstone here may only remove
     identities this import created earlier in this run, and a post for a
     pre-existing identity (a manual row included) is skipped instead of
     overwriting or degrading it. With overwrite (#25 round 7, fund 3) the
     guard's pre-existing check is bypassed for offers too, so the flag
     replaces existing offer rows (posts and tombstones) exactly as it
     already did weeks/setup — the backfill passes no overwrite and keeps
     the protection. The guard also snapshots the persistent
     offers_tombstones (#25 round 9, fund 1): a post for an identity the
     household deleted through /tilbud is skipped ('skipped-tombstoned')
     unless overwrite is set, so re-importing the same snapshot cannot
     resurrect a deleted offer. */
  const replay = createOffersReplayGuard(() => scope, { overwrite });

  /* One informational pre-existing skip (round 7, fund 2): counted in
     offersSkipped, warned and listed — never an error. `kind` is the
     log/Danish noun; overwrite never reaches here (fund 3, via the guard). */
  const recordSkippedPreExisting = (
    weekKey: string,
    weekLabel: string,
    identity: string,
    kind: 'offer' | 'tombstone',
  ): void => {
    offersSkipped++;
    console.warn(
      `[browser-import] skipped ${kind} for pre-existing identity ` +
        `household=${scope.householdId} week=${weekLabel} identity=${identity}`,
    );
    skippedPreExisting.push({
      key: weekKey,
      message:
        `${kind === 'tombstone' ? 'Tombstonen' : 'Tilbuddet'} ${identity} i "${weekKey}" blev sprunget over, ` +
        `fordi tilbuddet fandtes før importen.`,
    });
  };

  /* One informational tombstone skip (#25 round 9, fund 1): the household
     deleted this identity through /tilbud before the import, so the post
     is skipped — counted in offersSkipped, warned and listed in
     skippedPreExisting with a message naming the deletion, never an
     error. Issue #50: /import has no control that could reintroduce it,
     so the message must not promise one. */
  const recordSkippedTombstoned = (
    weekKey: string,
    weekLabel: string,
    identity: string,
  ): void => {
    offersSkipped++;
    console.warn(
      `[browser-import] skipped offer for user-deleted (tombstoned) identity ` +
        `household=${scope.householdId} week=${weekLabel} identity=${identity}`,
    );
    skippedPreExisting.push({
      key: weekKey,
      message:
        `Tilbuddet ${identity} i "${weekKey}" blev sprunget over, ` +
        `fordi husstanden har slettet det, og importen genindfører ikke slettede tilbud automatisk.`,
    });
  };

  // weeks + week_items + offers (offers rows, never weeks.offers)
  for (const week of parsed.weeks) {
    offersSkipped += week.offersSkipped;
    const weekLabel = `${week.year}-W${week.weekNumber}`;
    // Malformed tombstones: already counted in offersSkipped; log each.
    for (const tombstone of week.invalidTombstones) {
      console.warn(
        `[browser-import] skipped malformed tombstone household=${scope.householdId} ` +
          `week=${weekLabel} identity=${tombstone.identity} raw=${tombstone.rawJson ?? ''}`,
      );
    }
    try {
      /* The week row and its week_items run only when the strict week
         fields parsed (#25 round 6, fund 1): a failed week field is
         already reported in errors (weekError) and skips only this row —
         the week's tombstones and offers below always run. */
      const weekData = week.data;
      if (weekData) {
        const existing = scope.weeks.getByYearWeek(week.year, week.weekNumber);
        /* A week conflict skips ONLY the week row and its week_items
           (#25 round 5, fund 1): the week's tombstones and offers are
           household-owned rows, not week-owned, and always run below —
           otherwise a tombstone in an already-existing week (e.g. the
           current week, whose row another path created) would never be
           applied and the deleted offer would survive. */
        if (existing && !overwrite) {
          skipped++;
          conflicts.push(week.key);
        } else {
          try {
            let weekId: string;
            if (existing) {
              scope.weeks.update(existing.id, {
                status: weekData.status,
                days: weekData.days,
                stores: weekData.stores,
                store: weekData.store,
                news: weekData.news,
              });
              weekId = existing.id;
            } else {
              weekId = scope.weeks.create(weekData).id;
            }
            const existingItems = existing ? scope.weekItems.list(weekId) : [];
            const byKindSlot = new Map(existingItems.map((i) => [`${i.kind}:${i.slot}`, i]));
            const wanted = new Set<string>();
            for (const item of week.items) {
              const mapKey = `${item.kind}:${item.slot}`;
              wanted.add(mapKey);
              const current = byKindSlot.get(mapKey);
              if (current) {
                scope.weekItems.update(current.id, item);
              } else {
                scope.weekItems.create({ ...item, week_id: weekId });
              }
            }
            // Overwrite is an explicit sync: lines no longer in the browser
            // state are removed. Without overwrite we never get here.
            if (existing && overwrite) {
              for (const stale of existingItems) {
                if (!wanted.has(`${stale.kind}:${stale.slot}`)) scope.weekItems.remove(stale.id);
              }
            }
            imported++;
          } catch (err) {
            errors.push(writeError(week.key, err));
          }
        }
      }
      /* Tombstones first, before this week's posts, through the shared
         guard: pre-existing identities are skipped, never deleted (unless
         overwrite, fund 3). A skip here is informational (fund 2): counted
         in offersSkipped and listed in skippedPreExisting, never an error. */
      for (const tombstone of week.removedIdentities) {
        try {
          const outcome = replay.removeByIdentity(scope.householdId, tombstone);
          if (outcome.status === 'skipped-pre-existing') {
            recordSkippedPreExisting(week.key, weekLabel, outcome.identity, 'tombstone');
          } else if (outcome.status === 'removed') {
            offersRemoved++;
          } else {
            /* 'absent' (fund 2): the identity was never created in this run
               and is not pre-existing, so nothing was removed — counted
               separately, never as a removal. */
            offersAbsent++;
          }
        } catch (err) {
          offersSkipped++;
          errors.push(writeError(week.key, err));
        }
      }
      // Offers through the same guard: pre-existing identities are skipped
      // (informational, fund 2 — own list, not errors) unless overwrite
      // (fund 3); run-created ones merge via the common upsert. Posts for
      // identities the household deleted through /tilbud are skipped the
      // same way (#25 round 9, fund 1 — 'skipped-tombstoned') unless
      // overwrite explicitly brings them back.
      for (const offer of week.offers) {
        try {
          const outcome = replay.upsert(scope.householdId, offer);
          if (outcome.status === 'skipped-pre-existing') {
            recordSkippedPreExisting(week.key, weekLabel, outcome.identity, 'offer');
          } else if (outcome.status === 'skipped-tombstoned') {
            recordSkippedTombstoned(week.key, weekLabel, outcome.identity);
          } else {
            offersImported++;
          }
        } catch (err) {
          offersSkipped++;
          errors.push(writeError(week.key, err));
        }
      }
    } catch (err) {
      errors.push(writeError(week.key, err));
    }
  }

  // own recipes
  for (const recipe of parsed.ownRecipes) {
    const data = recipe.data;
    const key = recipe.key;
    try {
      const existing = scope.ownRecipes
        .list()
        .find((r) => r.source_id != null && r.source_id === data.source_id);
      if (existing && !overwrite) {
        skipped++;
        if (!conflicts.includes(key)) conflicts.push(key);
      } else {
        if (existing) scope.ownRecipes.update(existing.id, { ...data });
        else scope.ownRecipes.create(data);
        imported++;
      }
    } catch (err) {
      errors.push(writeError(key, err));
    }
  }

  return {
    imported,
    skipped,
    offersImported,
    offersSkipped,
    offersRemoved,
    offersAbsent,
    skippedPreExisting,
    errors,
    unknownKeys: parsed.unknownKeys,
    foundKeys: parsed.foundKeys,
    activeWeek: parsed.activeWeek,
    counts: parsed.counts,
    conflicts,
    overwrite,
  };
}

/**
 * Factory form: bind a source (and options) once, then preview()/commit()
 * against any household scope.
 */
export function createBrowserStateImport(source: BrowserStateSource, options: ImportOptions = {}) {
  return {
    preview: (previewOptions: PreviewOptions = {}): ImportPreview =>
      preview(source, { ...options, ...previewOptions }),
    commit: (scope: HouseholdScope, commitOptions: ImportOptions = {}): CommitResult =>
      commit(scope, source, { ...options, ...commitOptions }),
  };
}
