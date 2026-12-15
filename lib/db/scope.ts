// Household-scoped repository (issue #21). withHousehold(id) is the ONLY way
// to read or write household data: every method adds WHERE household_id = ?
// itself, so callers never filter by hand. No exported function here takes a
// raw SQL string or returns a row without household_id. A by-id lookup that
// finds a row owned by another household throws OwnershipError (distinct from
// "not found" → null), so #22's import can tell foreign rows from bad data.
// All methods are closures (no `this`), so destructuring them is safe.

import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';
import { MAX_RECEIPT_ORE, validateStoredReceiptLines } from '../manual-receipt';
import { isValidIsoWeek } from '../live-plan';
import { isOfferStore, isValidPriceOre } from '../tilbud/model';
import { getDb } from './client';
import {
  offers,
  offersTombstones,
  ownRecipes,
  receipts,
  setups,
  weekItems,
  weeks,
  type NewOffer,
  type NewOwnRecipe,
  type NewReceipt,
  type NewSetup,
  type NewWeek,
  type NewWeekItem,
  type OfferRecord,
  type OfferTombstoneRecord,
  type OwnRecipeRecord,
  type ReceiptRecord,
  type SetupRecord,
  type UpdateOwnRecipe,
  type UpdateReceipt,
  type UpdateWeek,
  type UpdateWeekItem,
  type WeekItemRecord,
  type WeekRecord,
} from './schema';

export class OwnershipError extends Error {
  readonly expectedHouseholdId: string;
  readonly actualHouseholdId: string;

  constructor(expectedHouseholdId: string, actualHouseholdId: string) {
    super(
      `Row belongs to household ${actualHouseholdId}, not ${expectedHouseholdId}`,
    );
    this.name = 'OwnershipError';
    this.expectedHouseholdId = expectedHouseholdId;
    this.actualHouseholdId = actualHouseholdId;
  }
}

function assertHouseholdId(householdId: string): void {
  if (typeof householdId !== 'string' || householdId.trim() === '') {
    throw new TypeError('householdId must be a non-empty string');
  }
}

export function assertOwnership<T extends { household_id: string }>(
  householdId: string,
  row: T,
): T {
  assertHouseholdId(householdId);
  if (row.household_id !== householdId) {
    throw new OwnershipError(householdId, row.household_id);
  }
  return row;
}

function now(): string {
  return new Date().toISOString();
}

