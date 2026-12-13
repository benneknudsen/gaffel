// Offer import validation and merging (issue #25).
//
// validateImport() takes unknown JSON (a parsed value, or raw JSON text from
// the textarea) and either returns normalised offers or concrete per-field
// errors with paths like `offers[2].priceOre: skal være heltal i øre`.
// Normalisation stamps importedAt (unless the JSON carries one), derives
// provenance from source (manual -> user-entered, json -> user-imported) and
// defaults sourceId from the offer identity. Unknown stores, non-integer
// prices, missing/invalid dates and unknown provenance are rejected — an
// unknown provenance is never laundered into an approved one here.
//
// mergeOffers() is idempotent on (store, itemKey, validFrom, validTo): an
// incoming offer with the same identity replaces the existing one field-wise
// (that is how a corrected price lands, while a null incoming price keeps the
// existing price and importedAt is preserved on re-import), and different
// items or validity periods are never mixed together.
//
// Storage: offers live inside the existing weeks.offers JSON column as a map
// store -> { live, day, count, items } (the column's original shape, extended
// with the item list). parseStoredOffers() also reads a bare array and an
// { offers: [...] } object, validates item by item, and returns the valid
// offers plus how many items were skipped — one bad stored item never drops
// the rest, and legacy/corrupt values yield no offers.
// Round 7: a MIXED column (legacy { offers: [...] } AND store buckets) is
// read in both forms and deduped on identity before the legacy key is
// dropped on write; unknown fields on valid items (note, flyerDay, …) are
// preserved by merging known fields into the original stored object at
// write time; and store keys are built on a null-prototype object so a
// data-driven "__proto__"/"constructor"/"toString" bucket is a real key,
// never prototype pollution.

import {
  isOfferStore,
  isValidPriceOre,
  isoWeekAndYear,
  offerIdentity,
  type Offer,
  type OfferProvenance,
  type OfferSource,
  type OfferStore,
} from './model';

export type ValidateImportResult =
  | { ok: true; offers: Offer[] }
  | { ok: false; errors: string[] };

