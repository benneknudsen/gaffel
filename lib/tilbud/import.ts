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
// incoming offer with the same identity replaces the existing one (that is
// how a corrected price lands), while different items or validity periods
// are never mixed together.
//
// Storage: offers live inside the existing weeks.offers JSON column as a map
// store -> { live, day, count, items } (the column's original shape, extended
// with the item list). parseStoredOffers() also reads a bare array and an
// { offers: [...] } object, validates item by item, and returns the valid
// offers plus how many items were skipped — one bad stored item never drops
// the rest, and legacy/corrupt values yield no offers.

import {
  isOfferStore,
  isValidPriceOre,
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
      offers.push({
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
      });
    }
  });

  return errors.length > 0 ? { ok: false, errors } : { ok: true, offers };
}

/* Merge incoming into existing by offer identity. Inputs are never mutated;
   an incoming offer replaces an existing one with the same identity (price
   correction), and applying the same incoming list twice changes nothing. */
export function mergeOffers(existing: readonly Offer[], incoming: readonly Offer[]): Offer[] {
  const byIdentity = new Map<string, Offer>();
  for (const offer of [...existing, ...incoming]) {
    byIdentity.set(offerIdentity(offer), offer);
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
    return { offers: [], skipped: 0 };
  }
  let list: unknown[] = [];
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (isRecord(parsed) && Array.isArray(parsed.offers)) {
    list = parsed.offers;
  } else if (isRecord(parsed)) {
    list = Object.values(parsed).flatMap((value) =>
      isRecord(value) && Array.isArray(value.items) ? value.items : [],
    );
  }
  if (list.length === 0) return { offers: [], skipped: 0 };

  const offers: Offer[] = [];
  let skipped = 0;
  for (const item of list) {
    const result = validateImport([item]);
    if (result.ok) offers.push(...result.offers);
    else skipped += 1;
  }
  return { offers, skipped };
}

export interface CollectStoredOffersResult {
  offers: Offer[];
  /** Total invalid items skipped across all raws. */
  skipped: number;
}

/* Flatten the offers of several weeks.offers values into one deduplicated
   list (later weeks win on identical identity), reporting skipped items. */
export function collectStoredOffersDetailed(
  raws: readonly (string | null | undefined)[],
): CollectStoredOffersResult {
  const offers: Offer[] = [];
  let skipped = 0;
  for (const raw of raws) {
    const parsed = parseStoredOffers(raw);
    skipped += parsed.skipped;
    offers.push(...parsed.offers);
  }
  return { offers: mergeOffers([], offers), skipped };
}

export function collectStoredOffers(raws: readonly (string | null | undefined)[]): Offer[] {
  return collectStoredOffersDetailed(raws).offers;
}

/* Serialise offers back into the weeks.offers column, preserving unrelated
   legacy fields of the existing map (e.g. a flyer's day) per store. */
export function serializeStoredOffers(
  offers: readonly Offer[],
  existingRaw?: string | null,
): string {
  let base: Record<string, unknown> = {};
  if (existingRaw && existingRaw.trim()) {
    try {
      const parsed = JSON.parse(existingRaw) as unknown;
      if (isRecord(parsed)) base = { ...parsed };
    } catch {
      base = {};
    }
  }

  const byStore = new Map<string, Offer[]>();
  for (const offer of offers) {
    const list = byStore.get(offer.store) ?? [];
    list.push(offer);
    byStore.set(offer.store, list);
  }

  const out: Record<string, unknown> = { ...base };
  for (const [storeKey, value] of Object.entries(base)) {
    if (isRecord(value) && Array.isArray(value.items) && !byStore.has(storeKey)) {
      out[storeKey] = { ...value, live: false, count: 0, items: [] };
    }
  }
  for (const [store, list] of byStore) {
    const previous = isRecord(base[store]) ? base[store] : {};
    out[store] = { ...previous, live: true, count: list.length, items: list };
  }
  return JSON.stringify(out);
}