/* YYYY-MM-DD and a real calendar day (same rule as validateImport). */
const OFFER_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isCalendarDateString(value: string): boolean {
  if (!OFFER_DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/* The raw_json merge inside OFFER_UPSERT_SQL (#25 round 9, fund 5): the
   same key-wise shallow merge the old JS mergeRawJson did, expressed in
   SQL so the whole upsert is ONE statement. When both sides are JSON
   objects, the incoming keys land on top of the existing ones (last/new
   wins per key, keys present on only one side survive, including explicit
   nulls — json_patch would DELETE null-valued keys, so entries are rebuilt
   from json_each with their JSON types preserved: true/false/null as
   literals, text via json_quote, numbers via CAST, objects/arrays as their
   JSON text). A missing side wins nothing; when either side is not valid
   JSON-object text the incoming text replaces the old one. */
const RAW_JSON_MERGE_SQL = `CASE
  WHEN excluded.raw_json IS NULL THEN offers.raw_json
  WHEN offers.raw_json IS NULL THEN excluded.raw_json
  WHEN json_valid(offers.raw_json) AND json_valid(excluded.raw_json)
       AND json_type(offers.raw_json) = 'object' AND json_type(excluded.raw_json) = 'object'
  THEN COALESCE((
    WITH entries(part, ord, mk, mv) AS (
      SELECT 0, id, key,
             CASE type WHEN 'true' THEN 'true' WHEN 'false' THEN 'false' WHEN 'null' THEN 'null'
                       WHEN 'text' THEN json_quote(value)
                       WHEN 'object' THEN value WHEN 'array' THEN value
                       ELSE CAST(value AS TEXT) END
      FROM json_each(offers.raw_json)
      UNION ALL
      SELECT 1, id, key,
             CASE type WHEN 'true' THEN 'true' WHEN 'false' THEN 'false' WHEN 'null' THEN 'null'
                       WHEN 'text' THEN json_quote(value)
                       WHEN 'object' THEN value WHEN 'array' THEN value
                       ELSE CAST(value AS TEXT) END
      FROM json_each(excluded.raw_json)
    )
    SELECT '{' || COALESCE(group_concat(json_quote(mk) || ':' || mv, ','), '') || '}'
    FROM entries e
    WHERE NOT EXISTS (
      SELECT 1 FROM entries e2 WHERE e2.mk = e.mk
        AND (e2.part > e.part OR (e2.part = e.part AND e2.ord > e.ord))
    )
  ), '{}')
  ELSE excluded.raw_json
END`;

/* One-statement upsert on the identity unique index (#25 round 9, fund 5):
   no find-then-insert, so two simultaneous upserts cannot hit the unique
   index — the loser takes the DO UPDATE branch instead. Merge rules are
   enforced in SQL: price is COALESCE(incoming, existing) so a priceless
   re-import keeps the known price, imported_at is the existing row's,
   an existing user-entered source/provenance is never restamped (the
   existing pair wins as a whole, keeping source/provenance consistent),
   source_id follows a non-empty incoming value, label follows the
   incoming row only when @label_carried (computed in JS from the raw
   input: a carried label that is not the item-key default), and raw_json
   shallow-merges via RAW_JSON_MERGE_SQL. Identity, id and created_at are
   untouched on conflict. RETURNING yields the stored row. */
const OFFER_UPSERT_SQL = `
INSERT INTO offers (id, household_id, store, item_key, label, price_ore,
  valid_from, valid_to, imported_at, source, source_id, provenance,
  raw_json, created_at, updated_at)
VALUES (@id, @household_id, @store, @item_key, @label, @price_ore,
  @valid_from, @valid_to, @imported_at, @source, @source_id, @provenance,
  @raw_json, @created_at, @updated_at)
ON CONFLICT (household_id, store, item_key, valid_from, valid_to) DO UPDATE SET
  label = CASE WHEN @label_carried THEN excluded.label ELSE offers.label END,
  price_ore = COALESCE(excluded.price_ore, offers.price_ore),
  imported_at = offers.imported_at,
  source = CASE WHEN offers.provenance = 'user-entered' THEN offers.source ELSE excluded.source END,
  source_id = COALESCE(NULLIF(excluded.source_id, ''), offers.source_id),
  provenance = CASE WHEN offers.provenance = 'user-entered' THEN offers.provenance ELSE excluded.provenance END,
  raw_json = ${RAW_JSON_MERGE_SQL},
  updated_at = excluded.updated_at
RETURNING *`;

/* The repository enforces the same invariants validateImport does (issue
   #25 round 9): a row that could not arrive through the import validation
   must not be writable through offers.upsert either. Every error names
   the offending field. `data` is the normalised input; `label` is checked
   on the raw input (#25 round 4, fund 4): a label that is present but
   empty/wrong-typed is an error, while an absent label means "the post
   carried none" — kept from the existing row on update and defaulted to
   the item key only on insert, so a priceless re-import never degrades a
   real label to the item key. */
type NormalizedOfferInput = Omit<NewOffer, 'raw_json'> & { raw_json: string | null };

function validateOfferData(input: NewOffer, data: NormalizedOfferInput): void {
  const labelValue: unknown = input.label;
  if (
    labelValue !== undefined &&
    (typeof labelValue !== 'string' || !labelValue.trim())
  ) {
    throw new Error('label must be a non-empty string');
  }
  if (!isOfferStore(data.store)) {
    throw new Error(
      `store must be a known store (lidl, rema or netto), got "${data.store}"`,
    );
  }
  if (!data.item_key) {
    throw new Error('item_key/itemKey must be a non-empty string');
  }
  if (data.price_ore !== null && !isValidPriceOre(data.price_ore)) {
    throw new Error('price_ore/priceOre must be null or a positive integer (øre)');
  }
  if (!isCalendarDateString(data.valid_from)) {
    throw new Error('valid_from/validFrom must be a calendar date (YYYY-MM-DD)');
  }
  if (!isCalendarDateString(data.valid_to)) {
    throw new Error('valid_to/validTo must be a calendar date (YYYY-MM-DD)');
  }
  if (data.valid_to < data.valid_from) {
    throw new Error('valid_to/validTo must be on or after valid_from/validFrom');
  }
  if (data.source !== 'manual' && data.source !== 'json') {
    throw new Error(`source must be "manual" or "json", got "${data.source}"`);
  }
  if (data.provenance !== 'user-entered' && data.provenance !== 'user-imported') {
    throw new Error(
      `provenance must be "user-entered" or "user-imported", got "${data.provenance}"`,
    );
  }
  /* Source/provenance consistency (#25 round 3, fund 6): "manual" is the
     household's own typing ("user-entered") and "json" is an imported file
     ("user-imported"); the crossed pairs are rejected here and by CHECK
     constraints in db/migrations/0002-offers.sql. */
  if (
    (data.source === 'manual' && data.provenance !== 'user-entered') ||
    (data.source === 'json' && data.provenance !== 'user-imported')
  ) {
    throw new Error(
      `source/provenance mismatch: source "${data.source}" does not pair with provenance ` +
        `"${data.provenance}" ("manual" requires "user-entered", "json" requires "user-imported")`,
    );
  }
  if (Number.isNaN(new Date(data.imported_at).getTime())) {
    throw new Error('imported_at/importedAt must be an ISO timestamp');
  }
}

export function withHousehold(householdId: string) {
  assertHouseholdId(householdId);
  const db = getDb();
  const setupsScope = eq(setups.household_id, householdId);

  // Scoped by-id fetch: returns the row when it belongs to this household,
  // throws OwnershipError when it exists under a different household, and
  // returns null when no such row exists at all.
  function fetchOwned<T extends { household_id: string }>(
    scopedRow: T | undefined,
    unscopedRow: T | undefined,
  ): T | null {
    const row = scopedRow ?? unscopedRow;
    return row ? assertOwnership(householdId, row) : null;
  }

  // --- setups (one per household) ---
  function getSetup(): SetupRecord | null {
    const row = db
      .select()
      .from(setups)
      .where(setupsScope)
      .get();
    return row ?? null;
  }

  function upsertSetup(input: Partial<NewSetup>): SetupRecord {
    const existing = getSetup();
    const stamp = now();
    if (existing) {
      db.update(setups)
        .set({ ...input, household_id: householdId, updated_at: stamp })
        .where(and(eq(setups.id, existing.id), setupsScope))
        .run();
      return db
        .select()
        .from(setups)
        .where(and(eq(setups.id, existing.id), setupsScope))
        .get() as SetupRecord;
    }
    const row: SetupRecord = {
      adults: 2,
      kids: 1,
      kid_name: '',
      filters: '[]',
      zip: '',
      shops: '[]',
      ai: '',
      week_stores: null,
      protein: '',
      avoid: '[]',
      allergens: '[]',
      ...input,
      id: randomUUID(),
      household_id: householdId,
      created_at: stamp,
      updated_at: stamp,
    };
    db.insert(setups).values(row).run();
    return row;
  }

  // --- weeks (unique per household, year and week_number) ---
  function listWeeks(): WeekRecord[] {
    return db
      .select()
      .from(weeks)
      .where(eq(weeks.household_id, householdId))
      .orderBy(weeks.year, weeks.week_number)
      .all();
  }

  function getWeekById(id: string): WeekRecord | null {
    const scopedRow = db
      .select()
      .from(weeks)
      .where(and(eq(weeks.id, id), eq(weeks.household_id, householdId)))
      .get();
    const unscopedRow = scopedRow
      ? undefined
      : db.select().from(weeks).where(eq(weeks.id, id)).get();
    return fetchOwned(scopedRow, unscopedRow);
  }

  function getWeekByYearWeek(year: number, weekNumber: number): WeekRecord | null {
    const row = db
      .select()
      .from(weeks)
      .where(
        and(
          eq(weeks.household_id, householdId),
          eq(weeks.year, year),
          eq(weeks.week_number, weekNumber),
        ),
      )
      .get();
    return row ?? null;
  }

  // Legacy lookup by week number alone: returns the earliest year's match.
  // Prefer getWeekByYearWeek — week numbers repeat every year.
  function getWeekByWeekNumber(weekNumber: number): WeekRecord | null {
    const row = db
      .select()
      .from(weeks)
      .where(
        and(eq(weeks.household_id, householdId), eq(weeks.week_number, weekNumber)),
      )
      .orderBy(weeks.year)
      .get();
    return row ?? null;
  }

  function createWeek(input: NewWeek): WeekRecord {
    const stamp = now();
    /* Fund 4: the dead weeks.offers column is never writable — the field
       is gone from NewWeek and stripped here too, so even a runtime
       caller smuggling it in (a cast, plain JS) stores '{}'. */
    const { offers: _strippedOffers, ...weekInput } = input as NewWeek & {
      offers?: unknown;
    };
    const row: WeekRecord = {
      status: 'new',
      days: '[]',
      stores: '[]',
      store: 'lidl',
      news: '',
      offers: '{}',
      ...weekInput,
      id: randomUUID(),
      household_id: householdId,
      created_at: stamp,
      updated_at: stamp,
    };
    db.insert(weeks).values(row).run();
    return row;
  }

  function updateWeek(id: string, patch: UpdateWeek): WeekRecord {
    const existing = getWeekById(id);
    if (!existing) {
      throw new Error(`Week not found: ${id}`);
    }
    /* Fund 4, as in createWeek: strip a smuggled `offers` so an update can
       never write the dead column. */
    const { offers: _strippedOffers, ...weekPatch } = patch as UpdateWeek & {
      offers?: unknown;
    };
    db.update(weeks)
      .set({ ...weekPatch, household_id: householdId, updated_at: now() })
      .where(and(eq(weeks.id, id), eq(weeks.household_id, householdId)))
      .run();
    return db
      .select()
      .from(weeks)
      .where(and(eq(weeks.id, id), eq(weeks.household_id, householdId)))
      .get() as WeekRecord;
  }

  function removeWeek(id: string): boolean {
    const existing = getWeekById(id);
    if (!existing) return false;
    const result = db
      .delete(weeks)
      .where(and(eq(weeks.id, id), eq(weeks.household_id, householdId)))
      .run();
    return result.changes > 0;
  }

  // --- week items (unique per week, kind and slot) ---
  function listWeekItems(weekId?: string): WeekItemRecord[] {
    const conditions = [eq(weekItems.household_id, householdId)];
    if (weekId) conditions.push(eq(weekItems.week_id, weekId));
    return db
      .select()
      .from(weekItems)
      .where(and(...conditions))
      .orderBy(asc(weekItems.week_id), asc(weekItems.kind), asc(weekItems.position))
      .all();
  }

  function getWeekItemById(id: string): WeekItemRecord | null {
    const scopedRow = db
      .select()
      .from(weekItems)
      .where(and(eq(weekItems.id, id), eq(weekItems.household_id, householdId)))
      .get();
    const unscopedRow = scopedRow
      ? undefined
      : db.select().from(weekItems).where(eq(weekItems.id, id)).get();
    return fetchOwned(scopedRow, unscopedRow);
  }

  function getWeekItemByWeekKindSlot(
    weekId: string,
    kind: string,
    slot: number,
  ): WeekItemRecord | null {
    const row = db
      .select()
      .from(weekItems)
      .where(
        and(
          eq(weekItems.household_id, householdId),
          eq(weekItems.week_id, weekId),
          eq(weekItems.kind, kind),
          eq(weekItems.slot, slot),
        ),
      )
      .get();
    return row ?? null;
  }

  function createWeekItem(input: NewWeekItem): WeekItemRecord {
    // The parent week must belong to this household, otherwise a scoped
    // write could attach this household's items to a foreign week.
    const parent = db.select().from(weeks).where(eq(weeks.id, input.week_id)).get();
    if (!parent) {
      throw new Error(`Week not found: ${input.week_id}`);
    }
    assertOwnership(householdId, parent);
    const stamp = now();
    const row: WeekItemRecord = {
      kind: 'dish',
      slot: 0,
      position: 0,
      day_key: '',
      recipe_id: '',
      pick_index: 0,
      locked_by: '',
      kept: 0,
      item_id: '',
      payload: '{}',
      ...input,
      id: randomUUID(),
      household_id: householdId,
      created_at: stamp,
      updated_at: stamp,
    };
    db.insert(weekItems).values(row).run();
    return row;
  }

  function updateWeekItem(id: string, patch: UpdateWeekItem): WeekItemRecord {
    const existing = getWeekItemById(id);
    if (!existing) {
      throw new Error(`Week item not found: ${id}`);
    }
    db.update(weekItems)
      .set({ ...patch, household_id: householdId, updated_at: now() })
      .where(and(eq(weekItems.id, id), eq(weekItems.household_id, householdId)))
      .run();
    return db
      .select()
      .from(weekItems)
      .where(and(eq(weekItems.id, id), eq(weekItems.household_id, householdId)))
      .get() as WeekItemRecord;
  }

  function removeWeekItem(id: string): boolean {
    const existing = getWeekItemById(id);
    if (!existing) return false;
    const result = db
      .delete(weekItems)
      .where(and(eq(weekItems.id, id), eq(weekItems.household_id, householdId)))
      .run();
    return result.changes > 0;
  }

  // --- own recipes (unique per household and source_id; NULL source_id is free) ---
  function listOwnRecipes(): OwnRecipeRecord[] {
    return db
      .select()
      .from(ownRecipes)
      .where(eq(ownRecipes.household_id, householdId))
      .orderBy(ownRecipes.name)
      .all();
  }

  function getOwnRecipeById(id: string): OwnRecipeRecord | null {
    const scopedRow = db
      .select()
      .from(ownRecipes)
      .where(and(eq(ownRecipes.id, id), eq(ownRecipes.household_id, householdId)))
      .get();
    const unscopedRow = scopedRow
      ? undefined
      : db.select().from(ownRecipes).where(eq(ownRecipes.id, id)).get();
    return fetchOwned(scopedRow, unscopedRow);
  }

  function getOwnRecipeBySourceId(sourceId: string): OwnRecipeRecord | null {
    const row = db
      .select()
      .from(ownRecipes)
      .where(
        and(
          eq(ownRecipes.household_id, householdId),
          eq(ownRecipes.source_id, sourceId),
        ),
      )
      .get();
    return row ?? null;
  }

  function createOwnRecipe(input: NewOwnRecipe): OwnRecipeRecord {
    const stamp = now();
    const row: OwnRecipeRecord = {
      cat: '',
      protein: '',
      cuisine: '',
      minutes: 0,
      difficulty: '',
      season: '[]',
      servings: 4,
      kid: '',
      offers: '[]',
      base_json: '{}',
      ingredients_json: '[]',
      ...input,
      source_id: input.source_id ?? null,
      id: randomUUID(),
      household_id: householdId,
      created_at: stamp,
      updated_at: stamp,
    };
    db.insert(ownRecipes).values(row).run();
    return row;
  }

  function updateOwnRecipe(id: string, patch: UpdateOwnRecipe): OwnRecipeRecord {
    const existing = getOwnRecipeById(id);
    if (!existing) {
      throw new Error(`Own recipe not found: ${id}`);
    }
    db.update(ownRecipes)
      .set({ ...patch, household_id: householdId, updated_at: now() })
      .where(and(eq(ownRecipes.id, id), eq(ownRecipes.household_id, householdId)))
      .run();
    return db
      .select()
      .from(ownRecipes)
      .where(and(eq(ownRecipes.id, id), eq(ownRecipes.household_id, householdId)))
      .get() as OwnRecipeRecord;
  }

  function removeOwnRecipe(id: string): boolean {
    const existing = getOwnRecipeById(id);
    if (!existing) return false;
    const result = db
      .delete(ownRecipes)
      .where(and(eq(ownRecipes.id, id), eq(ownRecipes.household_id, householdId)))
      .run();
    return result.changes > 0;
  }

  // --- offers (#25: household-owned rows, no week_id) ---
  // Input is the snake_case NewOffer; the camelCase keys of the Offer model
  // (itemKey, priceOre, …) are also accepted at runtime so callers holding
  // a validated Offer-shaped object do not need a hand-written remap.
  function normalizeOfferInput(input: NewOffer): NormalizedOfferInput {
    const raw = input as unknown as Record<string, unknown>;
    const pick = (...keys: string[]): unknown => {
      for (const key of keys) {
        if (raw[key] !== undefined) return raw[key];
      }
      return undefined;
    };
    const text = (...keys: string[]): string => {
      const value = pick(...keys);
      return typeof value === 'string' ? value : value == null ? '' : String(value);
    };
    const itemKey = text('item_key', 'itemKey').trim();
    const source = text('source') || 'json';
    const priceValue = pick('price_ore', 'priceOre');
    const rawJson = pick('raw_json', 'rawJson');
    return {
      store: text('store').trim(),
      item_key: itemKey,
      /* No item-key fallback here (fund 4): an absent label stays '' so the
         merge can tell "post carried no label" apart from a real one; the
         insert path defaults it to the item key. */
      label: text('label').trim(),
      price_ore: priceValue == null ? null : (priceValue as number),
      valid_from: text('valid_from', 'validFrom').trim(),
      valid_to: text('valid_to', 'validTo').trim(),
      imported_at: text('imported_at', 'importedAt').trim() || now(),
      source,
      source_id: text('source_id', 'sourceId'),
      provenance:
        text('provenance').trim() ||
        (source === 'manual' ? 'user-entered' : 'user-imported'),
      raw_json: typeof rawJson === 'string' ? rawJson : null,
    };
  }

  function listOffers(): OfferRecord[] {
    return db
      .select()
      .from(offers)
      .where(eq(offers.household_id, householdId))
      .orderBy(desc(offers.valid_to), asc(offers.store), asc(offers.item_key))
      .all();
  }

  function listValidOffers(from: string, to: string): OfferRecord[] {
    return db
      .select()
      .from(offers)
      .where(
        and(
          eq(offers.household_id, householdId),
          lte(offers.valid_from, to),
          gte(offers.valid_to, from),
        ),
      )
      .orderBy(desc(offers.valid_to), asc(offers.store), asc(offers.item_key))
      .all();
  }

  // Upsert on the identity (household, store, item_key, valid_from,
  // valid_to) as ONE INSERT ... ON CONFLICT DO UPDATE statement (#25
  // round 9, fund 5; OFFER_UPSERT_SQL above) — no find-then-insert, so
  // simultaneous upserts cannot collide on the identity unique index.
  // Input is validated first (validateOfferData: known store,
  // non-empty label/item_key, null-or-positive-integer price, sane dates,
  // known source/provenance — errors name the field), so schema invariants
  // hold for direct repository writes too. On conflict the merge is
  // non-destructive, mirroring the old mergeOffers read model: a priceless
  // re-import keeps the known price_ore, imported_at of the same identity
  // is preserved, raw_json is merged key-wise (new keys on top of old, none
  // lost), and an existing user-entered source/provenance is never
  // restamped by an imported row. Everything else (price when set,
  // source_id when set) follows the incoming row; identity and created_at
  // are always preserved. `label` follows the incoming row only when the
  // input actually carried one (#25 round 4, fund 4): an absent label — or
  // one equal to the item key, which is how a missing label used to arrive
  // defaulted — keeps the existing label, so a priceless later post never
  // degrades 'Hel kylling, økologisk' to 'kylling'.
  /* Prepared lazily per scope: the one upsert statement (fund 5). */
  let offerUpsertStatement: ReturnType<typeof db.$client.prepare> | undefined;

  function upsertOffer(input: NewOffer): OfferRecord {
    const data = normalizeOfferInput(input);
    validateOfferData(input, data);
    const stamp = now();
    /* Fund 4: did the input actually carry a label? Validation above has
       already rejected a present-but-empty one, so a carried label is a
       usable string here. A label equal to the item key is the defaulted
       form of a missing label and counts as not carried. */
    const labelCarried =
      (input as unknown as Record<string, unknown>).label !== undefined &&
      data.label !== data.item_key;
    const upsertStatement = (offerUpsertStatement ??= db.$client.prepare(OFFER_UPSERT_SQL));
    /* Issue #50: the upsert and the tombstone clearing below are ONE
       transaction (the removeOffer pattern), so a failure in either
       rolls both back — never a row standing next to its tombstone. */
    return db.$client.transaction((): OfferRecord => {
      const row = upsertStatement.get({
        id: randomUUID(),
        household_id: householdId,
        store: data.store,
        item_key: data.item_key,
        /* Insert path (fund 4): a post that carried no label is stored under
           its item key, exactly as validateImport always defaulted it. On
           conflict @label_carried decides in SQL (see OFFER_UPSERT_SQL). */
        label: data.label || data.item_key,
        label_carried: labelCarried ? 1 : 0,
        price_ore: data.price_ore,
        valid_from: data.valid_from,
        valid_to: data.valid_to,
        imported_at: data.imported_at,
        source: data.source,
        source_id: data.source_id,
        provenance: data.provenance,
        raw_json: data.raw_json,
        created_at: stamp,
        updated_at: stamp,
      }) as OfferRecord;
      /* Fund 1 housekeeping: a successful write is an explicit (re-)entry of
         this identity, so any user-deletion tombstone for it is cleared.
         Snapshot imports that must NOT resurrect never reach this statement
         (the replay guard blocks tombstoned identities unless overwrite);
         direct/manual upserts deliberately clear the tombstone. */
      db.delete(offersTombstones)
        .where(
          and(
            eq(offersTombstones.household_id, householdId),
            eq(offersTombstones.store, data.store),
            eq(offersTombstones.item_key, data.item_key),
            eq(offersTombstones.valid_from, data.valid_from),
            eq(offersTombstones.valid_to, data.valid_to),
          ),
        )
        .run();
      return row;
    })();
  }

  // User-deleted identities for this household (#25 round 9, fund 1): the
  // replay guard snapshots these at import start. Ordered deterministically
  // (store, item_key, validity) like listOffers.
  function listOfferTombstones(): OfferTombstoneRecord[] {
    return db
      .select()
      .from(offersTombstones)
      .where(eq(offersTombstones.household_id, householdId))
      .orderBy(
        asc(offersTombstones.store),
        asc(offersTombstones.item_key),
        asc(offersTombstones.valid_from),
        asc(offersTombstones.valid_to),
      )
      .all();
  }

  // Household-scoped hard delete by row id: true when a row was deleted,
  // false when no such row exists, OwnershipError on a foreign household's
  // row (same convention as weeks.remove / ownRecipes.remove). A successful
  // delete also persists a tombstone for the row's identity (#25 round 9,
  // fund 1) in the same transaction, so a later snapshot re-import cannot
  // resurrect the offer the household deleted through /tilbud — the replay
  // guard blocks tombstoned identities unless overwrite was requested. A
  // failed/absent delete writes no tombstone.
  function removeOffer(id: string): boolean {
    const scopedRow = db
      .select()
      .from(offers)
      .where(and(eq(offers.id, id), eq(offers.household_id, householdId)))
      .get();
    const unscopedRow = scopedRow
      ? undefined
      : db.select().from(offers).where(eq(offers.id, id)).get();
    const owned = fetchOwned(scopedRow, unscopedRow);
    if (!owned) return false;
    const stamp = now();
    const deleted = db.$client
      .transaction((): boolean => {
        const result = db
          .delete(offers)
          .where(and(eq(offers.id, id), eq(offers.household_id, householdId)))
          .run();
        if (result.changes === 0) return false;
        /* One statement, upserting on the tombstone identity unique
           index; re-deleting the same identity refreshes removed_at. */
        db.$client
          .prepare(
            `INSERT INTO offers_tombstones
               (household_id, store, item_key, valid_from, valid_to, removed_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (household_id, store, item_key, valid_from, valid_to)
             DO UPDATE SET removed_at = excluded.removed_at`,
          )
          .run(
            householdId,
            owned.store,
            owned.item_key,
            owned.valid_from,
            owned.valid_to,
            stamp,
          );
        return true;
      })();
    return deleted;
  }

  // Household-scoped hard delete by offer identity (the browser-state
  // import applies removedIdentities tombstones through this, #25 round 4
  // fund 1): true when a row was deleted, false when no row carries that
  // identity in this household. Deliberately does NOT write a persistent
  // tombstone (#25 round 9, fund 1): a snapshot tombstone is re-applied by
  // every replay of the same snapshot, and a later week in the same replay
  // may restore the identity — persisting it here would break that
  // restore. Persistent tombstones are written only by the user-facing
  // remove() above.
  function removeOfferByIdentity(
    store: string,
    itemKey: string,
    validFrom: string,
    validTo: string,
  ): boolean {
    const result = db
      .delete(offers)
      .where(
        and(
          eq(offers.household_id, householdId),
          eq(offers.store, store),
          eq(offers.item_key, itemKey),
          eq(offers.valid_from, validFrom),
          eq(offers.valid_to, validTo),
        ),
      )
      .run();
    return result.changes > 0;
  }

  // --- manual receipts (#28: household + ISO year/week, several per week) ---
  function validateReceiptData(data: {
    year: number;
    week_number: number;
    total_ore: number;
    lines_json: string;
    payload: string;
  }): void {
    if (!isValidIsoWeek(data.year, data.week_number)) {
      throw new Error('receipt year/week_number must be a valid ISO week');
    }
    if (
      !Number.isInteger(data.total_ore) ||
      data.total_ore < 0 ||
      data.total_ore > MAX_RECEIPT_ORE
    ) {
      throw new Error('total_ore must be an integer in 0..10000000');
    }
    let parsedLines: unknown;
    try {
      parsedLines = JSON.parse(data.lines_json);
    } catch {
      throw new Error('lines_json must be valid JSON');
    }
    const checked = validateStoredReceiptLines(parsedLines);
    if (!checked.ok) throw new Error(`lines_json invalid: ${checked.error}`);
    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(data.payload);
    } catch {
      throw new Error('payload must be valid JSON');
    }
    if (
      !parsedPayload ||
      typeof parsedPayload !== 'object' ||
      Array.isArray(parsedPayload)
    ) {
      throw new Error('payload must be a JSON object');
    }
  }

  function listReceiptsByWeek(year: number, weekNumber: number): ReceiptRecord[] {
    return db
      .select()
      .from(receipts)
      .where(
        and(
          eq(receipts.household_id, householdId),
          eq(receipts.year, year),
          eq(receipts.week_number, weekNumber),
        ),
      )
      .orderBy(asc(receipts.created_at), asc(receipts.id))
      .all();
  }

  function getReceiptById(id: string): ReceiptRecord | null {
    const scopedRow = db
      .select()
      .from(receipts)
      .where(and(eq(receipts.id, id), eq(receipts.household_id, householdId)))
      .get();
    const unscopedRow = scopedRow
      ? undefined
      : db.select().from(receipts).where(eq(receipts.id, id)).get();
    return fetchOwned(scopedRow, unscopedRow);
  }

  function createReceipt(input: NewReceipt): ReceiptRecord {
    const stamp = now();
    const row: ReceiptRecord = {
      lines_json: input.lines_json ?? '[]',
      payload: input.payload ?? '{}',
      year: input.year,
      week_number: input.week_number,
      total_ore: input.total_ore,
      id: randomUUID(),
      household_id: householdId,
      created_at: stamp,
      updated_at: stamp,
    };
    validateReceiptData(row);
    db.insert(receipts).values(row).run();
    return row;
  }

  function updateReceipt(id: string, patch: UpdateReceipt): ReceiptRecord {
    const existing = getReceiptById(id);
    if (!existing) {
      throw new Error(`Receipt not found: ${id}`);
    }
    const next: ReceiptRecord = {
      ...existing,
      year: patch.year ?? existing.year,
      week_number: patch.week_number ?? existing.week_number,
      total_ore: patch.total_ore ?? existing.total_ore,
      lines_json: patch.lines_json ?? existing.lines_json,
      payload: patch.payload ?? existing.payload,
      household_id: householdId,
      updated_at: now(),
    };
    validateReceiptData(next);
    db.update(receipts)
      .set({
        year: next.year,
        week_number: next.week_number,
        total_ore: next.total_ore,
        lines_json: next.lines_json,
        payload: next.payload,
        household_id: householdId,
        updated_at: next.updated_at,
      })
      .where(and(eq(receipts.id, id), eq(receipts.household_id, householdId)))
      .run();
    return db
      .select()
      .from(receipts)
      .where(and(eq(receipts.id, id), eq(receipts.household_id, householdId)))
      .get() as ReceiptRecord;
  }

  function removeReceipt(id: string): boolean {
    const existing = getReceiptById(id);
    if (!existing) return false;
    const result = db
      .delete(receipts)
      .where(and(eq(receipts.id, id), eq(receipts.household_id, householdId)))
      .run();
    return result.changes > 0;
  }

  return {
    householdId,

    setups: {
      get: getSetup,
      upsert: upsertSetup,
    },

    weeks: {
      list: listWeeks,
      getById: getWeekById,
      getByYearWeek: getWeekByYearWeek,
      getByWeekNumber: getWeekByWeekNumber,
      create: createWeek,
      update: updateWeek,
      remove: removeWeek,
    },

    weekItems: {
      list: listWeekItems,
      getById: getWeekItemById,
      getByWeekKindSlot: getWeekItemByWeekKindSlot,
      create: createWeekItem,
      update: updateWeekItem,
      remove: removeWeekItem,
    },

    ownRecipes: {
      list: listOwnRecipes,
      getById: getOwnRecipeById,
      getBySourceId: getOwnRecipeBySourceId,
      create: createOwnRecipe,
      update: updateOwnRecipe,
      remove: removeOwnRecipe,
    },

    offers: {
      list: listOffers,
      listValid: listValidOffers,
      listTombstones: listOfferTombstones,
      upsert: upsertOffer,
      remove: removeOffer,
      removeByIdentity: removeOfferByIdentity,
    },

    receipts: {
      listByWeek: listReceiptsByWeek,
      getById: getReceiptById,
      create: createReceipt,
      update: updateReceipt,
      remove: removeReceipt,
    },
  };
}