export interface ValidateImportOptions {
  /** Reference time used when an offer carries no importedAt. */
  now?: Date | string;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/* The fixed Offer fields (#25 round 7 fund 4): anything else on a stored or
   imported item is an unknown field that must be preserved, not dropped. */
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

export function validateImport(
  input: unknown,
  options: ValidateImportOptions = {},
): ValidateImportResult {
  let data: unknown = input;
  if (typeof input === 'string') {
    if (!input.trim()) {
      return { ok: false, errors: ['offers: indsæt JSON med tilbud først'] };
    }
    try {
      data = JSON.parse(input) as unknown;
    } catch {
      return { ok: false, errors: ['$: ugyldig JSON — teksten kunne ikke læses som JSON'] };
    }
  }

  let list: unknown[];
  if (Array.isArray(data)) list = data;
  else if (isRecord(data) && Array.isArray(data.offers)) list = data.offers;
  else return { ok: false, errors: ['offers: skal være et array af tilbud (JSON)'] };

  /* An empty import is rejected outright (#25 round 5): a `[]` import must
     not be acknowledged as saved, and must write nothing (no current-week
     row is created for it). */
  if (list.length === 0) {
    return {
      ok: false,
      errors: ['offers: tom import — indsæt mindst ét tilbud (arrayet er tomt)'],
    };
  }

  const errors: string[] = [];
  const offers: Offer[] = [];
  const importedAtFallback = stampNow(options);

  list.forEach((raw, index) => {
    const path = `offers[${index}]`;
    if (!isRecord(raw)) {
      errors.push(`${path}: skal være et objekt`);
      return;
    }

    let ok = true;
    const fail = (field: string, message: string): void => {
      errors.push(`${path}.${field}: ${message}`);
      ok = false;
    };

    let store: OfferStore | undefined;
    const storeText = typeof raw.store === 'string' ? raw.store.trim() : '';
    if (!storeText) {
      fail('store', 'mangler butik');
    } else if (!isOfferStore(storeText)) {
      fail('store', `ukendt butik "${storeText}" (brug lidl, rema eller netto)`);
    } else {
      store = storeText;
    }

    let itemKey: string | undefined;
    if (typeof raw.itemKey !== 'string' || !raw.itemKey.trim()) {
      fail('itemKey', 'skal være tekst (vare-id, fx "kylling")');
    } else {
      itemKey = raw.itemKey.trim();
    }

    let label: string | undefined;
    if (raw.label === undefined) {
      label = itemKey;
    } else if (typeof raw.label !== 'string' || !raw.label.trim()) {
      fail('label', 'skal være tekst');
    } else {
      label = raw.label.trim();
    }

    let priceOre: number | null = null;
    if (raw.priceOre !== undefined && raw.priceOre !== null) {
      if (isValidPriceOre(raw.priceOre)) {
        priceOre = raw.priceOre;
      } else {
        fail('priceOre', 'skal være heltal i øre');
      }
    }

    const readDate = (field: 'validFrom' | 'validTo'): string | undefined => {
      const value = raw[field];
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
    const validFrom = readDate('validFrom');
    const validTo = readDate('validTo');

    if (validFrom !== undefined && validTo !== undefined && validTo < validFrom) {
      fail('validTo', 'skal være samme dag eller efter validFrom');
    }

    let importedAt = importedAtFallback;
    if (raw.importedAt !== undefined) {
      const parsed =
        typeof raw.importedAt === 'string' ? new Date(raw.importedAt) : new Date(NaN);
      if (typeof raw.importedAt !== 'string' || Number.isNaN(parsed.getTime())) {
        fail('importedAt', 'skal være et tidspunkt (ISO-tekst), fx 2026-12-13T10:00:00.000Z');
      } else {
        importedAt = parsed.toISOString();
      }
    }

    let source: OfferSource | undefined;
    if (raw.source === undefined) {
      source = 'json';
    } else if (raw.source === 'manual' || raw.source === 'json') {
      source = raw.source;
    } else {
      fail('source', 'ukendt kilde — brug "manual" eller "json"');
    }

    const derivedProvenance: OfferProvenance | undefined =
      source === 'manual' ? 'user-entered' : source === 'json' ? 'user-imported' : undefined;
    let provenance: OfferProvenance | undefined;
    if (raw.provenance === undefined) {
      provenance = derivedProvenance;
    } else if (raw.provenance !== 'user-entered' && raw.provenance !== 'user-imported') {
      fail(
        'provenance',
        'ukendt proveniens — kun brugerens egne indtastninger og importer accepteres',
      );
    } else if (derivedProvenance !== undefined && raw.provenance !== derivedProvenance) {
      fail(
        'provenance',
        'passer ikke til source — "manual" hører til "user-entered", "json" til "user-imported"',
      );
    } else {
      provenance = raw.provenance;
    }

    let sourceId: string | undefined;
    if (raw.sourceId === undefined) {
      sourceId =
        store !== undefined && itemKey !== undefined && validFrom !== undefined && validTo !== undefined
          ? `${store}:${itemKey}:${validFrom}:${validTo}`
          : path;
    } else if (typeof raw.sourceId !== 'string' || !raw.sourceId.trim()) {
      fail('sourceId', 'skal være tekst');
    } else {
      sourceId = raw.sourceId.trim();
    }

    if (
      ok &&
      store !== undefined &&
      itemKey !== undefined &&
      label !== undefined &&
      validFrom !== undefined &&
      validTo !== undefined &&
      source !== undefined &&
      provenance !== undefined &&
      sourceId !== undefined
    ) {
      /* #25 round 7 fund 4: start from the original object so unknown
         fields (note, flyerDay, …) survive normalisation, then overlay
         the known fields with their normalised values. Spread defines
         properties (CreateDataProperty), so even an own "__proto__" key
         in the source stays a plain key. */
      offers.push({
        ...raw,
        store,
        itemKey,
        label,
        priceOre,
        validFrom,
        validTo,
        importedAt,
        source,
        sourceId,
        provenance,
      } as unknown as Offer);
    }
  });

  return errors.length > 0 ? { ok: false, errors } : { ok: true, offers };
}

/* Merge incoming into existing by offer identity. Inputs are never mutated.
   The merge is field-wise on the fields an import must not clobber:
   an incoming offer with a null/missing priceOre keeps the existing price
   (a priceless re-import never erases a manually entered price),
   importedAt is preserved on re-import of the same identity — only a new
   identity gets its freshly stamped importedAt — and a manually entered
   existing offer (provenance "user-entered") keeps its source/provenance
   (#25 round 5): an import may add/correct other fields, but it must not
   re-stamp a manual entry as imported. Every other field follows the
   incoming offer, so a corrected price/label still lands, and applying
   the same incoming list twice changes nothing. */
export function mergeOffers(existing: readonly Offer[], incoming: readonly Offer[]): Offer[] {
  const byIdentity = new Map<string, Offer>();
  for (const offer of existing) {
    byIdentity.set(offerIdentity(offer), offer);
  }
  for (const offer of incoming) {
    const identity = offerIdentity(offer);
    const previous = byIdentity.get(identity);
    if (!previous) {
      byIdentity.set(identity, offer);
      continue;
    }
    /* Previous first, incoming second (#25 round 7 fund 4): unknown fields
       already stored on the previous post (note, flyerDay, …) survive a
       re-import that does not carry them, while fields the incoming post
       does carry still win. The preserved manual price/importedAt/
       provenance rules below then overlay the known fields. */
    byIdentity.set(identity, {
      ...previous,
      ...offer,
      priceOre: offer.priceOre ?? previous.priceOre,
      importedAt: previous.importedAt,
      ...(previous.provenance === 'user-entered'
        ? { source: previous.source, provenance: previous.provenance }
        : {}),
    });
  }
  return [...byIdentity.values()];
}

export interface ParseStoredOffersResult {
  offers: Offer[];
  /** How many stored items were invalid and skipped (item-by-item read). */
  skipped: number;
}

/* Read offers out of a weeks.offers JSON value. Accepts the stored map
   shape (store -> { items }), a bare array, or { offers: [...] }; anything
   else (legacy flyer map without items, corrupt JSON) yields no offers.
   Each item is validated on its own: invalid items (bad price — zero,
   negative, fractional or above MAX_PRICE_ORE — unknown store, bad dates…)
   are skipped and counted, never dropping the valid rest of the list. */
export function parseStoredOffers(
  raw: string | null | undefined,
): ParseStoredOffersResult {
  if (!raw || !raw.trim()) return { offers: [], skipped: 0 };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    /* #25 round 6 fund 3: a wholly unreadable column counts as one skipped
       value instead of silently vanishing — the write path preserves the
       raw text (see invalidStoredItems) so it is never destroyed. */
    return { offers: [], skipped: 1 };
  }
  let list: unknown[] = [];
  let unreadable = false;
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (isRecord(parsed)) {
    /* #25 round 7 fund 1: a MIXED column holds BOTH a legacy top-level
       `offers` array and store buckets. Read both forms and merge them
       (deduped below) — reading only the legacy array would silently
       drop every bucket post at the first write. Legacy items come
       first so a bucket post with the same identity wins the dedupe:
       the bucket structure is the newer form. */
    const legacyItems = Array.isArray(parsed.offers) ? parsed.offers : [];
    const bucketItems = Object.values(parsed).flatMap((value) =>
      isRecord(value) && Array.isArray(value.items) ? value.items : [],
    );
    list = [...legacyItems, ...bucketItems];
    /* A top-level `offers` that is present but not an array is one
       unreadable value on top of whatever the buckets hold. */
    if (Object.hasOwn(parsed, 'offers') && !Array.isArray(parsed.offers)) {
      unreadable = true;
    }
  } else {
    unreadable = true;
  }
  const byIdentity = new Map<string, Offer>();
  let skipped = 0;
  for (const item of list) {
    const result = validateImport([item]);
    if (result.ok) {
      const offer = result.offers[0];
      byIdentity.set(offerIdentity(offer), offer);
    } else {
      skipped += 1;
    }
  }
  return { offers: [...byIdentity.values()], skipped: skipped + (unreadable ? 1 : 0) };
}

export interface CollectStoredOffersResult {
  offers: Offer[];
  /** Total invalid items skipped across all raws. */
  skipped: number;
}

/* Removal tombstones (#25 round 6 fund 2): a store bucket may carry a
   `removedIdentities` list naming offer identities deleted from that week.
   The read model applies a raw's tombstones before its own items, so a
   deletion in a later week keeps hiding identical posts in earlier weeks
   even though those older rows stay byte-identical. Only the stored-map
   shape can carry tombstones — a bare array carries none. #25 round 7
   fund 1: a MIXED column (legacy offers array plus buckets) still reads
   its bucket tombstones — the legacy array must not mask them. */
function removedIdentitiesInRaw(raw: string | null | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return [];
  }
  if (!isRecord(parsed)) return [];
  const identities: string[] = [];
  for (const value of Object.values(parsed)) {
    if (isRecord(value) && Array.isArray(value.removedIdentities)) {
      for (const identity of value.removedIdentities) {
        if (typeof identity === 'string') identities.push(identity);
      }
    }
  }
  return identities;
}

