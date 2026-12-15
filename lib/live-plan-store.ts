// Server-side durable plan store (issue #26). Reads and writes only through
// lib/db (withHousehold() scopes every query by household), using the
// existing weeks/week_items/own_recipes/offers/setups schema. Every public
// mutation takes an explicit household id and ISO year/week; the server
// validates the household and never falls back to the first household or a
// prototype seed. Lock/refresh/reorder run inside one immediate SQLite
// transaction.

import { createHash, randomUUID } from 'node:crypto';
import {
  OwnershipError,
  assertOwnership,
  getDb,
  getHousehold,
  listHouseholds,
  migrate,
  withHousehold,
  type NewWeekItem,
  type OfferRecord,
  type OwnRecipeRecord,
  type SetupRecord,
  type WeekItemRecord,
  type WeekRecord,
} from './db';
import type { Setup } from './gaffel-state';
import { rowToForm, isExampleDraftForm, type OwnIngredient } from './opskrifter/mapping';
import {
  assessRecipeAllergens,
  parseSelectedAllergens,
  type AllergenAssessment,
} from './opskrifter/allergen-policy';
import { offerFromRecord } from './tilbud/import';
import { isoWeekAndYear, type Offer } from './tilbud/model';
import {
  DAY_SLOTS,
  DEFAULT_DAYS,
  dayOrderIndex,
  deriveShoppingLines,
  extraPayloadFromRecord,
  formatQty,
  isWeekdayKey,
  isValidIsoWeek,
  mergeExtraPatch,
  mergeSnapshotWithDerived,
  normalizeDays,
  parseJsonRecord,
  priceShoppingLine,
  priceShoppingList,
  snapshotDiffers,
  snapshotPayloadFromRecord,
  weekRange,
  type DerivedLine,
  type ExtraLinePayload,
  type LinePrice,
  type SnapshotItemPayload,
  type WeekStatus,
  type WeekdayKey,
} from './live-plan';

export type LiveSetup = Setup;

export interface LiveRecipeIngredient {
  name: string;
  qty: number;
  unit: string;
}

export interface LiveRecipeOption {
  id: string;
  name: string;
  servings: number;
  minutes: number;
  ingredients: LiveRecipeIngredient[];
  example: boolean;
  allergen: AllergenAssessment;
}

export interface LiveDishView {
  id: string;
  weekId: string;
  dayKey: WeekdayKey;
  slot: number;
  recipeId: string;
  recipeName: string;
  recipeMinutes: number | null;
  recipeServings: number | null;
  example: boolean;
  priceOre: number | null;
  price: LinePrice | null;
  allergen: AllergenAssessment;
}

export interface LiveShoppingLine {
  rowId: string;
  kind: 'item' | 'extra';
  identity: string;
  name: string;
  qtyText: string;
  dept: string;
  at: string;
  checked: boolean;
  price: LinePrice;
  sourceRecipeNames: string[];
}

export interface LiveShoppingState {
  locked: boolean;
  hasSnapshot: boolean;
  changedPlan: boolean;
  lines: LiveShoppingLine[];
  totalOre: number | null;
  checkedTotalOre: number | null;
  knownTotalOre: number;
  unknownCount: number;
  itemCount: number;
  extraCount: number;
  checkedCount: number;
  today: string;
}

export interface LivePlanPricing {
  lines: Array<{ identity: string; name: string; qtyLabel: string; price: LinePrice }>;
  totalOre: number | null;
  knownTotalOre: number;
  unknownCount: number;
}

export interface LiveAllergenDishWarning {
  dayKey: WeekdayKey;
  recipeId: string;
  recipeName: string;
  warning: string;
}

export interface LiveAllergenLoad {
  selectedAllergens: string[];
  conflicts: LiveAllergenDishWarning[];
  unknowns: LiveAllergenDishWarning[];
  blockedLock: boolean;
  blockedRefresh: boolean;
  requiresLockConfirmation: boolean;
  requiresRefreshConfirmation: boolean;
  lockFingerprint: string | null;
  refreshFingerprint: string | null;
}

export interface AllergenConfirmationInput {
  confirmed: boolean;
  fingerprint: string;
}

export interface LiveWeekLoad {
  household: { id: string; name: string };
  setup: LiveSetup;
  year: number;
  week: number;
  range: { from: string; to: string };
  status: WeekStatus;
  locked: boolean;
  days: WeekdayKey[];
  stores: string[];
  store: string;
  dishes: LiveDishView[];
  ownRecipes: LiveRecipeOption[];
  offers: Offer[];
  plannedPricing: LivePlanPricing;
  shopping: LiveShoppingState;
  today: string;
  allergen: LiveAllergenLoad;
}

export interface LiveFieldErrors {
  household?: string;
  week?: string;
  day?: string;
  recipe?: string;
  shopping?: string;
  form?: string;
  allergen?: string;
}

export interface ChosenWeekItem {
  id: string;
  weekId: string;
  dayKey: string;
  slot: number;
  recipeId: string;
  recipeName: string;
}

export type LiveMutationResult =
  | {
      ok: true;
      state: LiveWeekLoad;
      alreadyLocked?: boolean;
      weekItem?: ChosenWeekItem;
    }
  | { ok: false; fieldErrors: LiveFieldErrors };

export interface LoadOptions {
  today?: string | Date;
}

const HOUSEHOLD_NOT_FOUND = 'Husstanden blev ikke fundet.';
const WEEK_NOT_FOUND = 'Ugen blev ikke fundet.';
const RECIPE_NOT_FOUND = 'Opskriften blev ikke fundet.';
const DAY_INVALID = 'Vælg en gyldig ugedag.';
const DAY_NEEDED = 'Vælg mindst én aften.';
const DAY_RECIPE_NEEDED = 'Vælg en egen ret til hver valgt aften.';

const ALL_STORE_KEYS = ['lidl', 'rema', 'netto'] as const;
const STORE_CHOICES = ['lidl', 'rema', 'kombi'] as const;

const NEUTRAL_SETUP: LiveSetup = {
  adults: 2,
  kids: 0,
  kidName: '',
  filters: [],
  zip: '',
  shops: [],
  ai: '',
  weekStores: null,
  protein: 'ingen præference',
  avoid: [],
  allergens: [],
};

function parseList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function setupFromRecord(saved: SetupRecord | null, householdId: string): LiveSetup {
  if (!saved) return { ...NEUTRAL_SETUP, filters: [], shops: [], avoid: [], allergens: [] };
  assertOwnership(householdId, saved);
  return {
    adults: saved.adults,
    kids: saved.kids,
    kidName: saved.kid_name,
    filters: parseList(saved.filters),
    zip: saved.zip,
    shops: parseList(saved.shops),
    ai: saved.ai,
    weekStores: saved.week_stores ? parseList(saved.week_stores) : null,
    protein: saved.protein || 'ingen præference',
    avoid: parseList(saved.avoid),
    allergens: parseList(saved.allergens),
  };
}

