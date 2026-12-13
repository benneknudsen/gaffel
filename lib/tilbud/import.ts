// Offer import validation (#25 offers-table migration).
//
// validateImport() takes unknown JSON (a parsed value, or raw JSON text from
// the textarea) and returns normalised offers as NewOffer rows (snake_case,
// ready for withHousehold().offers.upsert()), concrete per-field errors with
// paths like `offers[2].priceOre: skal være heltal i øre` when any item is
// invalid, plus `skipped` (how many items did not validate — an import
// result only; nothing is persisted for skipped items) and `droppedFields`
// (unknown field names that are not mapped to columns; their values are
// preserved verbatim in the row's raw_json, never silently lost).
// Normalisation stamps importedAt (unless the JSON carries one), derives
// provenance from source (manual -> user-entered, json -> user-imported) and
// defaults sourceId from the offer identity. Unknown stores, non-integer
// prices, missing/invalid dates and unknown provenance are rejected — an
// unknown provenance is never laundered into an approved one here.
//
// Storage is the offers table (db/migrations/0002-offers.sql) — offers are
// household rows applying by validity dates, not a JSON blob in a week row.
// The blob-era machinery (serialisation, collecting across weeks, merging,
// tombstones, legacy write forms) is gone; identity conflicts are the
// offers_identity_unique index handled in lib/db/scope.ts.
//
// parseStoredOffers() is kept for the one-time backfill in
// lib/db/offers-backfill.ts (and the browser-state import, which reads the
// same snapshot shapes). It reads the old weeks.offers shapes (store
// buckets, a bare array, { offers: [...] }) item by item, validates each,
// and returns the valid offers (Offer-shaped, unknown fields preserved on
// the object), the bucket `removedIdentities` tombstones, and every
// non-validating item as an InvalidStoredItem: one that fails only on its
// price is preserved as a NULL-price row (newOffer shape, original raw JSON
// kept), one that cannot be used at all is counted in `skipped` so the
// caller can log it with its identity instead of losing it silently.

import type { NewOffer, OfferRecord } from '../db/schema';
import {
  isOfferStore,
  isValidPriceOre,
  offerIdentity,
  type Offer,
  type OfferProvenance,
  type OfferSource,
  type OfferStore,
} from './model';

export interface ValidateImportOptions {
  /** Reference time used when an offer carries no importedAt. */
  now?: Date | string;
}

/* A successful validation carries every normalised offer. A failed one
   carries the concrete per-field errors and the offers that did validate
   (callers must not persist anything on failure); `skipped` counts the
   items that did not validate (or 1 for a wholly unreadable input), and
   `droppedFields` lists unknown field names seen on the items. */
export type ValidateImportResult =
  | { ok: true; offers: NewOffer[]; skipped: number; droppedFields: string[] }
  | {
      ok: false;
      errors: string[];
      offers: NewOffer[];
      skipped: number;
      droppedFields: string[];
    };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/* The fixed Offer fields (#25): anything else on an imported or stored item
   is an unknown field. Unknown fields are never mapped to columns, but
   their values survive in raw_json. */
const KNOWN_OFFER_KEYS = new Set([
  'store',
  'itemKey',
  'label',
  'priceOre',
  'validFrom',
  'validTo',
  'importedAt',
  'source',
  'sourceId',
  'provenance',
]);

/* snake_case spellings of the same fields (the DB row shape), accepted on
   input as aliases so a NewOffer-shaped JSON object validates too. */