/* Flatten the offers of several weeks.offers values into one deduplicated
   list, reporting skipped items. Raws are read in order and the LAST raw
   holding an identity wins wholesale (#25 round 6 fund 2): the current
   week's post shadows identical posts in older weeks instead of
   field-merging with them, so the list shows exactly the post a removal
   would delete from the current week. A raw's removal tombstones delete
   earlier weeks' posts with those identities before its own items land. */
export function collectStoredOffersDetailed(
  raws: readonly (string | null | undefined)[],
): CollectStoredOffersResult {
  const byIdentity = new Map<string, Offer>();
  let skipped = 0;
  for (const raw of raws) {
    const parsed = parseStoredOffers(raw);
    skipped += parsed.skipped;
    for (const identity of removedIdentitiesInRaw(raw)) {
      byIdentity.delete(identity);
    }
    for (const offer of parsed.offers) {
      byIdentity.set(offerIdentity(offer), offer);
    }
  }
  return { offers: [...byIdentity.values()], skipped };
}

export function collectStoredOffers(raws: readonly (string | null | undefined)[]): Offer[] {
  return collectStoredOffersDetailed(raws).offers;
}

export interface StoredWeekOffersInput {
  year: number;
  week_number: number;
  offers?: string | null;
}

/* The read model the page and the actions share (#25 round 6 fund 2):
   weeks in ascending (year, week) order, except the current ISO week's
   raw, which is read LAST so its posts shadow identical posts in older
   weeks — regardless of where a future week sorts. Historical offers
   with no current-week counterpart still show, flattened as before. */
