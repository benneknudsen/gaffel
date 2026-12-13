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
import type {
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
      'weeks (one row per week key) + week_items (dish/item/extra lines from the week record)',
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
  activeWeek: number;
  /** setup + weeks + ownRecipes (week_items belong to their week). */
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
  /** Valid records that commit() would write (all of them without a scope). */
  wouldImport: number;
  /** Valid records already present when a scope was given. */
  existing: number;
}

export interface CommitResult {
  imported: number;
  skipped: number;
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
 * ISO-8601 week-number and week-year for a (local) date.
 * Rule: the week-year is the Gregorian year of the Thursday of the week.
 */
export function isoWeekAndYear(date: Date): { year: number; week: number } {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - day + 3); // Thursday of this week
  const year = d.getFullYear();
  const firstThursday = new Date(year, 0, 4);
  const firstDay = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - firstDay + 3);
  const week = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 24 * 60 * 60 * 1000));
  return { year, week };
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
  data: NewWeek;
  items: Array<Omit<NewWeekItem, 'week_id'>>;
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
  const status = stringField(parsed, 'weekStatus', key, 'new');
  if (status !== 'new' && status !== 'draft' && status !== 'locked') {
    throw new Error(`Status "${status}" i "${key}" kendes ikke, og ugen blev sprunget over.`);
  }
  const year = keyYear ?? activeYear ?? isoWeekYear(now);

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
    key,
    weekNumber: keyWeek,
    year,
    data: {
      year,
      week_number: keyWeek,
      status,
      days: JSON.stringify(stringArrayField(parsed, 'days', key)),
      stores: JSON.stringify(stringArrayField(parsed, 'stores', key)),
      store: stringField(parsed, 'store', key, 'lidl'),
      news: stringField(parsed, 'news', key, ''),
      offers: JSON.stringify(recordField(parsed, 'offers', key)),
    },
    items,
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
        weeks.push(parseWeek(snapshot[key], key, activeRawYear, now));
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

  const weekItems = weeks.reduce((sum, w) => sum + w.items.length, 0);
  const setupCount = setup ? 1 : 0;
  const counts: ImportCounts = {
    setup: setupCount,
    weeks: weeks.length,
    ownRecipes: ownRecipes.length,
    weekItems,
    activeWeek: activeWeek ? 1 : 0,
    total: setupCount + weeks.length + ownRecipes.length,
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
 * every valid record counts as wouldImport.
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

  const existingCount = records.filter((r) => r.status === 'existing').length;
  return {
    counts: parsed.counts,
    foundKeys: parsed.foundKeys,
    unknownKeys: parsed.unknownKeys,
    errors: parsed.errors,
    activeWeek: parsed.activeWeek,
    records,
    wouldImport: parsed.counts.total - existingCount,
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
  const conflicts: string[] = [];
  let imported = 0;
  let skipped = 0;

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

  // weeks + week_items
  for (const week of parsed.weeks) {
    try {
      const existing = scope.weeks.getByYearWeek(week.year, week.weekNumber);
      if (existing && !overwrite) {
        skipped++;
        conflicts.push(week.key);
        continue;
      }
      let weekId: string;
      if (existing) {
        scope.weeks.update(existing.id, {
          status: week.data.status,
          days: week.data.days,
          stores: week.data.stores,
          store: week.data.store,
          news: week.data.news,
          offers: week.data.offers,
        });
        weekId = existing.id;
      } else {
        weekId = scope.weeks.create(week.data).id;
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
      } else if (existing) {
        scope.ownRecipes.update(existing.id, { ...data });
        imported++;
      } else {
        scope.ownRecipes.create(data);
        imported++;
      }
    } catch (err) {
      errors.push(writeError(key, err));
    }
  }

  return {
    imported,
    skipped,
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