function defaultStoresForSetup(setup: LiveSetup): string[] {
  if (setup.weekStores && setup.weekStores.length) {
    const valid = setup.weekStores.filter((s) => (ALL_STORE_KEYS as readonly string[]).includes(s));
    if (valid.length) return valid;
  }
  const mapped: string[] = [];
  for (const shop of setup.shops) {
    const lower = shop.toLowerCase();
    if (lower.includes('lidl') && !mapped.includes('lidl')) mapped.push('lidl');
    if (lower.includes('rema') && !mapped.includes('rema')) mapped.push('rema');
    if (lower.includes('netto') && !mapped.includes('netto')) mapped.push('netto');
  }
  return mapped;
}

function normalizeStoreChoice(value: string | undefined, stores: readonly string[]): string {
  if (value && (STORE_CHOICES as readonly string[]).includes(value)) return value;
  if (stores.includes('rema') && !stores.includes('lidl')) return 'rema';
  return 'lidl';
}

function todayString(now?: string | Date): string {
  if (typeof now === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(now)) return now;
  const date = now instanceof Date ? now : typeof now === 'string' ? new Date(now) : new Date();
  // danishDay is the one Danish calendar-day calculation (lib/tilbud/model).
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Copenhagen',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

function resolveHouseholdId(householdId: unknown): string | null {
  if (typeof householdId !== 'string') return null;
  const id = householdId.trim();
  if (!id) return null;
  return getHousehold(id) ? id : null;
}

function recipeOptionFromForm(
  form: ReturnType<typeof rowToForm>,
  allergen: AllergenAssessment,
): LiveRecipeOption | null {
  if (!form.id) return null;
  return {
    id: form.id,
    name: form.name,
    servings: form.servings,
    minutes: form.minutes,
    ingredients: form.ingredients.map((ing: OwnIngredient) => ({
      name: ing.name,
      qty: ing.qty,
      unit: ing.unit,
    })),
    example: isExampleDraftForm(form),
    allergen,
  };
}

function recipeInputFor(rec: LiveRecipeOption) {
  return {
    recipeId: rec.id,
    recipeName: rec.name,
    ingredients: rec.ingredients.map((ing) => ({
      name: ing.name,
      qty: ing.qty,
      unit: ing.unit,
    })),
  };
}

interface AllergenDishEntry {
  dayKey: WeekdayKey;
  dish: WeekItemRecord | undefined;
  recipe: OwnRecipeRecord | null;
  recipeName: string;
  assessment: AllergenAssessment | null;
}

function normalizeStatusValue(value: unknown): WeekStatus {
  return value === 'new' || value === 'draft' || value === 'locked' ? value : 'new';
}

/* One server-side evaluation path shared by reads, choose/swap, lock and
   refresh. It always reads the latest saved setup allergens and the latest
   persisted recipe row through the household scope, never client data. */
function collectWeekAllergenEntries(
  scope: ReturnType<typeof withHousehold>,
  householdId: string,
  days: readonly WeekdayKey[],
  items: readonly WeekItemRecord[],
  selectedAllergens: readonly string[],
): AllergenDishEntry[] {
  const dishByDay = new Map<WeekdayKey, WeekItemRecord>();
  for (const item of items) {
    if (item.kind === 'dish' && isWeekdayKey(item.day_key) && !dishByDay.has(item.day_key)) {
      dishByDay.set(item.day_key, item);
    }
  }
  return days.map((dayKey) => {
    const dish = dishByDay.get(dayKey);
    if (!dish) {
      return { dayKey, dish: undefined, recipe: null, recipeName: '', assessment: null };
    }
    let recipe: OwnRecipeRecord | null = null;
    try {
      recipe = scope.ownRecipes.getById(dish.recipe_id);
    } catch (err) {
      if (!(err instanceof OwnershipError)) throw err;
      recipe = null;
    }
    if (recipe) assertOwnership(householdId, recipe);
    if (!recipe) {
      const payload = parseJsonRecord(dish.payload);
      const name = typeof payload.name === 'string' ? payload.name : '';
      return { dayKey, dish, recipe: null, recipeName: name, assessment: null };
    }
    const form = rowToForm(recipe);
    const example = isExampleDraftForm(form);
    const assessment = example
      ? null
      : assessRecipeAllergens(recipe.ingredients_json, selectedAllergens);
    return {
      dayKey,
      dish,
      recipe,
      recipeName: form.name || recipe.name,
      assessment,
    };
  });
}

function allergenWarnings(
  entries: readonly AllergenDishEntry[],
  decision: 'conflict' | 'unknown',
): LiveAllergenDishWarning[] {
  const out: LiveAllergenDishWarning[] = [];
  for (const entry of entries) {
    if (!entry.assessment || entry.assessment.decision !== decision) continue;
    out.push({
      dayKey: entry.dayKey,
      recipeId: entry.dish?.recipe_id ?? entry.recipe?.id ?? '',
      recipeName: entry.recipeName,
      warning: entry.assessment.warning ?? '',
    });
  }
  return out;
}

function buildAllergenFingerprint(
  kind: 'lock' | 'refresh',
  input: {
    householdId: string;
    year: number;
    week: number;
    status: WeekStatus;
    days: readonly WeekdayKey[];
    selectedAllergens: readonly string[];
    entries: readonly AllergenDishEntry[];
  },
): string {
  const payload = {
    kind,
    householdId: input.householdId,
    year: input.year,
    week: input.week,
    status: input.status,
    days: [...input.days],
    selectedAllergens: input.selectedAllergens
      .map((a) => a.trim().toLowerCase())
      .filter(Boolean)
      .sort(),
    dishes: input.entries
      .filter((entry) => entry.dish)
      .map((entry) => ({
        dayKey: entry.dayKey,
        recipeId: entry.dish?.recipe_id ?? '',
        recipeName: entry.recipe?.name ?? entry.recipeName,
        updatedAt: entry.recipe?.updated_at ?? null,
        ingredients: entry.recipe?.ingredients_json ?? null,
      })),
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function parseAllergenConfirmation(
  value: unknown,
): AllergenConfirmationInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const rec = value as Record<string, unknown>;
  if (rec.confirmed !== true) return null;
  if (typeof rec.fingerprint !== 'string' || !rec.fingerprint.trim()) return null;
  return { confirmed: true, fingerprint: rec.fingerprint };
}

function allergenBlockedMessage(
  action: 'lock' | 'refresh',
  conflicts: readonly LiveAllergenDishWarning[],
): string {
  const names = [...new Set(conflicts.map((c) => c.recipeName || 'retten'))];
  if (action === 'lock') {
    return `Kan ikke låse ugen: ${names.join(', ')} indeholder et valgt allergen. Fjern eller vælg en anden ret.`;
  }
  return `Kan ikke opdatere indkøbslisten: ${names.join(', ')} indeholder et valgt allergen. Fjern eller vælg en anden ret.`;
}

function allergenConfirmationMessage(action: 'lock' | 'refresh'): string {
  return action === 'lock'
    ? 'Bekræft manuelt, at du har kontrolleret ingredienser og varedeklaration for de ukendte retter, før ugen låses.'
    : 'Bekræft manuelt, at du har kontrolleret ingredienser og varedeklaration for de ukendte retter, før indkøbslisten opdateres.';
}

/* One server-side allergen gate shared by lock and refresh: conflicts
   always block; unknowns require a manual confirmation matching the
   current fingerprint. Reads latest saved setup and persisted recipes. */
function weekAllergenFailure(
  action: 'lock' | 'refresh',
  scope: ReturnType<typeof withHousehold>,
  householdId: string,
  input: { year: number; week: number; allergenConfirmation?: AllergenConfirmationInput },
  weekRow: WeekRecord,
  items: readonly WeekItemRecord[],
  days: readonly WeekdayKey[],
  selectedAllergens: readonly string[],
): LiveMutationResult | null {
  const allergenEntries = collectWeekAllergenEntries(
    scope,
    householdId,
    days,
    items,
    selectedAllergens,
  );
  const conflicts = allergenWarnings(allergenEntries, 'conflict');
  if (conflicts.length > 0) {
    return fail('allergen', allergenBlockedMessage(action, conflicts));
  }
  const unknowns = allergenWarnings(allergenEntries, 'unknown');
  if (selectedAllergens.length === 0 || unknowns.length === 0) return null;
  const expected = buildAllergenFingerprint(action, {
    householdId,
    year: input.year,
    week: input.week,
    status: normalizeStatusValue(weekRow.status),
    days,
    selectedAllergens,
    entries: allergenEntries,
  });
  const confirmation = parseAllergenConfirmation(input.allergenConfirmation);
  if (!confirmation || confirmation.fingerprint !== expected) {
    return fail('allergen', allergenConfirmationMessage(action));
  }
  return null;
}

function rowIdentity(row: WeekItemRecord): string {
  if (row.item_id) return row.item_id;
  const payload = parseJsonRecord(row.payload);
  if (row.kind === 'extra') {
    const parsed = extraPayloadFromRecord(payload, row.id);
    return parsed.id;
  }
  const parsed = snapshotPayloadFromRecord(payload, row.id);
  return parsed.identity;
}

function loadLiveWeekUnsafe(
  householdId: string,
  householdName: string,
  year: number,
  week: number,
  options: LoadOptions = {},
): LiveWeekLoad {
  const scope = withHousehold(householdId);
  const savedSetup = scope.setups.get();
  const setup = setupFromRecord(savedSetup, householdId);
  const range = weekRange(year, week);
  const today = todayString(options.today);

  const weekRow: WeekRecord | null = scope.weeks.getByYearWeek(year, week);
  const status: WeekStatus =
    weekRow && (weekRow.status === 'new' || weekRow.status === 'draft' || weekRow.status === 'locked')
      ? weekRow.status
      : 'new';
  const locked = status === 'locked';

  const days: WeekdayKey[] = weekRow ? normalizeDays(parseList(weekRow.days)) : [...DEFAULT_DAYS];
  const stores = weekRow ? parseList(weekRow.stores) : defaultStoresForSetup(setup);
  const store = normalizeStoreChoice(weekRow?.store, stores);

  const selectedAllergens = parseSelectedAllergens(setup.allergens);
  const recipeOptions: LiveRecipeOption[] = [];
  for (const row of scope.ownRecipes.list()) {
    assertOwnership(householdId, row);
    const assessment = assessRecipeAllergens(row.ingredients_json, selectedAllergens);
    const option = recipeOptionFromForm(rowToForm(row), assessment);
    if (option) recipeOptions.push(option);
  }
  const recipeById = new Map(recipeOptions.map((r) => [r.id, r]));

  const items = weekRow ? scope.weekItems.list(weekRow.id) : [];
  for (const item of items) assertOwnership(householdId, item);

  const dishRows = items
    .filter((item) => item.kind === 'dish' && isWeekdayKey(item.day_key))
    .sort((a, b) => dayOrderIndex(a.day_key as WeekdayKey) - dayOrderIndex(b.day_key as WeekdayKey));
  const dishByDay = new Map<WeekdayKey, WeekItemRecord>();
  for (const row of dishRows) {
    if (!dishByDay.has(row.day_key as WeekdayKey)) {
      dishByDay.set(row.day_key as WeekdayKey, row);
    }
  }

  const offersPlanned: Offer[] = scope.offers
    .listValid(range.from, range.to)
    .map(offerFromRecord);
  const allOffers: Offer[] = scope.offers.list().map(offerFromRecord);

  const projectedRecipes: Array<{ recipeId: string; recipeName: string; ingredients: LiveRecipeIngredient[] }> = [];
  for (const day of days) {
    const dish = dishByDay.get(day);
    if (!dish) continue;
    const rec = recipeById.get(dish.recipe_id);
    if (!rec || rec.example) continue;
    projectedRecipes.push(recipeInputFor(rec));
  }
  const derivedLines: DerivedLine[] = deriveShoppingLines(projectedRecipes);
  const planPriced = priceShoppingList(derivedLines, offersPlanned, range, store);

  const dishes: LiveDishView[] = dishRows.map((row) => {
    const dayKey = row.day_key as WeekdayKey;
    const rec = recipeById.get(row.recipe_id);
    let price: LinePrice | null = null;
    let priceOre: number | null = null;
    if (rec && !rec.example) {
      const single = deriveShoppingLines([recipeInputFor(rec)]);
      if (single.length > 0) {
        const priced = priceShoppingList(single, offersPlanned, range, store);
        priceOre = priced.totalOre;
        price = priced.lines[0]?.price ?? null;
      }
    }
    const payload = parseJsonRecord(row.payload);
    const recipeName =
      rec?.name ?? (typeof payload.name === 'string' ? payload.name : 'Ukendt ret');
    return {
      id: row.id,
      weekId: row.week_id,
      dayKey,
      slot: row.slot,
      recipeId: row.recipe_id,
      recipeName,
      recipeMinutes: rec ? rec.minutes : null,
      recipeServings: rec ? rec.servings : null,
      example: rec ? rec.example : false,
      priceOre,
      price,
      allergen: rec?.allergen ?? assessRecipeAllergens([], []),
    };
  });

  const itemRows = items.filter((row) => row.kind === 'item');
  const extraRows = items.filter((row) => row.kind === 'extra');
  const existingSnapshots = itemRows.map((row) =>
    snapshotPayloadFromRecord(parseJsonRecord(row.payload), row.item_id || row.id),
  );
  const changedPlan = locked ? snapshotDiffers(derivedLines, existingSnapshots) : false;

  const combinedRows = [
    ...itemRows.map((row) => ({ row, kind: 'item' as const })),
    ...extraRows.map((row) => ({ row, kind: 'extra' as const })),
  ].sort((a, b) => {
    if (a.row.position !== b.row.position) return a.row.position - b.row.position;
    if (a.row.kind !== b.row.kind) return a.row.kind === 'item' ? -1 : 1;
    return a.row.slot - b.row.slot;
  });

  const shoppingLines: LiveShoppingLine[] = combinedRows.map(({ row, kind }) => {
    if (kind === 'item') {
      const payload = snapshotPayloadFromRecord(
        parseJsonRecord(row.payload),
        row.item_id || row.id,
      );
      const price = priceShoppingLine(
        { name: payload.name, qty: payload.qty, unit: payload.unit },
        allOffers,
        today,
        store,
      );
      return {
        rowId: row.id,
        kind: 'item',
        identity: row.item_id || payload.identity,
        name: payload.name,
        qtyText: payload.qtyLabel || formatQty(payload.qty, payload.unit),
        dept: typeof payload.dept === 'string' ? payload.dept : 'madplan',
        at: '',
        checked: payload.checked,
        price,
        sourceRecipeNames: payload.sourceRecipeIds
          .map((id) => recipeById.get(id)?.name)
          .filter((name): name is string => !!name),
      };
    }
    const extra = extraPayloadFromRecord(parseJsonRecord(row.payload), row.item_id || row.id);
    return {
      rowId: row.id,
      kind: 'extra',
      identity: row.item_id || extra.id,
      name: extra.name,
      qtyText: extra.qty ? extra.qty : 'Mængde ikke angivet',
      dept: extra.dept,
      at: extra.at || '',
      checked: extra.checked,
      price: {
        status: 'unknown',
        reason: 'extra-no-price',
        totalOre: null,
        unitPriceOre: null,
        offer: null,
      },
      sourceRecipeNames: [],
    };
  });

  let knownTotal = 0;
  let unknownCount = 0;
  let checkedTotal = 0;
  let checkedUnknown = false;
  let checkedCount = 0;
  for (const line of shoppingLines) {
    if (line.checked) checkedCount += 1;
    if (line.price.totalOre == null) {
      unknownCount += 1;
      if (line.checked) checkedUnknown = true;
    } else {
      knownTotal += line.price.totalOre;
      if (line.checked) checkedTotal += line.price.totalOre;
    }
  }

  const shopping: LiveShoppingState = {
    locked,
    hasSnapshot: locked || itemRows.length > 0,
    changedPlan,
    lines: shoppingLines,
    totalOre: unknownCount > 0 ? null : knownTotal,
    checkedTotalOre: checkedUnknown ? null : checkedTotal,
    knownTotalOre: knownTotal,
    unknownCount,
    itemCount: itemRows.length,
    extraCount: extraRows.length,
    checkedCount,
    today,
  };

  const allergenEntries = collectWeekAllergenEntries(
    scope,
    householdId,
    days,
    items,
    selectedAllergens,
  );
  const conflicts = allergenWarnings(allergenEntries, 'conflict');
  const unknowns = allergenWarnings(allergenEntries, 'unknown');
  const hasSelected = selectedAllergens.length > 0;
  const blocked = conflicts.length > 0;
  const canConfirm = hasSelected && !blocked;
  const fingerprintInput = {
    householdId,
    year,
    week,
    status,
    days,
    selectedAllergens,
    entries: allergenEntries,
  };
  const allergen: LiveAllergenLoad = {
    selectedAllergens,
    conflicts,
    unknowns,
    blockedLock: blocked,
    blockedRefresh: blocked,
    requiresLockConfirmation: canConfirm && unknowns.length > 0,
    requiresRefreshConfirmation: canConfirm && unknowns.length > 0,
    lockFingerprint: canConfirm ? buildAllergenFingerprint('lock', fingerprintInput) : null,
    refreshFingerprint: canConfirm ? buildAllergenFingerprint('refresh', fingerprintInput) : null,
  };

  return {
    household: { id: householdId, name: householdName },
    setup,
    year,
    week,
    range,
    status,
    locked,
    days,
    stores,
    store,
    dishes,
    ownRecipes: recipeOptions,
    offers: offersPlanned,
    plannedPricing: {
      lines: planPriced.lines.map(({ line, price }) => ({
        identity: line.identity,
        name: line.name,
        qtyLabel: line.qtyLabel,
        price,
      })),
      totalOre: planPriced.totalOre,
      knownTotalOre: planPriced.knownTotalOre,
      unknownCount: planPriced.unknownCount,
    },
    shopping,
    today,
    allergen,
  };
}

export function loadLiveWeek(
  householdId: string,
  year: number,
  week: number,
  options: LoadOptions = {},
): LiveWeekLoad {
  migrate();
  const id = resolveHouseholdId(householdId);
  if (!id) throw new Error(HOUSEHOLD_NOT_FOUND);
  if (!isValidIsoWeek(year, week)) throw new Error(WEEK_NOT_FOUND);
  const household = getHousehold(id);
  if (!household) throw new Error(HOUSEHOLD_NOT_FOUND);
  return loadLiveWeekUnsafe(household.id, household.name, year, week, options);
}

function fail(field: keyof LiveFieldErrors, message: string): LiveMutationResult {
  return { ok: false, fieldErrors: { [field]: message } };
}

function finishMutation(
  householdId: string,
  year: number,
  week: number,
  extra: { alreadyLocked?: boolean; weekItem?: ChosenWeekItem } = {},
): LiveMutationResult {
  const household = getHousehold(householdId);
  if (!household) return fail('household', HOUSEHOLD_NOT_FOUND);
  return {
    ok: true,
    state: loadLiveWeekUnsafe(household.id, household.name, year, week),
    ...extra,
  };
}

function normalizeStoresInput(input: unknown): string[] | null {
  if (!Array.isArray(input)) return null;
  const out: string[] = [];
  for (const value of input) {
    if (typeof value !== 'string') return null;
    const key = value.trim();
    if (!(ALL_STORE_KEYS as readonly string[]).includes(key)) return null;
    if (!out.includes(key)) out.push(key);
  }
  return out;
}

export async function savePlanSettings(input: {
  householdId: string;
  year: number;
  week: number;
  days: string[];
  stores?: string[];
  store?: string;
  remember?: boolean;
}): Promise<LiveMutationResult> {
  migrate();
  const householdId = resolveHouseholdId(input?.householdId);
  if (!householdId) return fail('household', HOUSEHOLD_NOT_FOUND);
  if (!input || !isValidIsoWeek(input.year, input.week)) return fail('week', WEEK_NOT_FOUND);
  const days = normalizeDays(Array.isArray(input.days) ? input.days : []);
  if (days.length === 0) return fail('day', DAY_NEEDED);
  const stores = normalizeStoresInput(input.stores ?? []);
  if (stores === null) return fail('form', 'Vælg gyldige butikker.');
  const store = normalizeStoreChoice(input.store, stores);

  try {
    const scope = withHousehold(householdId);
    const savedSetup = scope.setups.get();
    if (savedSetup) assertOwnership(householdId, savedSetup);
    const db = getDb();
    const existing = scope.weeks.getByYearWeek(input.year, input.week);
    db.$client
      .transaction(() => {
        let weekRow = existing;
        if (!weekRow) {
          weekRow = scope.weeks.create({
            year: input.year,
            week_number: input.week,
            status: 'draft',
            days: JSON.stringify(days),
            stores: JSON.stringify(stores),
            store,
          });
        } else {
          weekRow = scope.weeks.update(weekRow.id, {
            status: weekRow.status === 'new' ? 'draft' : weekRow.status,
            days: JSON.stringify(days),
            stores: JSON.stringify(stores),
            store,
          });
        }
        const daySet = new Set(days);
        for (const item of scope.weekItems.list(weekRow.id)) {
          if (item.kind === 'dish' && !daySet.has(item.day_key as WeekdayKey)) {
            scope.weekItems.remove(item.id);
          }
        }
        if (input.remember) {
          scope.setups.upsert({ week_stores: JSON.stringify(stores) });
        }
      })
      .immediate();
    return finishMutation(householdId, input.year, input.week);
  } catch (err) {
    if (err instanceof OwnershipError) return fail('form', HOUSEHOLD_NOT_FOUND);
    throw err;
  }
}

export async function choosePlanRecipe(input: {
  householdId: string;
  year: number;
  week: number;
  recipeId: string;
  dayKey: string;
}): Promise<LiveMutationResult> {
  migrate();
  const householdId = resolveHouseholdId(input?.householdId);
  if (!householdId) return fail('household', HOUSEHOLD_NOT_FOUND);
  if (!input || !isValidIsoWeek(input.year, input.week)) return fail('week', WEEK_NOT_FOUND);
  const recipeId = typeof input.recipeId === 'string' ? input.recipeId.trim() : '';
  if (!recipeId) return fail('recipe', RECIPE_NOT_FOUND);
  const dayKey = typeof input.dayKey === 'string' ? input.dayKey.trim().toLowerCase() : '';
  if (!isWeekdayKey(dayKey)) return fail('day', DAY_INVALID);

  try {
    const scope = withHousehold(householdId);
    const recipe = scope.ownRecipes.getById(recipeId);
    if (!recipe) return fail('recipe', RECIPE_NOT_FOUND);
    if (isExampleDraftForm(rowToForm(recipe))) {
      return fail('recipe', 'Eksempelskitser kan ikke vælges til en dag.');
    }
    const selectedAllergens = parseSelectedAllergens(scope.setups.get()?.allergens ?? '[]');
    const assessment = assessRecipeAllergens(recipe.ingredients_json, selectedAllergens);
    if (assessment.blocked) {
      return fail('allergen', assessment.warning ?? 'Retten indeholder et valgt allergen.');
    }

    const db = getDb();
    let chosen: ChosenWeekItem | null = null;
    db.$client
      .transaction(() => {
        let weekRow = scope.weeks.getByYearWeek(input.year, input.week);
        if (!weekRow) {
          const setup = setupFromRecord(scope.setups.get(), householdId);
          const defaultStores = defaultStoresForSetup(setup);
          weekRow = scope.weeks.create({
            year: input.year,
            week_number: input.week,
            status: 'draft',
            days: JSON.stringify(DEFAULT_DAYS),
            stores: JSON.stringify(defaultStores),
            store: normalizeStoreChoice(undefined, defaultStores),
          });
        } else if (weekRow.status === 'new') {
          weekRow = scope.weeks.update(weekRow.id, { status: 'draft' });
        }

        const currentDays = normalizeDays(parseList(weekRow.days));
        const nextDays = normalizeDays([...currentDays, dayKey]);
        if (nextDays.length !== currentDays.length) {
          weekRow = scope.weeks.update(weekRow.id, { days: JSON.stringify(nextDays) });
        }

        const slot = DAY_SLOTS[dayKey];
        const existing = scope.weekItems.getByWeekKindSlot(weekRow.id, 'dish', slot);
        const oldPayload = existing ? parseJsonRecord(existing.payload) : {};
        const payload = JSON.stringify({ ...oldPayload, name: recipe.name, recipeId: recipe.id });
        const fields = {
          day_key: dayKey,
          recipe_id: recipe.id,
          position: dayOrderIndex(dayKey),
          payload,
        };
        const item = existing
          ? scope.weekItems.update(existing.id, fields)
          : scope.weekItems.create({
              week_id: weekRow.id,
              kind: 'dish',
              slot,
              ...fields,
            });
        chosen = {
          id: item.id,
          weekId: item.week_id,
          dayKey: item.day_key,
          slot: item.slot,
          recipeId: item.recipe_id,
          recipeName: recipe.name,
        };
      })
      .immediate();

    if (!chosen) return fail('form', RECIPE_NOT_FOUND);
    return finishMutation(householdId, input.year, input.week, { weekItem: chosen });
  } catch (err) {
    if (err instanceof OwnershipError) return fail('recipe', RECIPE_NOT_FOUND);
    throw err;
  }
}

export async function removePlanDish(input: {
  householdId: string;
  year: number;
  week: number;
  dayKey: string;
}): Promise<LiveMutationResult> {
  migrate();
  const householdId = resolveHouseholdId(input?.householdId);
  if (!householdId) return fail('household', HOUSEHOLD_NOT_FOUND);
  if (!input || !isValidIsoWeek(input.year, input.week)) return fail('week', WEEK_NOT_FOUND);
  const dayKey = typeof input.dayKey === 'string' ? input.dayKey.trim().toLowerCase() : '';
  if (!isWeekdayKey(dayKey)) return fail('day', DAY_INVALID);

  const scope = withHousehold(householdId);
  const weekRow = scope.weeks.getByYearWeek(input.year, input.week);
  if (!weekRow) return fail('week', WEEK_NOT_FOUND);
  const item = scope.weekItems.getByWeekKindSlot(weekRow.id, 'dish', DAY_SLOTS[dayKey]);
  if (item) scope.weekItems.remove(item.id);
  return finishMutation(householdId, input.year, input.week);
}

export async function lockPlanWeek(input: {
  householdId: string;
  year: number;
  week: number;
  allergenConfirmation?: AllergenConfirmationInput;
}): Promise<LiveMutationResult> {
  migrate();
  const householdId = resolveHouseholdId(input?.householdId);
  if (!householdId) return fail('household', HOUSEHOLD_NOT_FOUND);
  if (!input || !isValidIsoWeek(input.year, input.week)) return fail('week', WEEK_NOT_FOUND);

  try {
    const scope = withHousehold(householdId);
    const db = getDb();
    let alreadyLocked = false;
    let failure: LiveMutationResult | null = null;

    db.$client
      .transaction(() => {
        const weekRow = scope.weeks.getByYearWeek(input.year, input.week);
        if (!weekRow) {
          failure = fail('week', WEEK_NOT_FOUND);
          return;
        }
        const items = scope.weekItems.list(weekRow.id);
        const days = normalizeDays(parseList(weekRow.days));
        if (days.length === 0) {
          failure = fail('day', DAY_NEEDED);
          return;
        }

        /* Latest saved setup allergens and persisted recipe rows are read
           inside the same transaction before any plan/snapshot write. */
        const selectedAllergens = parseSelectedAllergens(scope.setups.get()?.allergens ?? '[]');
        const allergenFailure = weekAllergenFailure(
          'lock',
          scope,
          householdId,
          input,
          weekRow,
          items,
          days,
          selectedAllergens,
        );
        if (allergenFailure) {
          failure = allergenFailure;
          return;
        }

        if (weekRow.status === 'locked') {
          alreadyLocked = true;
          return;
        }

        const dishByDay = new Map<WeekdayKey, WeekItemRecord>();
        for (const item of items) {
          if (item.kind === 'dish' && isWeekdayKey(item.day_key)) {
            dishByDay.set(item.day_key, item);
          }
        }
        const recipeInputs: Array<{
          recipeId: string;
          recipeName: string;
          ingredients: LiveRecipeIngredient[];
        }> = [];
        for (const day of days) {
          const dish = dishByDay.get(day);
          if (!dish) {
            failure = fail('day', DAY_RECIPE_NEEDED);
            return;
          }
          let recipeRow;
          try {
            recipeRow = scope.ownRecipes.getById(dish.recipe_id);
          } catch (err) {
            if (err instanceof OwnershipError) {
              failure = fail('recipe', RECIPE_NOT_FOUND);
              return;
            }
            throw err;
          }
          if (!recipeRow) {
            failure = fail('recipe', RECIPE_NOT_FOUND);
            return;
          }
          const form = rowToForm(recipeRow);
          if (isExampleDraftForm(form)) {
            failure = fail('recipe', 'Eksempelskitser kan ikke indgå i en låst uge.');
            return;
          }
          const rec = recipeOptionFromForm(
            form,
            assessRecipeAllergens(recipeRow.ingredients_json, selectedAllergens),
          );
          if (!rec) {
            failure = fail('recipe', RECIPE_NOT_FOUND);
            return;
          }
          recipeInputs.push(recipeInputFor(rec));
        }

        const derived = deriveShoppingLines(recipeInputs);
        const existingItems = items.filter((item) => item.kind === 'item');
        const existingSnapshots = existingItems.map((row) =>
          snapshotPayloadFromRecord(parseJsonRecord(row.payload), row.item_id || row.id),
        );
        const merged = mergeSnapshotWithDerived(derived, existingSnapshots);

        for (const row of existingItems) scope.weekItems.remove(row.id);
        merged.lines.forEach((payload, index) => {
          const row: NewWeekItem = {
            week_id: weekRow.id,
            kind: 'item',
            slot: index,
            position: index,
            day_key: '',
            recipe_id: '',
            item_id: payload.identity,
            payload: JSON.stringify(payload),
          };
          scope.weekItems.create(row);
        });

        const extras = items
          .filter((item) => item.kind === 'extra')
          .sort((a, b) => a.position - b.position || a.slot - b.slot);
        extras.forEach((extra, index) => {
          scope.weekItems.update(extra.id, { position: merged.lines.length + index });
        });

        for (const row of items) {
          if (row.kind === 'dish') {
            scope.weekItems.update(row.id, { locked_by: row.locked_by || 'dig' });
          }
        }
        scope.weeks.update(weekRow.id, { status: 'locked' });
      })
      .immediate();

    if (failure) return failure;
    return finishMutation(householdId, input.year, input.week, {
      ...(alreadyLocked ? { alreadyLocked: true } : {}),
    });
  } catch (err) {
    if (err instanceof OwnershipError) return fail('form', HOUSEHOLD_NOT_FOUND);
    throw err;
  }
}

export async function refreshShoppingList(input: {
  householdId: string;
  year: number;
  week: number;
  allergenConfirmation?: AllergenConfirmationInput;
}): Promise<LiveMutationResult> {
  migrate();
  const householdId = resolveHouseholdId(input?.householdId);
  if (!householdId) return fail('household', HOUSEHOLD_NOT_FOUND);
  if (!input || !isValidIsoWeek(input.year, input.week)) return fail('week', WEEK_NOT_FOUND);

  try {
    const scope = withHousehold(householdId);
    const db = getDb();
    let failure: LiveMutationResult | null = null;

    db.$client
      .transaction(() => {
        const weekRow = scope.weeks.getByYearWeek(input.year, input.week);
        if (!weekRow) {
          failure = fail('week', WEEK_NOT_FOUND);
          return;
        }
        if (weekRow.status !== 'locked') {
          failure = fail('shopping', 'Lås ugen først, før indkøbslisten kan opdateres.');
          return;
        }
        const items = scope.weekItems.list(weekRow.id);
        const days = normalizeDays(parseList(weekRow.days));

        const selectedAllergens = parseSelectedAllergens(scope.setups.get()?.allergens ?? '[]');
        const allergenFailure = weekAllergenFailure(
          'refresh',
          scope,
          householdId,
          input,
          weekRow,
          items,
          days,
          selectedAllergens,
        );
        if (allergenFailure) {
          failure = allergenFailure;
          return;
        }

        const dishByDay = new Map<WeekdayKey, WeekItemRecord>();
        for (const item of items) {
          if (item.kind === 'dish' && isWeekdayKey(item.day_key)) {
            dishByDay.set(item.day_key, item);
          }
        }
        const recipeInputs: Array<{
          recipeId: string;
          recipeName: string;
          ingredients: LiveRecipeIngredient[];
        }> = [];
        for (const day of days) {
          const dish = dishByDay.get(day);
          if (!dish) continue;
          let recipeRow;
          try {
            recipeRow = scope.ownRecipes.getById(dish.recipe_id);
          } catch (err) {
            if (err instanceof OwnershipError) continue;
            throw err;
          }
          if (!recipeRow) continue;
          const form = rowToForm(recipeRow);
          if (isExampleDraftForm(form)) continue;
          const rec = recipeOptionFromForm(
            form,
            assessRecipeAllergens(recipeRow.ingredients_json, selectedAllergens),
          );
          if (rec) recipeInputs.push(recipeInputFor(rec));
        }

        const derived = deriveShoppingLines(recipeInputs);
        const existingItems = items.filter((item) => item.kind === 'item');
        const existingSnapshots = existingItems.map((row) =>
          snapshotPayloadFromRecord(parseJsonRecord(row.payload), row.item_id || row.id),
        );
        const merged = mergeSnapshotWithDerived(derived, existingSnapshots);

        const existingByIdentity = new Map<string, WeekItemRecord>();
        for (const row of existingItems) {
          const identity = rowIdentity(row);
          if (!existingByIdentity.has(identity)) existingByIdentity.set(identity, row);
        }
        existingItems.forEach((row, index) => {
          scope.weekItems.update(row.id, { slot: 1_000_000 + index });
        });

        const wanted = new Set(merged.lines.map((line) => line.identity));
        for (const row of existingItems) {
          if (!wanted.has(rowIdentity(row))) scope.weekItems.remove(row.id);
        }

        merged.lines.forEach((payload, index) => {
          const existing = existingByIdentity.get(payload.identity);
          if (existing) {
            scope.weekItems.update(existing.id, {
              slot: index,
              position: index,
              item_id: payload.identity,
              payload: JSON.stringify(payload),
            });
          } else {
            scope.weekItems.create({
              week_id: weekRow.id,
              kind: 'item',
              slot: index,
              position: index,
              item_id: payload.identity,
              payload: JSON.stringify(payload),
            });
          }
        });

        const extras = items
          .filter((item) => item.kind === 'extra')
          .sort((a, b) => a.position - b.position || a.slot - b.slot);
        extras.forEach((extra, index) => {
          scope.weekItems.update(extra.id, { position: merged.lines.length + index });
        });
      })
      .immediate();

    if (failure) return failure;
    return finishMutation(householdId, input.year, input.week);
  } catch (err) {
    if (err instanceof OwnershipError) return fail('form', HOUSEHOLD_NOT_FOUND);
    throw err;
  }
}

function findWeekAndRow(
  householdId: string,
  year: number,
  week: number,
  identity: string,
): { scope: ReturnType<typeof withHousehold>; row: WeekItemRecord } | null {
  const scope = withHousehold(householdId);
  const weekRow = scope.weeks.getByYearWeek(year, week);
  if (!weekRow) return null;
  const row = scope.weekItems
    .list(weekRow.id)
    .find((item) => (item.kind === 'item' || item.kind === 'extra') && rowIdentity(item) === identity);
  return row ? { scope, row } : null;
}

export async function setShoppingLineChecked(input: {
  householdId: string;
  year: number;
  week: number;
  identity: string;
  checked: boolean;
}): Promise<LiveMutationResult> {
  migrate();
  const householdId = resolveHouseholdId(input?.householdId);
  if (!householdId) return fail('household', HOUSEHOLD_NOT_FOUND);
  if (!input || !isValidIsoWeek(input.year, input.week)) return fail('week', WEEK_NOT_FOUND);
  const identity = typeof input.identity === 'string' ? input.identity.trim() : '';
  if (!identity) return fail('shopping', 'Varen blev ikke fundet.');
  const found = findWeekAndRow(householdId, input.year, input.week, identity);
  if (!found) return fail('shopping', 'Varen blev ikke fundet.');
  const { scope, row } = found;
  const checked = input.checked === true;
  const payload =
    row.kind === 'item'
      ? snapshotPayloadFromRecord(parseJsonRecord(row.payload), row.item_id || row.id)
      : extraPayloadFromRecord(parseJsonRecord(row.payload), row.item_id || row.id);
  scope.weekItems.update(row.id, {
    payload: JSON.stringify({ ...payload, checked }),
  });
  return finishMutation(householdId, input.year, input.week);
}

export interface AddShoppingExtraInput {
  householdId: string;
  year: number;
  week: number;
  id?: string;
  name: string;
  qty?: string;
  dept?: string;
  at?: string;
}

export async function addShoppingExtra(
  input: AddShoppingExtraInput,
): Promise<LiveMutationResult> {
  migrate();
  const householdId = resolveHouseholdId(input?.householdId);
  if (!householdId) return fail('household', HOUSEHOLD_NOT_FOUND);
  if (!input || !isValidIsoWeek(input.year, input.week)) return fail('week', WEEK_NOT_FOUND);
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) return fail('shopping', 'Skriv et varenavn, før du tilføjer.');
  if (name.length > 200) return fail('shopping', 'Varenavnet er for langt.');
  const rawId = typeof input.id === 'string' ? input.id.trim() : '';
  const id = (rawId || `x-${randomUUID()}`).slice(0, 100);

  try {
    const scope = withHousehold(householdId);
    const db = getDb();
    let failure: LiveMutationResult | null = null;
    db.$client
      .transaction(() => {
        const weekRow = scope.weeks.getByYearWeek(input.year, input.week);
        if (!weekRow) {
          failure = fail('week', WEEK_NOT_FOUND);
          return;
        }
        if (weekRow.status !== 'locked') {
          failure = fail('shopping', 'Lås ugen først, før du kan tilføje varer.');
          return;
        }
        const items = scope.weekItems.list(weekRow.id);
        if (items.some((item) => item.item_id === id)) {
          return; // idempotent double submit with the same stable id
        }
        const extras = items.filter((item) => item.kind === 'extra');
        const maxSlot = extras.reduce((max, item) => Math.max(max, item.slot), -1);
        const maxPosition = items.reduce((max, item) => Math.max(max, item.position), -1);
        const at = typeof input.at === 'string' && input.at ? input.at : weekRow.store;
        const payload: ExtraLinePayload = {
          custom: true,
          tag: '',
          use: [],
          id,
          name,
          qty: typeof input.qty === 'string' ? input.qty.trim() : '',
          dept: typeof input.dept === 'string' && input.dept ? input.dept : 'groent',
          at,
          checked: false,
        };
        scope.weekItems.create({
          week_id: weekRow.id,
          kind: 'extra',
          slot: maxSlot + 1,
          position: maxPosition + 1,
          item_id: id,
          payload: JSON.stringify(payload),
        });
      })
      .immediate();
    if (failure) return failure;
    return finishMutation(householdId, input.year, input.week);
  } catch (err) {
    if (err instanceof OwnershipError) return fail('form', HOUSEHOLD_NOT_FOUND);
    throw err;
  }
}

export async function updateShoppingExtra(input: {
  householdId: string;
  year: number;
  week: number;
  id: string;
  patch: Partial<Pick<ExtraLinePayload, 'name' | 'qty' | 'dept' | 'at' | 'checked'>>;
}): Promise<LiveMutationResult> {
  migrate();
  const householdId = resolveHouseholdId(input?.householdId);
  if (!householdId) return fail('household', HOUSEHOLD_NOT_FOUND);
  if (!input || !isValidIsoWeek(input.year, input.week)) return fail('week', WEEK_NOT_FOUND);
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  if (!id) return fail('shopping', 'Varen blev ikke fundet.');
  const found = findWeekAndRow(householdId, input.year, input.week, id);
  if (!found || found.row.kind !== 'extra') return fail('shopping', 'Varen blev ikke fundet.');
  const { scope, row } = found;
  const existing = extraPayloadFromRecord(parseJsonRecord(row.payload), row.item_id || row.id);
  const patch = input.patch && typeof input.patch === 'object' ? input.patch : {};
  const next = mergeExtraPatch(existing, patch);
  if (!next.name.trim()) return fail('shopping', 'Skriv et varenavn, før du tilføjer.');
  next.name = next.name.trim();
  scope.weekItems.update(row.id, { payload: JSON.stringify({ ...next, id: existing.id }) });
  return finishMutation(householdId, input.year, input.week);
}

export async function removeShoppingExtra(input: {
  householdId: string;
  year: number;
  week: number;
  id: string;
}): Promise<LiveMutationResult> {
  migrate();
  const householdId = resolveHouseholdId(input?.householdId);
  if (!householdId) return fail('household', HOUSEHOLD_NOT_FOUND);
  if (!input || !isValidIsoWeek(input.year, input.week)) return fail('week', WEEK_NOT_FOUND);
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  if (!id) return fail('shopping', 'Varen blev ikke fundet.');
  const found = findWeekAndRow(householdId, input.year, input.week, id);
  if (!found || found.row.kind !== 'extra') return fail('shopping', 'Varen blev ikke fundet.');
  found.scope.weekItems.remove(found.row.id);
  return finishMutation(householdId, input.year, input.week);
}

export async function reorderShoppingLines(input: {
  householdId: string;
  year: number;
  week: number;
  orderedIdentities: string[];
}): Promise<LiveMutationResult> {
  migrate();
  const householdId = resolveHouseholdId(input?.householdId);
  if (!householdId) return fail('household', HOUSEHOLD_NOT_FOUND);
  if (!input || !isValidIsoWeek(input.year, input.week)) return fail('week', WEEK_NOT_FOUND);
  if (!Array.isArray(input.orderedIdentities)) {
    return fail('shopping', 'Rækkefølgen matcher ikke indkøbslisten.');
  }

  try {
    const scope = withHousehold(householdId);
    const db = getDb();
    let failure: LiveMutationResult | null = null;
    db.$client
      .transaction(() => {
        const weekRow = scope.weeks.getByYearWeek(input.year, input.week);
        if (!weekRow) {
          failure = fail('week', WEEK_NOT_FOUND);
          return;
        }
        const rows = scope.weekItems
          .list(weekRow.id)
          .filter((item) => item.kind === 'item' || item.kind === 'extra');
        const byIdentity = new Map<string, WeekItemRecord>();
        for (const row of rows) {
          const identity = rowIdentity(row);
          if (byIdentity.has(identity)) {
            failure = fail('shopping', 'Rækkefølgen matcher ikke indkøbslisten.');
            return;
          }
          byIdentity.set(identity, row);
        }
        const ordered = input.orderedIdentities.map((v) => (typeof v === 'string' ? v : ''));
        const seen = new Set<string>();
        for (const identity of ordered) {
          if (!byIdentity.has(identity) || seen.has(identity)) {
            failure = fail('shopping', 'Rækkefølgen matcher ikke indkøbslisten.');
            return;
          }
          seen.add(identity);
        }
        if (ordered.length !== rows.length) {
          failure = fail('shopping', 'Rækkefølgen matcher ikke indkøbslisten.');
          return;
        }

        rows.forEach((row, index) => {
          scope.weekItems.update(row.id, { slot: 1_000_000 + index });
        });
        const kindSlots: Record<string, number> = { item: 0, extra: 0 };
        ordered.forEach((identity, index) => {
          const row = byIdentity.get(identity) as WeekItemRecord;
          const slot = kindSlots[row.kind] ?? 0;
          kindSlots[row.kind] = slot + 1;
          scope.weekItems.update(row.id, { slot, position: index });
        });
      })
      .immediate();
    if (failure) return failure;
    return finishMutation(householdId, input.year, input.week);
  } catch (err) {
    if (err instanceof OwnershipError) return fail('form', HOUSEHOLD_NOT_FOUND);
    throw err;
  }
}

/* The existing /opskrifter action asks for one day's choice in the current
   ISO week (or an explicit household/year/week from the new flow). Kept
   here so both paths use the same all-seven-days validation and merge. */
export async function chooseRecipeForDayCore(
  recipeId: string,
  dayKey: string,
  options: { householdId?: string; year?: number; week?: number } = {},
): Promise<
  | { ok: true; weekItem: ChosenWeekItem; state: LiveWeekLoad }
  | { ok: false; fieldErrors: LiveFieldErrors }
> {
  migrate();
  const householdId =
    options.householdId !== undefined
      ? resolveHouseholdId(options.householdId)
      : resolveHouseholdId(currentFirstHouseholdId());
  if (!householdId) return { ok: false, fieldErrors: { household: HOUSEHOLD_NOT_FOUND } };
  let year = options.year;
  let week = options.week;
  if (year == null || week == null) {
    const current = isoWeekAndYear(new Date());
    year = year ?? current.year;
    week = week ?? current.week;
  }
  const result = await choosePlanRecipe({ householdId, year, week, recipeId, dayKey });
  if (!result.ok) return result;
  if (!result.weekItem) return { ok: false, fieldErrors: { form: RECIPE_NOT_FOUND } };
  return { ok: true, weekItem: result.weekItem, state: result.state };
}

function currentFirstHouseholdId(): string | null {
  // Old /opskrifter behavior (#24): the server resolves the sole household.
  // New #26 routes/actions always pass an explicit householdId instead.
  return listHouseholds()[0]?.id ?? null;
}