export function collectWeekOffersDetailed(
  weeks: readonly StoredWeekOffersInput[],
  now: Date | string = new Date(),
): CollectStoredOffersResult {
  const { year, week } = isoWeekAndYear(now);
  const ordered = [...weeks].sort(
    (a, b) => a.year - b.year || a.week_number - b.week_number,
  );
  const isCurrentWeek = (entry: StoredWeekOffersInput): boolean =>
    entry.year === year && entry.week_number === week;
  const raws = [
    ...ordered.filter((entry) => !isCurrentWeek(entry)),
    ...ordered.filter(isCurrentWeek),
  ].map((entry) => entry.offers);
  return collectStoredOffersDetailed(raws);
}

export interface SerializeStoredOffersResult {
  /** The serialised weeks.offers JSON value. */
  raw: string;
  /** Stored items that do not validate and were preserved unchanged. */
  skipped: number;
}

/* Append to a store bucket list, creating the bucket on first use. */
function pushToBucket<T>(buckets: Map<string, T[]>, bucket: string, value: T): void {
  const list = buckets.get(bucket) ?? [];
  list.push(value);
  buckets.set(bucket, list);
}

/* Raw stored items that no longer validate, bucketed by the store they were
   stored under. Handles every shape parseStoredOffers() reads (stored map,
   bare array, { offers: [...] }) so the write path can carry them through
   unchanged instead of deleting data it does not understand (#25 round 5).
   An item without a usable store string from a bare list is kept under
   "unknown" so it still round-trips and is still counted as skipped. */
