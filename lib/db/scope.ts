// Household-scoped repository (issue #21). withHousehold(id) is the ONLY way
// to read or write household data: every method adds WHERE household_id = ?
// itself, so callers never filter by hand. No exported function here takes a
// raw SQL string or returns a row without household_id. A by-id lookup that
// finds a row owned by another household throws OwnershipError (distinct from
// "not found" → null), so #22's import can tell foreign rows from bad data.
// All methods are closures (no `this`), so destructuring them is safe.

import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { getDb } from './client';
import {
  ownRecipes,
  setups,
  weekItems,
  weeks,
  type NewOwnRecipe,
  type NewSetup,
  type NewWeek,
  type NewWeekItem,
  type OwnRecipeRecord,
  type SetupRecord,
  type UpdateOwnRecipe,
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
    const row: WeekRecord = {
      status: 'new',
      days: '[]',
      stores: '[]',
      store: 'lidl',
      news: '',
      offers: '{}',
      ...input,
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
    db.update(weeks)
      .set({ ...patch, household_id: householdId, updated_at: now() })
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
  };
}
