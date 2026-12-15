// Durable live week domain (issue #26). Pure, client-safe helpers shared by
// server reads/actions and client islands: ISO week navigation, all-seven-day
// ordering (keeping the four stored prototype slots), shopping line
// derivation, conservative offer matching in integer øre, and merge-on-
// identity refresh logic. No database imports here.

import {
  danishDay,
  isoWeekAndYear,
  isoWeekRange,
  isValidPriceOre,
  type Offer,
  type OfferStatusReference,
} from './tilbud/model';

export type WeekStatus = 'new' | 'draft' | 'locked';

export type WeekdayKey = 'man' | 'tir' | 'ons' | 'tor' | 'fre' | 'lor' | 'son';

export interface WeekdayDef {
  key: WeekdayKey;
  short: string;
  full: string;
  /* Stored week_items.slot values. man=1, tir=2, tor=3 and fre=4 are the
     #24 values and stay untouched; the three new weekdays take 5–7 so no
     existing stored row changes meaning. Chronological ordering comes from
     this array, never from the numeric slot. */
  slot: number;
}

export const WEEKDAYS: readonly WeekdayDef[] = [
  { key: 'man', short: 'Man', full: 'Mandag', slot: 1 },
  { key: 'tir', short: 'Tir', full: 'Tirsdag', slot: 2 },
  { key: 'ons', short: 'Ons', full: 'Onsdag', slot: 5 },
  { key: 'tor', short: 'Tor', full: 'Torsdag', slot: 3 },
  { key: 'fre', short: 'Fre', full: 'Fredag', slot: 4 },
  { key: 'lor', short: 'Lør', full: 'Lørdag', slot: 6 },
  { key: 'son', short: 'Søn', full: 'Søndag', slot: 7 },
];

export const WEEKDAY_KEYS: readonly WeekdayKey[] = WEEKDAYS.map((d) => d.key);

export const DAY_SLOTS: Readonly<Record<WeekdayKey, number>> = {
  man: 1,
  tir: 2,
  ons: 5,
  tor: 3,
  fre: 4,
  lor: 6,
  son: 7,
};

export const DEFAULT_DAYS: readonly WeekdayKey[] = ['man', 'tir', 'tor', 'fre'];

export function isWeekdayKey(value: unknown): value is WeekdayKey {
  return typeof value === 'string' && (WEEKDAY_KEYS as readonly string[]).includes(value);
}

export function dayOrderIndex(key: WeekdayKey): number {
  return WEEKDAY_KEYS.indexOf(key);
}

export function dayDef(key: WeekdayKey): WeekdayDef {
  return WEEKDAYS.find((d) => d.key === key) as WeekdayDef;
}

export function normalizeDays(input: readonly unknown[]): WeekdayKey[] {
  const seen = new Set<WeekdayKey>();
  for (const value of input) {
    if (isWeekdayKey(value)) seen.add(value);
  }
  return WEEKDAY_KEYS.filter((key) => seen.has(key));
}

/* ───────── Explicit ISO week helpers ───────── */

export function currentIsoWeek(now: Date | string = new Date()): { year: number; week: number } {
  return isoWeekAndYear(now);
}

export function isValidIsoWeek(year: number, week: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(week)) return false;
  if (year < 1970 || year > 9999 || week < 1 || week > 53) return false;
  const { from } = isoWeekRange(year, week);
  const check = isoWeekAndYear(`${from}T12:00:00.000Z`);
  return check.year === year && check.week === week;
}

export function shiftIsoWeek(
  year: number,
  week: number,
  delta: number,
): { year: number; week: number } {
  const { from } = isoWeekRange(year, week);
  const [y, m, d] = from.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  date.setUTCDate(date.getUTCDate() + delta * 7);
  return isoWeekAndYear(date);
}

export function weekRange(year: number, week: number): { from: string; to: string } {
  return isoWeekRange(year, week);
}

/* ───────── Formatting ───────── */