function invalidStoredItems(
  existingRaw?: string | null,
): Map<string, unknown[]> {
  const byStore = new Map<string, unknown[]>();
  if (!existingRaw || !existingRaw.trim()) return byStore;
  let parsed: unknown;
  try {
    parsed = JSON.parse(existingRaw) as unknown;
  } catch {
    /* #25 round 6 fund 3: a wholly unreadable column is preserved as one
       raw item under "unknown" — counted as skipped, never dropped, so a
       later write cannot silently overwrite corrupt data it never read. */
    byStore.set('unknown', [existingRaw]);
    return byStore;
  }
  const collect = (bucket: string, items: readonly unknown[]): void => {
    for (const item of items) {
      if (!validateImport([item]).ok) pushToBucket(byStore, bucket, item);
    }
  };
  const bucketFor = (item: unknown): string =>
    isRecord(item) && typeof item.store === 'string' && item.store.trim()
      ? item.store.trim()
      : 'unknown';
  if (Array.isArray(parsed)) {
    for (const item of parsed) collect(bucketFor(item), [item]);
  } else if (isRecord(parsed)) {
    /* #25 round 7 fund 1: read BOTH forms of a mixed column — invalid
       legacy-array items (bucketed by their own store field) and invalid
       bucket items (bucketed by their bucket key) — so neither form's
       preserved/skipped items are lost when the legacy key is dropped. */
    if (Array.isArray(parsed.offers)) {
      for (const item of parsed.offers) collect(bucketFor(item), [item]);
    }
    for (const [storeKey, value] of Object.entries(parsed)) {
      if (isRecord(value) && Array.isArray(value.items)) collect(storeKey, value.items);
    }
    /* A top-level `offers` that is present but not an array would be
       deleted by the write path (round 6 fund 1) — preserve the value
       itself under "unknown" instead of losing it. */
    if (Object.hasOwn(parsed, 'offers') && !Array.isArray(parsed.offers)) {
      pushToBucket(byStore, 'unknown', parsed.offers);
    }
  } else {
    /* Valid JSON, but neither a list nor a map (a bare string/number/…):
       preserve the parsed value as one unreadable item. */
    byStore.set('unknown', [parsed]);
  }
  return byStore;
}

/* Original stored items by identity, read from every form
   parseStoredOffers() reads — including BOTH forms of a mixed column
   (#25 round 7 funds 1 and 4): legacy-array items first, then bucket
   items, so a bucket original wins a duplicate identity. The write path
   merges the known (normalised) fields INTO these original objects, so
   unknown fields they carry (note, flyerDay, …) are preserved instead of
   being rebuilt away from fixed fields alone. Only items that validate
   are indexed; invalid ones round-trip raw via invalidStoredItems(). */
function storedOriginalsByIdentity(
  existingRaw?: string | null,
): Map<string, Record<string, unknown>> {
  const byIdentity = new Map<string, Record<string, unknown>>();
  if (!existingRaw || !existingRaw.trim()) return byIdentity;
  let parsed: unknown;
  try {
    parsed = JSON.parse(existingRaw) as unknown;
  } catch {
    return byIdentity;
  }
  const collect = (items: readonly unknown[]): void => {
    for (const item of items) {
      if (!isRecord(item)) continue;
      const result = validateImport([item]);
      if (result.ok) byIdentity.set(offerIdentity(result.offers[0]), item);
    }
  };
  if (Array.isArray(parsed)) {
    collect(parsed);
  } else if (isRecord(parsed)) {
    if (Array.isArray(parsed.offers)) collect(parsed.offers);
    for (const value of Object.values(parsed)) {
      if (isRecord(value) && Array.isArray(value.items)) collect(value.items);
    }
  }
  return byIdentity;
}

