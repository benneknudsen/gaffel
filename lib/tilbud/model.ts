// Offer model (issue #25): a price the household itself entered or imported,
// with documented origin. gaffel never fetches a flyer — every offer here
// comes from manual entry ("manual" / "user-entered") or from a JSON file the
// household's own tool produced ("json" / "user-imported"). Dates are
// YYYY-MM-DD strings so validity can be compared lexicographically;
// importedAt is a full ISO timestamp. priceOre is øre (1295 = 12,95 kr) or
// null when the price is unknown — such offers are never presented as current.

export const OFFER_STORES = ['lidl', 'rema', 'netto'] as const;

export type OfferStore = (typeof OFFER_STORES)[number];

export const OFFER_STORE_LABELS: Record<OfferStore, string> = {
  lidl: 'Lidl',
  rema: 'REMA 1000',
  netto: 'Netto',
};

export type OfferSource = 'manual' | 'json';

/* Provenance is the field that gates model processing (see
   provenanceBlocksModel in lib/gaffel-weekflow.ts): only "user-entered" and
   "user-imported" are expressly approved. The `source` field alone is not a
   licence — an offer with source "json" but unknown provenance is blocked. */
export type OfferProvenance = 'user-entered' | 'user-imported';

export interface Offer {
  store: OfferStore;
  itemKey: string;
  label: string;
  /** Price in øre, or null when unknown. Never shown as a current price then. */
  priceOre: number | null;
  /** First valid day, YYYY-MM-DD (inclusive). */
  validFrom: string;
  /** Last valid day, YYYY-MM-DD (inclusive). */
  validTo: string;
  /** When the offer entered gaffel (ISO timestamp), set by the server. */
  importedAt: string;
  source: OfferSource;
  sourceId: string;
  provenance: OfferProvenance;
}

export type OfferStatus = 'current' | 'expired' | 'unknown-price';

export function isOfferStore(value: unknown): value is OfferStore {
  return typeof value === 'string' && (OFFER_STORES as readonly string[]).includes(value);
}

/* Identity used for idempotent merging: same store + item + validity period
   is the same offer, even when the price was corrected. Different periods
   or items stay separate offers. */
export function offerIdentity(
  offer: Pick<Offer, 'store' | 'itemKey' | 'validFrom' | 'validTo'>,
): string {
  return [offer.store, offer.itemKey, offer.validFrom, offer.validTo].join('|');
}

/* The one Danish calendar-day calculation: the YYYY-MM-DD day in
   Europe/Copenhagen (via sv-SE formatting), never the UTC day. Between
   00:00 and 02:00 local time the UTC day is still yesterday, so
   toISOString() would call an offer that expired yesterday "current"
   and one starting today "expired". statusOf and the ISO-week
   calculation below both go through this. */
const danishDayFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Copenhagen',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function danishDay(now: Date | string): string {
  const date = typeof now === 'string' ? new Date(now) : now;
  return danishDayFormat.format(date);
}

/* ISO-8601 week-number and week-year for the Danish calendar day of
   `now`, computed in UTC from that day so DST transitions cannot shift
   it — the same day statusOf uses, so an offer imported at 00:30
   Danish time lands in the week Danish households are actually in,
   even on a UTC server. */
export function isoWeekAndYear(now: Date | string): { year: number; week: number } {
  const [yearText, monthText, dayText] = danishDay(now).split('-');
  const date = new Date(Date.UTC(Number(yearText), Number(monthText) - 1, Number(dayText), 12));
  const day = (date.getUTCDay() + 6) % 7; // Monday = 0
  date.setUTCDate(date.getUTCDate() - day + 3); // Thursday of this week
  const year = date.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(year, 0, 4, 12));
  const firstDay = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDay + 3);
  const week =
    1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 24 * 60 * 60 * 1000));
  return { year, week };
}

/* Monday..Sunday (YYYY-MM-DD) of an ISO week: the Monday of week 1 is the
   Monday of the week containing 4 January of the ISO week-year. Computed
   in UTC at noon so DST cannot shift the range. This is the planned-week
   range /uge/start reads offers for — historical weeks included, never
   today's week. */
export function isoWeekRange(year: number, week: number): { from: string; to: string } {
  const monday = new Date(Date.UTC(year, 0, 4, 12));
  monday.setUTCDate(
    monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7) + (week - 1) * 7,
  );
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return { from: monday.toISOString().slice(0, 10), to: sunday.toISOString().slice(0, 10) };
}

/* What statusOf measures against: a single day (Date/string, legacy "is it
   current today") or a planned week's Monday..Sunday range (an offer is
   current for that week when its validity overlaps the week). */
export type OfferStatusReference = Date | string | { from: string; to: string };

/* A usable price is a positive whole number of øre up to a sane ceiling
   (10.000.000 øre = 100.000 kr). Zero, negatives, fractions, non-numbers and
   anything above the ceiling are not prices at all (#25 round 2): they are
   "unknown-price", never "current". */
export const MAX_PRICE_ORE = 10_000_000;

export function isValidPriceOre(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= MAX_PRICE_ORE
  );
}

/* An offer is only usable as a current price when it has a valid price (see
   isValidPriceOre) and the reference falls inside its validity window. With
   a Date/string reference that is the single Danish day; with a planned
   week's {from,to} range it is overlap with that week (the same overlap
   offers.listValid(from, to) selects), so planning a historical week uses
   that week's offers — never today's. A missing or invalid price is
   "unknown-price"; outside the window is reported "expired" (which in v1
   also covers not-yet-valid offers — there is no upcoming state), so
   expired or unknown prices never appear as current. */
export function statusOf(
  offer: Pick<Offer, 'priceOre' | 'validFrom' | 'validTo'>,
  now: OfferStatusReference,
): OfferStatus {
  if (!isValidPriceOre(offer.priceOre)) {
    return 'unknown-price';
  }
  if (!(now instanceof Date) && typeof now === 'object') {
    return offer.validFrom <= now.to && offer.validTo >= now.from ? 'current' : 'expired';
  }
  const today = danishDay(now);
  return today < offer.validFrom || today > offer.validTo ? 'expired' : 'current';
}

export function isCurrent(
  offer: Pick<Offer, 'priceOre' | 'validFrom' | 'validTo'>,
  now: OfferStatusReference,
): boolean {
  return statusOf(offer, now) === 'current';
}

export interface OfferSummary {
  current: Offer[];
  expired: Offer[];
  unknownPrice: Offer[];
}

/* Split offers by status for display: only `current` may be shown as an
   actual offer; the other two groups are explicitly not current. */
export function summarizeOffers(
  offers: readonly Offer[],
  now: OfferStatusReference = new Date(),
): OfferSummary {
  const summary: OfferSummary = { current: [], expired: [], unknownPrice: [] };
  for (const offer of offers) {
    const status = statusOf(offer, now);
    if (status === 'current') summary.current.push(offer);
    else if (status === 'expired') summary.expired.push(offer);
    else summary.unknownPrice.push(offer);
  }
  return summary;
}