const SNAKE_OFFER_KEYS = new Set([
  'item_key',
  'price_ore',
  'valid_from',
  'valid_to',
  'imported_at',
  'source_id',
  'raw_json',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickField(raw: Record<string, unknown>, camel: string, snake?: string): unknown {
  if (raw[camel] !== undefined) return raw[camel];
  return snake !== undefined ? raw[snake] : undefined;
}

function isCalendarDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function stampNow(options: ValidateImportOptions): string {
  const now = options.now ?? new Date();
  const date = typeof now === 'string' ? new Date(now) : now;
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

/* JSON text of the original item, for raw_json. Values JSON cannot
   represent are dropped by stringify; a wholly unserialisable item
   (circular, bigint) — or a value stringify cannot represent at all
   (undefined, a function) — yields null instead of throwing. */
function rawJsonOf(raw: unknown): string | null {
  try {
    return JSON.stringify(raw) ?? null;
  } catch {
    return null;
  }
}

interface ValidatedItem {
  offer: Offer;
  row: NewOffer;
  dropped: string[];
}

interface ItemValidation {
  errors: string[];
  valid: ValidatedItem | null;
  dropped: string[];
}

/* Validate and normalise one raw item. Error paths use the camelCase field
   names of the import format (offers[i].priceOre), as before. */
function validateItem(
  raw: unknown,
  path: string,
  importedAtFallback: string,
): ItemValidation {
  if (!isRecord(raw)) {
    return { errors: [`${path}: skal være et objekt`], valid: null, dropped: [] };
  }

  const dropped = Object.keys(raw).filter(
    (key) => !KNOWN_OFFER_KEYS.has(key) && !SNAKE_OFFER_KEYS.has(key),
  );

  const errors: string[] = [];
  const fail = (field: string, message: string): void => {
    errors.push(`${path}.${field}: ${message}`);
  };

  let store: OfferStore | undefined;
  const storeValue = pickField(raw, 'store');
  const storeText = typeof storeValue === 'string' ? storeValue.trim() : '';
  if (!storeText) {
    fail('store', 'mangler butik');
  } else if (storeText.includes('|') || !isOfferStore(storeText)) {
    fail('store', `ukendt butik "${storeText}" (brug lidl, rema eller netto)`);
  } else {
    store = storeText;
  }

  let itemKey: string | undefined;
  const itemKeyValue = pickField(raw, 'itemKey', 'item_key');
  if (typeof itemKeyValue !== 'string' || !itemKeyValue.trim()) {
    fail('itemKey', 'skal være tekst (vare-id, fx "kylling")');
  } else {
    itemKey = itemKeyValue.trim();
  }

  let label: string | undefined;
  const labelValue = pickField(raw, 'label');
  /* Whether the post actually carried a label (#25 round 4, fund 4): a
     missing label defaults to the item key only when a row is inserted;
     on the validated Offer/NewOffer it stays undefined so the merge in
     lib/db/scope.ts keeps an existing label instead of degrading it. */
  const labelCarried = labelValue !== undefined;
  if (labelValue === undefined) {
    label = itemKey;
  } else if (typeof labelValue !== 'string' || !labelValue.trim()) {
    fail('label', 'skal være tekst');
  } else {
    label = labelValue.trim();
  }

  let priceOre: number | null = null;
  const priceValue = pickField(raw, 'priceOre', 'price_ore');
  if (priceValue !== undefined && priceValue !== null) {
    if (isValidPriceOre(priceValue)) {
      priceOre = priceValue;
    } else {
      fail('priceOre', 'skal være heltal i øre');
    }
  }

  const readDate = (field: 'validFrom' | 'validTo', snake: string): string | undefined => {
    const value = pickField(raw, field, snake);
    if (value === undefined) {
      fail(field, 'mangler — brug datoen åååå-mm-dd');
      return undefined;
    }
    if (typeof value !== 'string' || !isCalendarDate(value)) {
      fail(field, 'skal være en dato (åååå-mm-dd)');
      return undefined;
    }
    return value;
  };
  const validFrom = readDate('validFrom', 'valid_from');
  const validTo = readDate('validTo', 'valid_to');

  if (validFrom !== undefined && validTo !== undefined && validTo < validFrom) {
    fail('validTo', 'skal være samme dag eller efter validFrom');
  }

  let importedAt = importedAtFallback;
  const importedAtValue = pickField(raw, 'importedAt', 'imported_at');
  if (importedAtValue !== undefined) {
    const parsed =
      typeof importedAtValue === 'string' ? new Date(importedAtValue) : new Date(NaN);
    if (typeof importedAtValue !== 'string' || Number.isNaN(parsed.getTime())) {
      fail('importedAt', 'skal være et tidspunkt (ISO-tekst), fx 2026-12-13T10:00:00.000Z');
    } else {
      importedAt = parsed.toISOString();
    }
  }

  let source: OfferSource | undefined;
  const sourceValue = pickField(raw, 'source');
  if (sourceValue === undefined) {
    source = 'json';
  } else if (sourceValue === 'manual' || sourceValue === 'json') {
    source = sourceValue;
  } else {
    fail('source', 'ukendt kilde — brug "manual" eller "json"');
  }

  const derivedProvenance: OfferProvenance | undefined =
    source === 'manual' ? 'user-entered' : source === 'json' ? 'user-imported' : undefined;
  let provenance: OfferProvenance | undefined;
  const provenanceValue = pickField(raw, 'provenance');
  if (provenanceValue === undefined) {
    provenance = derivedProvenance;
  } else if (provenanceValue !== 'user-entered' && provenanceValue !== 'user-imported') {
    fail(
      'provenance',
      'ukendt proveniens — kun brugerens egne indtastninger og importer accepteres',
    );
  } else if (derivedProvenance !== undefined && provenanceValue !== derivedProvenance) {
    fail(
      'provenance',
      'passer ikke til source — "manual" hører til "user-entered", "json" til "user-imported"',
    );
  } else {
    provenance = provenanceValue;
  }

  let sourceId: string | undefined;
  const sourceIdValue = pickField(raw, 'sourceId', 'source_id');
  if (sourceIdValue === undefined) {
    sourceId =
      store !== undefined && itemKey !== undefined && validFrom !== undefined && validTo !== undefined
        ? `${store}:${itemKey}:${validFrom}:${validTo}`
        : path;
  } else if (typeof sourceIdValue !== 'string' || !sourceIdValue.trim()) {
    fail('sourceId', 'skal være tekst');
  } else {
    sourceId = sourceIdValue.trim();
  }

  if (
    errors.length > 0 ||
    store === undefined ||
    itemKey === undefined ||
    label === undefined ||
    validFrom === undefined ||
    validTo === undefined ||
    source === undefined ||
    provenance === undefined ||
    sourceId === undefined
  ) {
    return { errors, valid: null, dropped };
  }

  const carriedLabel = labelCarried ? label : undefined;

  /* The Offer keeps unknown fields (spread from the original object, which
     defines properties so even a "__proto__" key stays a plain key); the
     NewOffer row maps the known fields to snake_case columns and preserves
     the original item verbatim in raw_json. The row also carries the
     camelCase aliases at runtime so Offer-shaped callers keep working. */
  const offer = {
    ...raw,
    store,
    itemKey,
    label: carriedLabel,
    priceOre,
    validFrom,
    validTo,
    importedAt,
    source,
    sourceId,
    provenance,
  } as unknown as Offer;

  const row = {
    store,
    item_key: itemKey,
    label: carriedLabel,
    price_ore: priceOre,
    valid_from: validFrom,
    valid_to: validTo,
    imported_at: importedAt,
    source,
    source_id: sourceId,
    provenance,
    raw_json: rawJsonOf(raw),
    // camelCase runtime aliases (see above).
    itemKey,
    priceOre,
    validFrom,
    validTo,
    importedAt,
    sourceId,
  } as unknown as NewOffer;

  return { errors, valid: { offer, row, dropped }, dropped };
}

export function validateImport(
  input: unknown,
  options: ValidateImportOptions = {},
): ValidateImportResult {
  const failure = (errors: string[], skipped: number): ValidateImportResult => ({
    ok: false,
    errors,
    offers: [],
    skipped,
    droppedFields: [],
  });

  let data: unknown = input;
  if (typeof input === 'string') {
    if (!input.trim()) {
      return failure(['offers: indsæt JSON med tilbud først'], 0);
    }
    try {
      data = JSON.parse(input) as unknown;
    } catch {
      return failure(['$: ugyldig JSON — teksten kunne ikke læses som JSON'], 1);
    }
  }

  let list: unknown[];
  if (Array.isArray(data)) list = data;
  else if (isRecord(data) && Array.isArray(data.offers)) list = data.offers;
  else {
    return failure(['offers: skal være et array af tilbud (JSON)'], 1);
  }

  /* An empty import is rejected outright: a `[]` import must not be
     acknowledged as saved, and must write nothing. */
  if (list.length === 0) {
    return failure(['offers: tom import — indsæt mindst ét tilbud (arrayet er tomt)'], 0);
  }

  const errors: string[] = [];
  const offers: NewOffer[] = [];
  const droppedFields = new Set<string>();
  let skipped = 0;
  const importedAtFallback = stampNow(options);

  list.forEach((raw, index) => {
    const result = validateItem(raw, `offers[${index}]`, importedAtFallback);
    for (const field of result.dropped) droppedFields.add(field);
    if (result.valid) {
      offers.push(result.valid.row);
    } else {
      skipped += 1;
      errors.push(...result.errors);
    }
  });

  const dropped = [...droppedFields].sort();
  return errors.length > 0
    ? { ok: false, errors, offers, skipped, droppedFields: dropped }
    : { ok: true, offers, skipped: 0, droppedFields: dropped };
}

export interface InvalidStoredItem {
  /** The stored item as parsed (whatever shape it had). */
  raw: unknown;
  /** JSON text of the original item, for raw_json / logging. */
  rawJson: string | null;
  /** Concrete validation errors (Danish, with field paths). */
  errors: string[];
  /** Best-effort identity `store|itemKey|validFrom|validTo`, or a placeholder. */
  identity: string;
  /**
   * A usable NULL-price row when the item failed only on its price (the
   * backfill preserves such posts instead of dropping them); null when the
   * item cannot be used at all (counted in `skipped`).
   */
  preservedRow: NewOffer | null;
}

export interface InvalidTombstone {
  /** The raw tombstone entry exactly as it arrived (string, number, object, …). */
  raw: unknown;
  /** JSON text of the raw entry, for logging. */
  rawJson: string | null;
  /** Best-effort label for logging: the string itself, else its JSON text. */
  identity: string;
  /** Why validateTombstone rejected it. */
  errors: string[];
}

export interface ParseStoredOffersResult {
  offers: Offer[];
  /** Non-validating items preserved as NULL-price rows (deduped by identity, last wins). */
  preservedInvalid: NewOffer[];
  /** Every non-validating item in encounter order, with errors and identity. */
  invalidItems: InvalidStoredItem[];
  /** Valid tombstone identities (`removedIdentities` of the store buckets), normalised, in encounter order. */
  removedIdentities: string[];
  /**
   * Every malformed tombstone in encounter order (#25 round 5, fund 3):
   * non-string, empty and identity-less entries are surfaced here with
   * their raw value instead of being filtered away silently.
   */
  invalidTombstones: InvalidTombstone[];
  /**
   * How many items could not be preserved at all (unusable invalid items,
   * malformed tombstones, plus one per wholly unreadable value). Items
   * preserved as NULL-price rows are NOT skipped — they survive as rows,
   * see `preservedInvalid`.
   */
  skipped: number;
}

/* Best-effort identity of a raw stored item for logging: the real
   `store|itemKey|validFrom|validTo` when its fields are strings (missing
   parts shown as `?`), else the caller's placeholder (e.g. `offers[2]`). */
function identityOfRaw(raw: unknown, fallback: string): string {
  if (!isRecord(raw)) return fallback;
  const part = (...keys: string[]): string => {
    for (const key of keys) {
      const value = raw[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return '?';
  };
  const identity = [
    part('store'),
    part('itemKey', 'item_key'),
    part('validFrom', 'valid_from'),
    part('validTo', 'valid_to'),
  ].join('|');
  return identity === '?|?|?|?' ? fallback : identity;
}

export interface ParsedOfferIdentity {
  store: OfferStore;
  itemKey: string;
  validFrom: string;
  validTo: string;
}

/* The one tombstone validation (#25 round 5, fund 3), shared by the
   backfill and the browser-state import so the two paths cannot diverge:
   every raw entry — string identity, identity-shaped object, or anything
   else — goes through here, and malformed entries are returned for the
   caller to count and log with their raw value instead of being filtered
   away before validation ever sees them. */
export type ValidateTombstoneResult =
  | { ok: true; identity: ParsedOfferIdentity }
  | { ok: false; errors: string[] };

function validateIdentityParts(
  store: unknown,
  itemKey: unknown,
  validFrom: unknown,
  validTo: unknown,
): ValidateTombstoneResult {
  const fail = (message: string): ValidateTombstoneResult => ({
    ok: false,
    errors: [`tombstone: ${message}`],
  });
  const storeText = typeof store === 'string' ? store.trim() : '';
  /* The itemKey is trimmed at the ends in both forms (#25 round 8), exactly
     as a post's itemKey field is normalised in validateItem: a post
     `" x "` is stored as `x`, so tombstone `lidl| x |…` must trim to `x`
     too. Trimming the joined string only touches the ends — spaces around
     an internal `|` survive, so `x | y` stays a different identity from
     `x|y`. Whitespace-only is still rejected below. */
  const itemKeyText = typeof itemKey === 'string' ? itemKey.trim() : '';
  const from = typeof validFrom === 'string' ? validFrom.trim() : '';
  const to = typeof validTo === 'string' ? validTo.trim() : '';
  if (!storeText || !itemKeyText || !from || !to) {
    return fail('identiteten er ufuldstændig (store, itemKey, validFrom og validTo kræves)');
  }
  /* `|` in store is rejected (#25 round 5, fund 4): parsing an identity
     from the ends reserves the first segment for the store, and a post's
     store field must be a known store, which never contains `|`. */
  if (storeText.includes('|') || !isOfferStore(storeText)) {
    return fail(`ukendt butik "${storeText}" (brug lidl, rema eller netto)`);
  }
  if (!isCalendarDate(from) || !isCalendarDate(to)) {
    return fail('validFrom/validTo skal være rigtige kalendardage (åååå-mm-dd)');
  }
  if (to < from) {
    return fail('validTo skal være samme dag eller efter validFrom');
  }
  return {
    ok: true,
    identity: { store: storeText, itemKey: itemKeyText, validFrom: from, validTo: to },
  };
}

/* Parse and fully validate one raw tombstone (#25 round 5, funds 3+4).
   String form: parsed from the ends — store is the first `|`-segment,
   validFrom/validTo are the last two, and the itemKey is everything in
   between joined with `|` and trimmed at the ends (round 8, like a
   post's itemKey), so an itemKey that itself contains `|` (a valid post
   per validateItem) can be tombstoned while its internal spaces survive
   — `x | y` stays `x | y` instead of collapsing onto the different post
   `x|y`. Object form (a `deleted: true` post or an identity-shaped
   entry): the four identity fields are read directly. Anything else —
   non-strings, empty strings, identity-less objects — is malformed. This
   one function is the normalisation both paths share
   (removedIdentitiesInParsed here and the revalidation in the backfill /
   browser-state import), so a precise identity cannot degrade on either
   path. */
export function validateTombstone(raw: unknown): ValidateTombstoneResult {
  if (typeof raw === 'string') {
    const parts = raw.trim().split('|');
    if (parts.length < 4) {
      return { ok: false, errors: ['tombstone: identiteten har for få dele (store|itemKey|validFrom|validTo)'] };
    }
    return validateIdentityParts(
      parts[0],
      parts.slice(1, -2).join('|').trim(),
      parts[parts.length - 2],
      parts[parts.length - 1],
    );
  }
  if (isRecord(raw)) {
    return validateIdentityParts(
      raw.store,
      pickField(raw, 'itemKey', 'item_key'),
      pickField(raw, 'validFrom', 'valid_from'),
      pickField(raw, 'validTo', 'valid_to'),
    );
  }
  return { ok: false, errors: ['tombstone: skal være en identitetstekst eller et objekt med identitet'] };
}

/* Parse and fully validate a tombstone identity string (#25 round 4,
   fund 3; round 5, fund 4: parsed from the ends via validateTombstone).
   Returns null for a malformed identity, which callers count and log as
   skipped instead of silently applying it as a no-op delete. */
export function parseOfferIdentityString(identity: string): ParsedOfferIdentity | null {
  const result = validateTombstone(identity);
  return result.ok ? result.identity : null;
}

/* Normalised identity text of a validated tombstone. */
function identityText(identity: ParsedOfferIdentity): string {
  return [identity.store, identity.itemKey, identity.validFrom, identity.validTo].join('|');
}

/* Best-effort label of a malformed tombstone for logging. */
function invalidTombstoneOf(raw: unknown, errors: string[]): InvalidTombstone {
  const rawJson = rawJsonOf(raw);
  return {
    raw,
    rawJson,
    identity: typeof raw === 'string' ? raw : (rawJson ?? String(raw)),
    errors,
  };
}

/* Tombstones of the old read model (#25 round 6): a store bucket may carry a
   `removedIdentities` list naming offer identities deleted from that week
   (`store|itemKey|validFrom|validTo`). A top-level list is accepted too.
   Every entry goes through validateTombstone: valid ones are normalised
   and deduped (first position kept); malformed ones are returned in
   `invalid` with their raw value so callers count and log them
   (#25 round 5, fund 3) instead of filtering them away here. */
function removedIdentitiesInParsed(parsed: unknown): { valid: string[]; invalid: InvalidTombstone[] } {
  const valid: string[] = [];
  const invalid: InvalidTombstone[] = [];
  if (!isRecord(parsed)) return { valid, invalid };
  const seen = new Set<string>();
  const addEntry = (raw: unknown): void => {
    const result = validateTombstone(raw);
    if (!result.ok) {
      invalid.push(invalidTombstoneOf(raw, result.errors));
      return;
    }
    const text = identityText(result.identity);
    if (!seen.has(text)) {
      seen.add(text);
      valid.push(text);
    }
  };
  const addList = (value: unknown): void => {
    if (!Array.isArray(value)) {
      addEntry(value);
      return;
    }
    for (const entry of value) addEntry(entry);
  };
  const tombstoneKeys = ['removedIdentities', 'deletedIdentities', 'tombstones'];
  for (const source of [parsed, ...Object.values(parsed)]) {
    if (!isRecord(source)) continue;
    for (const key of tombstoneKeys) {
      if (Object.hasOwn(source, key)) addList(source[key]);
    }
  }
  return { valid, invalid };
}

/* Salvage a non-validating item as a NULL-price row: it is usable exactly
   when it validates with the price removed (the price was its only problem
   — zero, negative, fractional or over-ceiling prices survive this way).
   The row's raw_json is the ORIGINAL item JSON, bad price included. */
function preservedRowFor(
  raw: Record<string, unknown>,
  path: string,
  importedAtFallback: string,
): NewOffer | null {
  const stripped = { ...raw, priceOre: null, price_ore: null };
  const result = validateItem(stripped, path, importedAtFallback);
  if (!result.valid) return null;
  return {
    ...result.valid.row,
    raw_json: rawJsonOf(raw),
  };
}

/* Read offers out of a weeks.offers JSON value — backfill and browser-state
   import. Accepts the stored map shape (store -> { items }), a bare array,
   or { offers: [...] } (a mixed column holds both legacy array and buckets;
   both are read and deduped on identity, bucket posts winning). Anything
   else (legacy flyer map without items, corrupt JSON) yields no offers.
   Each item is validated on its own, never dropping the valid rest:
   invalid items are returned in `invalidItems` with their errors and
   best-effort identity — an item that fails only on its price is preserved
   as a NULL-price row (`preservedInvalid`), one that cannot be used at all
   is the only kind counted in `skipped`. Unknown fields on valid items are
   preserved on the returned Offer objects via the validation spread.
   Tombstones (`removedIdentities`) ride out on every shape and are
   returned separately so the caller can apply them in week order before
   the week's own items. */
export function parseStoredOffers(
  raw: string | null | undefined,
  options: ValidateImportOptions = {},
): ParseStoredOffersResult {
  const empty: ParseStoredOffersResult = {
    offers: [],
    preservedInvalid: [],
    invalidItems: [],
    removedIdentities: [],
    invalidTombstones: [],
    skipped: 0,
  };
  if (!raw || !raw.trim()) return empty;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    /* A wholly unreadable column is one unusable value (raw text kept). */
    return {
      ...empty,
      invalidItems: [
        {
          raw,
          rawJson: raw,
          errors: ['$: ugyldig JSON — teksten kunne ikke læses som JSON'],
          identity: 'unknown',
          preservedRow: null,
        },
      ],
      skipped: 1,
    };
  }
  let list: unknown[] = [];
  const invalidItems: InvalidStoredItem[] = [];
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (isRecord(parsed)) {
    const legacyItems = Array.isArray(parsed.offers) ? parsed.offers : [];
    const bucketItems = Object.values(parsed).flatMap((value) =>
      isRecord(value) && Array.isArray(value.items) ? value.items : [],
    );
    list = [...legacyItems, ...bucketItems];
    if (Object.hasOwn(parsed, 'offers') && !Array.isArray(parsed.offers)) {
      /* Present but not a list: one unusable value on top of the buckets. */
      invalidItems.push({
        raw: parsed.offers,
        rawJson: rawJsonOf(parsed.offers),
        errors: ['offers: skal være et array af tilbud (JSON)'],
        identity: 'offers',
        preservedRow: null,
      });
    }
  } else {
    invalidItems.push({
      raw: parsed,
      rawJson: rawJsonOf(parsed),
      errors: ['offers: skal være et array af tilbud (JSON)'],
      identity: 'unknown',
      preservedRow: null,
    });
  }
  const byIdentity = new Map<string, Offer>();
  const preservedByIdentity = new Map<string, NewOffer>();
  const tombstones = removedIdentitiesInParsed(parsed);
  const removedIdentities = tombstones.valid;
  const invalidTombstones = tombstones.invalid;
  const fallback = stampNow(options);
  list.forEach((item, index) => {
    const path = `offers[${index}]`;
    /* An item explicitly marked deleted/removed is a tombstone, not a post:
       it goes through the same validateTombstone as the removedIdentities
       lists (#25 round 5, fund 3) — a valid identity joins the
       removedIdentities (applied before the items), an identity-less one
       is counted and reported instead of vanishing. */
    if (isRecord(item) && (item.deleted === true || item.removed === true)) {
      const result = validateTombstone(item);
      if (result.ok) {
        const text = identityText(result.identity);
        if (!removedIdentities.includes(text)) removedIdentities.push(text);
      } else {
        invalidTombstones.push(invalidTombstoneOf(item, result.errors));
      }
      return;
    }
    const result = validateItem(item, path, fallback);
    if (result.valid) {
      byIdentity.set(offerIdentity(result.valid.offer), result.valid.offer);
      return;
    }
    const preservedRow = isRecord(item) ? preservedRowFor(item, path, fallback) : null;
    invalidItems.push({
      raw: item,
      rawJson: rawJsonOf(item),
      errors: result.errors,
      identity: identityOfRaw(item, path),
      preservedRow,
    });
    if (preservedRow) {
      const identity = [
        preservedRow.store,
        preservedRow.item_key,
        preservedRow.valid_from,
        preservedRow.valid_to,
      ].join('|');
      preservedByIdentity.set(identity, preservedRow);
    }
  });
  return {
    offers: [...byIdentity.values()],
    preservedInvalid: [...preservedByIdentity.values()],
    invalidItems,
    removedIdentities,
    invalidTombstones,
    skipped:
      invalidItems.filter((item) => item.preservedRow === null).length + invalidTombstones.length,
  };
}

/* The non-validating items of a stored weeks.offers value (the backfill's
   view): every item that did not validate, with errors, identity and —
   when usable — its preserved NULL-price row. */
export function invalidStoredItems(
  raw: string | null | undefined,
  options: ValidateImportOptions = {},
): InvalidStoredItem[] {
  return parseStoredOffers(raw, options).invalidItems;
}

/* Map a stored offers row to the camelCase Offer the UI layer works with. */
export function offerFromRecord(record: OfferRecord): Offer {
  return {
    store: record.store as OfferStore,
    itemKey: record.item_key,
    label: record.label,
    priceOre: record.price_ore,
    validFrom: record.valid_from,
    validTo: record.valid_to,
    importedAt: record.imported_at,
    source: record.source as OfferSource,
    sourceId: record.source_id,
    provenance: record.provenance as OfferProvenance,
  };
}

/* Map a camelCase Offer to a snake_case NewOffer row input. `rawJson`
   defaults to the JSON of the offer object itself (unknown fields carried
   on the object are preserved there). `label` is undefined at runtime when
   the stored post carried none (see validateItem), which the repository
   merge treats as "keep the existing label" instead of overwriting it with
   the item key (#25 round 4, fund 4). */
export function newOfferFromOffer(offer: Offer, rawJson?: string | null): NewOffer {
  return {
    store: offer.store,
    item_key: offer.itemKey,
    label: offer.label,
    price_ore: offer.priceOre,
    valid_from: offer.validFrom,
    valid_to: offer.validTo,
    imported_at: offer.importedAt,
    source: offer.source,
    source_id: offer.sourceId,
    provenance: offer.provenance,
    raw_json: rawJson !== undefined ? rawJson : JSON.stringify(offer),
  };
}

/* ───────── Shared snapshot-replay guard (#25 round 5, fund 2) ─────────
   The one rule BOTH snapshot paths follow — the /import browser-state
   commit and the one-time offers backfill — so they cannot diverge:

   - A run starts by snapshotting the offer identities that already exist
     (per household, taken lazily before that household's first write in
     the run, so no write of the run can leak into the snapshot).
   - A tombstone may only remove an identity the run itself created
     earlier in the same replay; a post may only merge into such a row.
   - Posts and tombstones targeting a pre-existing identity are reported
     back as 'skipped-pre-existing' and never written — so a snapshot can
     neither delete nor degrade a row the household already had,
     user-entered ones included (price, label and provenance all survive
     because the write simply does not happen).
   - The one exception is an explicit overwrite (#25 round 7, fund 3):
     with `{ overwrite: true }` (browser-state import only — the backfill
     never passes it) the pre-existing check is bypassed for offer posts
     and tombstones alike, so "replace existing rows" (ImportOptions)
     actually replaces them instead of skipping every pre-existing offer.
   - Persistent user deletions (#25 round 9, fund 1): the snapshot also
     captures offers_tombstones (identities deleted through /tilbud's
     offers.remove). A post for a tombstoned identity is reported back as
     'skipped-tombstoned' and never written unless overwrite is set — a
     re-import of the same snapshot therefore cannot resurrect an offer
     the household deleted after the previous import, even though the
     deleted row no longer appears in the pre-existing snapshot. Only
     tombstones present at snapshot time block; a snapshot tombstone
     applied inside this run (removeByIdentity, which writes no persistent
     tombstone) does not stop a later week of the same replay restoring
     the identity.

   The guard only needs the offers slice of a household scope, which
   keeps this module free of any database runtime import (the browser
   import module is bundled for the client preview too). Direct
   repository/action upserts (the household's own correction path in
   /tilbud) are deliberately outside this guard — they are explicit user
   writes, and offers.upsert clears the identity's tombstone when one
   lands; only snapshot replays are held to the tombstone rule. */

export interface OffersReplayScope {
  offers: {
    list(): OfferRecord[];
    /* Persistent user-deleted identities (#25 round 9, fund 1), so the
       guard can snapshot them alongside the existing rows. Structural:
       only the four identity fields are read here. */
    listTombstones(): Array<{
      store: string;
      item_key: string;
      valid_from: string;
      valid_to: string;
    }>;
    upsert(offer: NewOffer): unknown;
    removeByIdentity(store: string, itemKey: string, validFrom: string, validTo: string): boolean;
  };
}

export type OffersReplayUpsertOutcome = {
  /* 'skipped-tombstoned' (#25 round 9, fund 1): the identity is absent as
     a row but present in offers_tombstones — the household deleted it
     through /tilbud before this run, and only an explicit overwrite may
     bring it back. */
  status: 'inserted' | 'updated' | 'skipped-pre-existing' | 'skipped-tombstoned';
  identity: string;
};

export type OffersReplayRemoveOutcome = {
  status: 'removed' | 'absent' | 'skipped-pre-existing';
  identity: string;
};

export interface OffersReplayGuard {
  upsert(householdId: string, offer: NewOffer): OffersReplayUpsertOutcome;
  removeByIdentity(householdId: string, identity: ParsedOfferIdentity): OffersReplayRemoveOutcome;
  /** Net-new identities present now that were absent before the run. */
  netInserted(): number;
}

export interface OffersReplayGuardOptions {
  /**
   * Explicit "replace existing rows" (#25 round 7, fund 3): when true,
   * posts and tombstones for identities that existed before the run are
   * written instead of reported as 'skipped-pre-existing'. Default false
   * keeps the protection of pre-existing (user-entered) rows. Since
   * #25 round 9 (fund 1) overwrite is also the only way a snapshot post
   * resurrects an identity the household deleted through /tilbud
   * (offers_tombstones): without it such posts report
   * 'skipped-tombstoned'.
   */
  overwrite?: boolean;
}

export function createOffersReplayGuard(
  scopeFor: (householdId: string) => OffersReplayScope,
  options: OffersReplayGuardOptions = {},
): OffersReplayGuard {
  const overwrite = options.overwrite === true;
  const keyOf = (householdId: string, store: string, itemKey: string, from: string, to: string): string =>
    [householdId, store, itemKey, from, to].join('\u0000');
  const preExisting = new Set<string>();
  const current = new Set<string>();
  /* Identities deleted through /tilbud before this run (#25 round 9,
     fund 1): snapshotted with the rows, before the household's first
     write, so writes of this run cannot leak into it either. */
  const tombstoned = new Set<string>();
  const snapshotted = new Set<string>();

  // The overwrite exception (round 7, fund 3), identical for posts/tombstones.
  const shouldSkipPreExisting = (key: string): boolean => preExisting.has(key) && !overwrite;

  const ensureSnapshot = (householdId: string): void => {
    if (snapshotted.has(householdId)) return;
    snapshotted.add(householdId);
    const scope = scopeFor(householdId);
    for (const row of scope.offers.list()) {
      const key = keyOf(householdId, row.store, row.item_key, row.valid_from, row.valid_to);
      preExisting.add(key);
      current.add(key);
    }
    for (const row of scope.offers.listTombstones()) {
      tombstoned.add(keyOf(householdId, row.store, row.item_key, row.valid_from, row.valid_to));
    }
  };

  const textField = (raw: Record<string, unknown>, camel: string, snake?: string): string => {
    const value = pickField(raw, camel, snake);
    return typeof value === 'string' ? value.trim() : '';
  };

  return {
    upsert(householdId, offer) {
      ensureSnapshot(householdId);
      const raw = offer as unknown as Record<string, unknown>;
      const store = textField(raw, 'store');
      const itemKey = textField(raw, 'itemKey', 'item_key');
      const from = textField(raw, 'validFrom', 'valid_from');
      const to = textField(raw, 'validTo', 'valid_to');
      const identity = [store, itemKey, from, to].join('|');
      const key = keyOf(householdId, store, itemKey, from, to);
      if (shouldSkipPreExisting(key)) {
        return { status: 'skipped-pre-existing', identity };
      }
      /* Fund 1: a user-deleted identity is only resurrected by an
         explicit overwrite. The successful upsert below clears the
         persistent tombstone (offers.upsert housekeeping), so this run
         also drops the key from its snapshot set. */
      if (tombstoned.has(key) && !overwrite) {
        return { status: 'skipped-tombstoned', identity };
      }
      const isUpdate = current.has(key);
      scopeFor(householdId).offers.upsert(offer);
      current.add(key);
      tombstoned.delete(key);
      return { status: isUpdate ? 'updated' : 'inserted', identity };
    },
    removeByIdentity(householdId, identityParts) {
      ensureSnapshot(householdId);
      const { store, itemKey, validFrom, validTo } = identityParts;
      const identity = identityText(identityParts);
      const key = keyOf(householdId, store, itemKey, validFrom, validTo);
      if (shouldSkipPreExisting(key)) {
        return { status: 'skipped-pre-existing', identity };
      }
      const removed = scopeFor(householdId).offers.removeByIdentity(store, itemKey, validFrom, validTo);
      current.delete(key);
      return { status: removed ? 'removed' : 'absent', identity };
    },
    netInserted() {
      return [...current].filter((key) => !preExisting.has(key)).length;
    },
  };
}