export interface MergedStoredItemResult {
  item: Record<string, unknown>;
  /** Unknown fields that could not be represented in JSON and were dropped. */
  lost: number;
}

/* Merge an offer's known fields into its original stored object
   (#25 round 7 fund 4): the original is the base, the offer's fields
   overlay it (normalised known values and any unknown fields the offer
   itself carries win), and `undefined` offer values never erase an
   original value. An unknown field whose value JSON cannot represent
   (undefined/function/symbol/bigint) is dropped and counted in `lost`
   so the caller can report it in `skipped` instead of losing it
   silently. Object.defineProperty is used for every overlay so a
   "__proto__" key stays a real, own key (#25 round 7 fund 3). */
function mergeOfferIntoOriginal(
  offer: Offer,
  original: Record<string, unknown> | undefined,
): MergedStoredItemResult {
  const merged: Record<string, unknown> = original ? { ...original } : {};
  let lost = 0;
  for (const [key, value] of Object.entries(offer)) {
    if (value === undefined) {
      if (!KNOWN_OFFER_KEYS.has(key) && !Object.hasOwn(merged, key)) lost += 1;
      continue;
    }
    if (
      !KNOWN_OFFER_KEYS.has(key) &&
      (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint')
    ) {
      lost += 1;
      continue;
    }
    Object.defineProperty(merged, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return { item: merged, lost };
}

/* Serialise offers back into the weeks.offers column, preserving unrelated
   legacy fields of the existing map (e.g. a flyer's day) per store. Stored
   items that do not validate are written back unchanged (raw JSON, in their
   original store bucket) and reported as `skipped` — the write path must
   never silently delete an item it no longer understands (#25 round 5).
   Valid items that are absent from `offers` (an intentional removal) are
   still removed. */
export interface SerializeStoredOffersOptions {
  /** Offer identities this write removes; kept in the written column as
      removal tombstones so the read model keeps hiding identical posts
      in older weeks (#25 round 6 fund 2). */
  removedIdentities?: readonly string[];
}

export function serializeStoredOffersDetailed(
  offers: readonly Offer[],
  existingRaw?: string | null,
  options: SerializeStoredOffersOptions = {},
): SerializeStoredOffersResult {
  /* #25 round 7 fund 3: base and out are null-prototype objects. A
     data-driven store key such as "__proto__" must become a REAL key:
     assigning it on an ordinary object invokes the Object.prototype
     setter, reconfigures the object's prototype and loses the bucket
     (the column serialises to `{}`). On a null-prototype object there is
     no setter in the chain, lookups for missing keys (including
     "constructor"/"toString"/"__proto__") yield undefined instead of
     inherited values, and JSON.stringify emits every bucket. */
  let base: Record<string, unknown> = Object.create(null);
  if (existingRaw && existingRaw.trim()) {
    try {
      const parsed = JSON.parse(existingRaw) as unknown;
      if (isRecord(parsed)) {
        base = Object.assign(Object.create(null), parsed);
      }
    } catch {
      // Keep the empty null-prototype base above.
    }
  }

  const byStore = new Map<string, Offer[]>();
  for (const offer of offers) pushToBucket(byStore, offer.store, offer);

  const invalidByStore = invalidStoredItems(existingRaw);
  let skipped = [...invalidByStore.values()].reduce((sum, list) => sum + list.length, 0);
  const originals = storedOriginalsByIdentity(existingRaw);

  const out: Record<string, unknown> = Object.assign(Object.create(null), base);
  /* #25 round 6 fund 1 + round 7 fund 1: a legacy top-level `offers` key
     must never shadow the new store buckets. By this point both forms
     of a mixed column have been read (parseStoredOffers for the valid
     posts the caller passes in `offers`, invalidStoredItems for the
     preserved ones below), so the legacy key is now safe to drop: the
     rewritten column's only source is the bucket structure. */
  delete out.offers;
  for (const [storeKey, value] of Object.entries(base)) {
    if (storeKey === 'offers') continue;
    if (isRecord(value) && Array.isArray(value.items) && !byStore.has(storeKey)) {
      const preserved = invalidByStore.get(storeKey) ?? [];
      out[storeKey] = preserved.length > 0
        ? { ...value, items: preserved }
        : { ...value, live: false, count: 0, items: [] };
    }
  }
  for (const [store, list] of byStore) {
    const previous = isRecord(base[store]) ? base[store] : {};
    const preserved = invalidByStore.get(store) ?? [];
    /* #25 round 7 fund 4: merge each offer's known fields into its
       original stored object so unknown fields survive the write;
       unknown fields that cannot be represented in JSON are reported
       in `skipped` (added to the invalid-item count above). */
    const storedItems = list.map((offer) => {
      const merged = mergeOfferIntoOriginal(offer, originals.get(offerIdentity(offer)));
      skipped += merged.lost;
      return merged.item;
    });
    const items: unknown[] = [...storedItems, ...preserved];
    out[store] = { ...previous, live: true, count: items.length, items };
  }
  /* Invalid items whose bucket had no entry in the stored map (bare-array
     or { offers } shapes, or a store string that is not a known shop):
     keep them under their bucket so nothing is lost on write. */
  for (const [store, preserved] of invalidByStore) {
    /* Object.hasOwn, not `in` (#25 round 6 fund 1): `in` also sees the
       prototype chain, so a preserved bucket named e.g. "constructor" or
       "toString" would look present and be dropped. */
    if (!byStore.has(store) && !Object.hasOwn(out, store)) {
      const previous = isRecord(base[store]) ? base[store] : {};
      out[store] = { ...previous, live: false, count: preserved.length, items: preserved };
    }
  }

  /* Removal tombstones (#25 round 6 fund 2): drop tombstones for
     identities this write (re-)adds, then record this write's removals
     on their store bucket so the read model keeps those identities
     hidden even though older weeks still hold their copies. */
  const present = new Set(offers.map((offer) => offerIdentity(offer)));
  for (const [storeKey, value] of Object.entries(out)) {
    if (!isRecord(value) || !Array.isArray(value.removedIdentities)) continue;
    const kept = value.removedIdentities.filter(
      (identity): identity is string =>
        typeof identity === 'string' && !present.has(identity),
    );
    if (kept.length > 0) {
      out[storeKey] = { ...value, removedIdentities: kept };
    } else {
      const copy = { ...value };
      delete copy.removedIdentities;
      out[storeKey] = copy;
    }
  }
  for (const identity of options.removedIdentities ?? []) {
    if (present.has(identity)) continue;
    const store = identity.split('|')[0] ?? 'unknown';
    const existingBucket = out[store];
    if (isRecord(existingBucket)) {
      const previous = Array.isArray(existingBucket.removedIdentities)
        ? existingBucket.removedIdentities.filter(
            (entry): entry is string => typeof entry === 'string',
          )
        : [];
      out[store] = {
        ...existingBucket,
        removedIdentities: previous.includes(identity) ? previous : [...previous, identity],
      };
    } else {
      out[store] = {
        ...(existingBucket !== undefined ? { legacy: existingBucket } : {}),
        live: false,
        count: 0,
        items: [],
        removedIdentities: [identity],
      };
    }
  }
  return { raw: JSON.stringify(out), skipped };
}

export function serializeStoredOffers(
  offers: readonly Offer[],
  existingRaw?: string | null,
  options: SerializeStoredOffersOptions = {},
): string {
  return serializeStoredOffersDetailed(offers, existingRaw, options).raw;
}