export function formatOre(ore: number | null | undefined): string {
  if (ore == null || !Number.isFinite(ore)) return 'Ukendt';
  const rounded = Math.trunc(ore);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  const kr = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, '0');
  const krText = String(kr).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${krText},${rest}`;
}

export function formatQty(qty: number | null, unit: string): string {
  if (qty == null || !Number.isFinite(qty)) return 'Ukendt mængde';
  const num = Number.isInteger(qty) ? String(qty) : String(Math.round(qty * 1000) / 1000).replace('.', ',');
  const trimmedUnit = unit.trim();
  return trimmedUnit ? `${num} ${trimmedUnit}` : num;
}

/* ───────── Stable identities and conservative matching ───────── */

function foldDanish(value: string): string {
  return value
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .replace(/å/g, 'aa');
}

export function normalizeItemText(value: string): string {
  return foldDanish(String(value ?? ''))
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeUnit(unit: string): string {
  return normalizeItemText(unit);
}

export function ingredientIdentity(name: string, unit: string): string {
  return `ing:${normalizeItemText(name)}:${normalizeUnit(unit)}`;
}

/* Only a whole count of the item itself is a definite amount. Weight/volume
   units (g, ml, l, kg) cannot be priced from a package offer without
   assuming a pack size, so they stay unknown. */
export function isCountableUnit(unit: string): boolean {
  const u = normalizeUnit(unit);
  return u === 'stk' || u === 'pcs';
}

export type LinePriceReason =
  | 'no-offer'
  | 'not-current'
  | 'offer-without-price'
  | 'ambiguous-offer'
  | 'ambiguous-amount'
  | 'extra-no-price';

export interface OfferPriceMeta {
  store: string;
  label: string;
  validFrom: string;
  validTo: string;
  source: Offer['source'];
  provenance: Offer['provenance'];
  importedAt: string;
}

export interface LinePrice {
  status: 'known' | 'unknown';
  reason: LinePriceReason | null;
  totalOre: number | null;
  unitPriceOre: number | null;
  offer: OfferPriceMeta | null;
}

function offerMeta(offer: Offer): OfferPriceMeta {
  return {
    store: offer.store,
    label: offer.label,
    validFrom: offer.validFrom,
    validTo: offer.validTo,
    source: offer.source,
    provenance: offer.provenance,
    importedAt: offer.importedAt,
  };
}

function referenceBounds(reference: OfferStatusReference): { from: string; to: string } {
  if (reference instanceof Date || typeof reference === 'string') {
    const day = danishDay(reference);
    return { from: day, to: day };
  }
  return { from: reference.from, to: reference.to };
}

function offerRelation(
  offer: Offer,
  reference: OfferStatusReference,
): 'current' | 'expired' | 'future' {
  const bounds = referenceBounds(reference);
  if (offer.validFrom <= bounds.to && offer.validTo >= bounds.from) return 'current';
  if (offer.validFrom > bounds.to) return 'future';
  return 'expired';
}

function offerCoversReference(offer: Offer, reference: OfferStatusReference): boolean {
  return offerRelation(offer, reference) === 'current';
}

function storeAllowed(offer: Offer, store: string | undefined): boolean {
  if (!store) return true;
  if (store === 'kombi') return offer.store === 'lidl' || offer.store === 'rema';
  if (store === 'lidl' || store === 'rema' || store === 'netto') return offer.store === store;
  return true;
}

function offerMatchesName(offer: Offer, normalizedName: string): boolean {
  if (!normalizedName) return false;
  return (
    normalizeItemText(offer.itemKey) === normalizedName ||
    normalizeItemText(offer.label) === normalizedName
  );
}

function unknownPrice(
  reason: LinePriceReason,
  unitPriceOre: number | null = null,
  offer: Offer | null = null,
): LinePrice {
  return {
    status: 'unknown',
    reason,
    totalOre: null,
    unitPriceOre,
    offer: offer ? offerMeta(offer) : null,
  };
}

/* Conservative offer pricing for one line. Matching is exact after
   normalisation against item_key or label, limited to the week's store(s),
   and only offers covering the reference day/range count. A future or
   expired offer never contributes; without a definite whole-item quantity
   or a valid integer-øre price the line is unknown, never 0. */
export function priceShoppingLine(
  line: { name: string; qty: number | null; unit: string },
  offers: readonly Offer[],
  reference: OfferStatusReference,
  store?: string,
): LinePrice {
  const normalizedName = normalizeItemText(line.name);
  const matching = offers.filter(
    (offer) => storeAllowed(offer, store) && offerMatchesName(offer, normalizedName),
  );
  if (matching.length === 0) return unknownPrice('no-offer');

  const covering = matching.filter((offer) => offerCoversReference(offer, reference));
  if (covering.length === 0) {
    const future = matching
      .filter((offer) => offerRelation(offer, reference) === 'future')
      .sort(
        (a, b) =>
          a.validFrom.localeCompare(b.validFrom) ||
          a.validTo.localeCompare(b.validTo) ||
          a.label.localeCompare(b.label),
      );
    const relevant = future.find((offer) => isValidPriceOre(offer.priceOre)) ?? future[0] ?? null;
    /* Future offers stay visible with their source/validity, but never
       contribute a price; expired offers are not surfaced as a price. */
    return unknownPrice('not-current', null, relevant);
  }

  if (covering.length > 1) {
    return unknownPrice('ambiguous-offer');
  }

  const offer = covering[0];
  if (!isValidPriceOre(offer.priceOre)) {
    return unknownPrice('offer-without-price', null, offer);
  }

  const qty = line.qty;
  if (
    qty == null ||
    !Number.isFinite(qty) ||
    qty <= 0 ||
    !Number.isInteger(qty) ||
    !isCountableUnit(line.unit)
  ) {
    return unknownPrice('ambiguous-amount', offer.priceOre, offer);
  }

  const totalOre = offer.priceOre * qty;
  if (!Number.isSafeInteger(totalOre)) {
    return unknownPrice('ambiguous-amount', offer.priceOre, offer);
  }

  return {
    status: 'known',
    reason: null,
    totalOre,
    unitPriceOre: offer.priceOre,
    offer: offerMeta(offer),
  };
}

export interface PricedLine<T> {
  line: T;
  price: LinePrice;
}

export interface PricedList<T> {
  lines: Array<PricedLine<T>>;
  totalOre: number | null;
  knownTotalOre: number;
  unknownCount: number;
}

export function priceShoppingList<T extends { name: string; qty: number | null; unit: string }>(
  lines: readonly T[],
  offers: readonly Offer[],
  reference: OfferStatusReference,
  store?: string,
): PricedList<T> {
  const priced = lines.map((line) => ({
    line,
    price: priceShoppingLine(line, offers, reference, store),
  }));
  let total = 0;
  let knownTotal = 0;
  let unknownCount = 0;
  for (const entry of priced) {
    if (entry.price.totalOre == null) {
      unknownCount += 1;
    } else {
      total += entry.price.totalOre;
      knownTotal += entry.price.totalOre;
    }
  }
  return {
    lines: priced,
    totalOre: unknownCount > 0 ? null : total,
    knownTotalOre: knownTotal,
    unknownCount,
  };
}

/* ───────── Derived shopping lines from planned recipes ───────── */

export interface IngredientInput {
  name: string;
  qty: number;
  unit: string;
}

export interface RecipeInput {
  recipeId: string;
  recipeName: string;
  ingredients: readonly IngredientInput[];
}

export interface DerivedLine {
  identity: string;
  name: string;
  qty: number | null;
  unit: string;
  qtyLabel: string;
  sourceRecipeIds: string[];
}

function roundQty(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

export function deriveShoppingLines(recipes: readonly RecipeInput[]): DerivedLine[] {
  const map = new Map<
    string,
    { identity: string; name: string; qty: number | null; unit: string; sourceRecipeIds: string[] }
  >();

  for (const recipe of recipes) {
    for (const ing of recipe.ingredients) {
      const name = typeof ing.name === 'string' ? ing.name.trim() : '';
      if (!name) continue;
      const unit = typeof ing.unit === 'string' ? ing.unit.trim() : '';
      const identity = ingredientIdentity(name, unit);
      const qty =
        typeof ing.qty === 'number' && Number.isFinite(ing.qty) && ing.qty > 0 ? ing.qty : null;
      const existing = map.get(identity);
      if (!existing) {
        map.set(identity, {
          identity,
          name,
          qty,
          unit,
          sourceRecipeIds: [recipe.recipeId],
        });
        continue;
      }
      if (!existing.sourceRecipeIds.includes(recipe.recipeId)) {
        existing.sourceRecipeIds.push(recipe.recipeId);
      }
      if (existing.qty == null || qty == null) existing.qty = null;
      else existing.qty = roundQty(existing.qty + qty);
    }
  }

  return Array.from(map.values()).map((entry) => ({
    ...entry,
    qtyLabel: formatQty(entry.qty, entry.unit),
  }));
}

/* ───────── Snapshot payloads and merge-on-identity refresh ───────── */

export interface SnapshotItemPayload {
  v: 1;
  identity: string;
  name: string;
  qty: number | null;
  unit: string;
  qtyLabel: string;
  checked: boolean;
  sourceRecipeIds: string[];
  [key: string]: unknown;
}

export interface ExtraLinePayload {
  id: string;
  name: string;
  qty: string;
  dept: string;
  at?: string;
  use: number[];
  tag: string;
  custom: true;
  checked: boolean;
  [key: string]: unknown;
}

const SNAPSHOT_CANONICAL_KEYS = new Set([
  'v',
  'identity',
  'name',
  'qty',
  'unit',
  'qtyLabel',
  'checked',
  'sourceRecipeIds',
]);

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function parseJsonRecord(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    return asRecord(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function snapshotPayloadFromRecord(raw: Record<string, unknown>, fallbackId: string): SnapshotItemPayload {
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : fallbackId || 'Vare';
  const unit = typeof raw.unit === 'string' ? raw.unit : '';
  const qty =
    typeof raw.qty === 'number' && Number.isFinite(raw.qty) && raw.qty > 0 ? raw.qty : null;
  const identity =
    typeof raw.identity === 'string' && raw.identity.trim()
      ? raw.identity
      : ingredientIdentity(name, unit) || fallbackId;
  return {
    ...raw,
    v: 1,
    identity,
    name,
    qty,
    unit,
    qtyLabel: typeof raw.qtyLabel === 'string' ? raw.qtyLabel : formatQty(qty, unit),
    checked: raw.checked === true,
    sourceRecipeIds: Array.isArray(raw.sourceRecipeIds)
      ? raw.sourceRecipeIds.filter((v): v is string => typeof v === 'string')
      : [],
  };
}

export function extraPayloadFromRecord(
  raw: Record<string, unknown>,
  fallbackId: string,
): ExtraLinePayload {
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : fallbackId;
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name : 'Ekstra vare';
  return {
    ...raw,
    id,
    name,
    qty: typeof raw.qty === 'string' ? raw.qty : '',
    dept: typeof raw.dept === 'string' && raw.dept ? raw.dept : 'groent',
    ...(typeof raw.at === 'string' ? { at: raw.at } : {}),
    use: Array.isArray(raw.use) ? raw.use.filter((v): v is number => typeof v === 'number') : [],
    tag: typeof raw.tag === 'string' ? raw.tag : '',
    custom: true,
    checked: raw.checked === true,
  };
}

export interface MergedSnapshot {
  lines: SnapshotItemPayload[];
  changed: boolean;
}

/* Merge generated snapshot lines by stable identity, never by position.
   A line whose identity and amount/unit/name are unchanged keeps its
   checked state; a changed quantity resets checked. Unknown/embedded keys
   already on the stored payload survive on the same identity. Obsolete
   generated lines drop out because the result is built from the derived
   list. */
export function mergeSnapshotWithDerived(
  derived: readonly DerivedLine[],
  existing: readonly SnapshotItemPayload[],
): MergedSnapshot {
  const parsed = existing.map((p) => snapshotPayloadFromRecord(p, p.identity));
  const parsedById = new Map<string, SnapshotItemPayload>();
  for (const payload of parsed) {
    if (!parsedById.has(payload.identity)) parsedById.set(payload.identity, payload);
  }

  const changed = snapshotDiffers(derived, parsed);
  const lines = derived.map((line) => {
    const previous = parsedById.get(line.identity);
    const extras: Record<string, unknown> = {};
    if (previous) {
      for (const [key, value] of Object.entries(previous)) {
        if (!SNAPSHOT_CANONICAL_KEYS.has(key)) extras[key] = value;
      }
    }
    const unchanged =
      !!previous &&
      previous.name === line.name &&
      previous.qty === line.qty &&
      previous.unit === line.unit;
    const next: SnapshotItemPayload = {
      ...extras,
      v: 1,
      identity: line.identity,
      name: line.name,
      qty: line.qty,
      unit: line.unit,
      qtyLabel: line.qtyLabel,
      checked: unchanged ? previous.checked === true : false,
      sourceRecipeIds: line.sourceRecipeIds.slice(),
    };
    return next;
  });
  return { lines, changed };
}

export function snapshotDiffers(
  derived: readonly DerivedLine[],
  existing: readonly SnapshotItemPayload[],
): boolean {
  const byId = new Map<string, SnapshotItemPayload>();
  for (const item of existing) {
    if (byId.has(item.identity)) return true;
    byId.set(item.identity, item);
  }
  if (derived.length !== existing.length) return true;
  for (const line of derived) {
    const stored = byId.get(line.identity);
    if (!stored) return true;
    if (stored.name !== line.name || stored.qty !== line.qty || stored.unit !== line.unit) {
      return true;
    }
  }
  return false;
}

/* Update one field on an extra payload while preserving every unknown and
   nested payload field; the stable id never changes. */
export function mergeExtraPatch(
  existing: ExtraLinePayload,
  patch: Partial<Pick<ExtraLinePayload, 'name' | 'qty' | 'dept' | 'at' | 'checked'>>,
): ExtraLinePayload {
  const next: ExtraLinePayload = { ...existing };
  if (typeof patch.name === 'string') next.name = patch.name;
  if (typeof patch.qty === 'string') next.qty = patch.qty;
  if (typeof patch.dept === 'string') next.dept = patch.dept;
  if (typeof patch.at === 'string') next.at = patch.at;
  if (typeof patch.checked === 'boolean') next.checked = patch.checked;
  return next;
}
