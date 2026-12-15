// Drizzle table definitions for the server-side household foundation (issue #21).
// Column names are snake_case in both SQL and TypeScript so the records returned
// by repositories match db/migrations/0001-init.sql column for column.
// households is the root table; every other table hangs off it via household_id
// with ON DELETE CASCADE. Ids are text UUIDs generated with crypto.randomUUID().

import { sql } from 'drizzle-orm';
import { check, integer, sqliteTable, text, uniqueIndex, index } from 'drizzle-orm/sqlite-core';
import type { InferSelectModel } from 'drizzle-orm';

export const households = sqliteTable('households', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  created_at: text('created_at').notNull(),
});

export const setups = sqliteTable(
  'setups',
  {
    id: text('id').primaryKey(),
    household_id: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    adults: integer('adults').notNull().default(2),
    kids: integer('kids').notNull().default(1),
    kid_name: text('kid_name').notNull().default(''),
    // JSON-encoded string arrays mirroring Setup in lib/gaffel-state.ts.
    filters: text('filters').notNull().default('[]'),
    zip: text('zip').notNull().default(''),
    shops: text('shops').notNull().default('[]'),
    ai: text('ai').notNull().default(''),
    // Nullable JSON array; null means "not remembered yet".
    week_stores: text('week_stores'),
    protein: text('protein').notNull().default(''),
    avoid: text('avoid').notNull().default('[]'),
    allergens: text('allergens').notNull().default('[]'),
    created_at: text('created_at').notNull(),
    updated_at: text('updated_at').notNull(),
  },
  (t) => [uniqueIndex('setups_household_id_unique').on(t.household_id)],
);

export const weeks = sqliteTable(
  'weeks',
  {
    id: text('id').primaryKey(),
    household_id: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    year: integer('year').notNull(),
    week_number: integer('week_number').notNull(),
    // 'new' | 'draft' | 'locked', mirroring WeekStatus in lib/gaffel-state.ts.
    status: text('status').notNull().default('new'),
    // JSON arrays.
    days: text('days').notNull().default('[]'),
    stores: text('stores').notNull().default('[]'),
    store: text('store').notNull().default('lidl'),
    news: text('news').notNull().default(''),
    // JSON map: store key -> { live, day, count }.
    offers: text('offers').notNull().default('{}'),
    created_at: text('created_at').notNull(),
    updated_at: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('weeks_household_year_week_unique').on(
      t.household_id,
      t.year,
      t.week_number,
    ),
  ],
);

export const weekItems = sqliteTable(
  'week_items',
  {
    id: text('id').primaryKey(),
    household_id: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    week_id: text('week_id')
      .notNull()
      .references(() => weeks.id, { onDelete: 'cascade' }),
    // 'dish' (one planned slot), 'item' (checked basket line) or 'extra' (shopper-added line).
    kind: text('kind').notNull().default('dish'),
    // Dish slot position (1-4 in the prototype); 0 for non-dish lines.
    slot: integer('slot').notNull().default(0),
    // Ordering within (week, kind).
    position: integer('position').notNull().default(0),
    day_key: text('day_key').notNull().default(''),
    recipe_id: text('recipe_id').notNull().default(''),
    pick_index: integer('pick_index').notNull().default(0),
    locked_by: text('locked_by').notNull().default(''),
    kept: integer('kept').notNull().default(0),
    item_id: text('item_id').notNull().default(''),
    // JSON payload for 'extra' lines (ShopExtra) and any future overflow data.
    payload: text('payload').notNull().default('{}'),
    created_at: text('created_at').notNull(),
    updated_at: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('week_items_week_kind_slot_unique').on(t.week_id, t.kind, t.slot),
    index('week_items_household_week_idx').on(t.household_id, t.week_id, t.kind, t.position),
  ],
);

export const ownRecipes = sqliteTable(
  'own_recipes',
  {
    id: text('id').primaryKey(),
    household_id: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    // The browser-side recipe id (e.g. 'r-...' from gaffel-egne-reter), kept verbatim on import.
    // Nullable: NULL means the recipe has no external source (NULLs never collide
    // in the (household_id, source_id) unique index below).
    source_id: text('source_id'),
    name: text('name').notNull(),
    cat: text('cat').notNull().default(''),
    protein: text('protein').notNull().default(''),
    cuisine: text('cuisine').notNull().default(''),
    minutes: integer('minutes').notNull().default(0),
    difficulty: text('difficulty').notNull().default(''),
    // JSON array.
    season: text('season').notNull().default('[]'),
    servings: integer('servings').notNull().default(4),
    kid: text('kid').notNull().default(''),
    // JSON array of basket item ids.
    offers: text('offers').notNull().default('[]'),
    // JSON object { lidl, rema, kombi }.
    base_json: text('base_json').notNull().default('{}'),
    // JSON array of custom ingredients.
    ingredients_json: text('ingredients_json').notNull().default('[]'),
    created_at: text('created_at').notNull(),
    updated_at: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('own_recipes_household_source_unique').on(
      t.household_id,
      t.source_id,
    ),
    index('own_recipes_household_name_idx').on(t.household_id, t.name),
  ],
);

// Offers (#25): a household's own entered/imported prices as real rows.
// There is deliberately no week_id — an offer belongs to the household and
// applies by validity dates, not to a week row (the weeks.offers JSON blob
// is dead data after the backfill). price_ore is NULL for an unknown price,
// never 0; raw_json preserves unknown fields of the original post.
export const offers = sqliteTable(
  'offers',
  {
    id: text('id').primaryKey(),
    household_id: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    store: text('store').notNull(),
    item_key: text('item_key').notNull(),
    label: text('label').notNull(),
    price_ore: integer('price_ore'),
    valid_from: text('valid_from').notNull(),
    valid_to: text('valid_to').notNull(),
    imported_at: text('imported_at').notNull(),
    source: text('source').notNull(),
    source_id: text('source_id').notNull().default(''),
    provenance: text('provenance').notNull(),
    raw_json: text('raw_json'),
    created_at: text('created_at').notNull(),
    updated_at: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('offers_identity_unique').on(
      t.household_id,
      t.store,
      t.item_key,
      t.valid_from,
      t.valid_to,
    ),
    index('offers_household_validity_idx').on(t.household_id, t.valid_to, t.valid_from),
    // Mirrors the CHECK constraints in db/migrations/0002-offers.sql
    // (#25 round 3 fund 6 + round 4 fund 5): known store, non-empty
    // label/item_key, YYYY-MM-DD-shaped dates, integer-or-null price within
    // the ceiling, ordered validity, known provenance, and
    // source/provenance pairing. (That a shaped date is a real calendar
    // day is enforced in scope.ts, not expressible by these CHECKs.)
    check('offers_store_known', sql`${t.store} IN ('lidl', 'rema', 'netto')`),
    check('offers_label_nonempty', sql`length(trim(${t.label})) > 0`),
    check('offers_item_key_nonempty', sql`length(trim(${t.item_key})) > 0`),
    check(
      'offers_valid_from_format',
      sql`${t.valid_from} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`,
    ),
    check(
      'offers_valid_to_format',
      sql`${t.valid_to} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`,
    ),
    check(
      'offers_price_ore_positive',
      sql`${t.price_ore} IS NULL OR (typeof(${t.price_ore}) = 'integer' AND ${t.price_ore} > 0 AND ${t.price_ore} <= 10000000)`,
    ),
    check('offers_validity_ordered', sql`${t.valid_to} >= ${t.valid_from}`),
    check(
      'offers_provenance_known',
      sql`${t.provenance} IN ('user-entered', 'user-imported')`,
    ),
    check(
      'offers_source_provenance_paired',
      sql`(${t.source} = 'manual' AND ${t.provenance} = 'user-entered') OR (${t.source} = 'json' AND ${t.provenance} = 'user-imported')`,
    ),
  ],
);

// Offer tombstones (#25 round 9, fund 1): identities the household deleted
// through /tilbud (offers.remove). Persisted so a snapshot re-import cannot
// resurrect a deleted offer just because the row is gone from the replay
// guard's pre-import snapshot; the guard blocks tombstoned identities
// unless the import runs with explicit overwrite. Written ONLY by
// offers.remove — removeByIdentity (snapshot tombstones inside a replay)
// deliberately does not write here, so a later week in the same replay can
// still restore an identity a snapshot tombstone removed.
export const offersTombstones = sqliteTable(
  'offers_tombstones',
  {
    household_id: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    store: text('store').notNull(),
    item_key: text('item_key').notNull(),
    valid_from: text('valid_from').notNull(),
    valid_to: text('valid_to').notNull(),
    removed_at: text('removed_at').notNull(),
  },
  (t) => [
    uniqueIndex('offers_tombstones_identity_unique').on(
      t.household_id,
      t.store,
      t.item_key,
      t.valid_from,
      t.valid_to,
    ),
    index('offers_tombstones_household_idx').on(t.household_id),
    check('offers_tombstones_store_known', sql`${t.store} IN ('lidl', 'rema', 'netto')`),
    check(
      'offers_tombstones_item_key_nonempty',
      sql`length(trim(${t.item_key})) > 0`,
    ),
    check(
      'offers_tombstones_valid_from_format',
      sql`${t.valid_from} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`,
    ),
    check(
      'offers_tombstones_valid_to_format',
      sql`${t.valid_to} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`,
    ),
    check(
      'offers_tombstones_validity_ordered',
      sql`${t.valid_to} >= ${t.valid_from}`,
    ),
  ],
);

// Manual receipts (#28): several receipts per household and ISO week. The
// receipt id is stable across edits; lines_json stores the canonical line
// array (integer øre, listOre + discountOre, category plan/misc) and may
// carry forward-compatible unknown line fields. payload keeps unknown
// receipt-level fields untouched on updates.
export const receipts = sqliteTable(
  'receipts',
  {
    id: text('id').primaryKey(),
    household_id: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    year: integer('year').notNull(),
    week_number: integer('week_number').notNull(),
    total_ore: integer('total_ore').notNull(),
    lines_json: text('lines_json').notNull().default('[]'),
    payload: text('payload').notNull().default('{}'),
    created_at: text('created_at').notNull(),
    updated_at: text('updated_at').notNull(),
  },
  (t) => [
    index('receipts_household_week_idx').on(t.household_id, t.year, t.week_number),
    check(
      'receipts_total_ore_range',
      sql`typeof(${t.total_ore}) = 'integer' AND ${t.total_ore} >= 0 AND ${t.total_ore} <= 10000000`,
    ),
    check(
      'receipts_year_range',
      sql`typeof(${t.year}) = 'integer' AND ${t.year} >= 1970 AND ${t.year} <= 9999`,
    ),
    check(
      'receipts_week_range',
      sql`typeof(${t.week_number}) = 'integer' AND ${t.week_number} >= 1 AND ${t.week_number} <= 53`,
    ),
    check(
      'receipts_lines_json_array',
      sql`json_valid(${t.lines_json}) AND json_type(${t.lines_json}) = 'array'`,
    ),
    check(
      'receipts_payload_json_object',
      sql`json_valid(${t.payload}) AND json_type(${t.payload}) = 'object'`,
    ),
  ],
);

export const schema = {
  households,
  setups,
  weeks,
  weekItems,
  ownRecipes,
  offers,
  offersTombstones,
  receipts,
};

export type Household = InferSelectModel<typeof households>;
export type SetupRecord = InferSelectModel<typeof setups>;
export type WeekRecord = InferSelectModel<typeof weeks>;
export type WeekItemRecord = InferSelectModel<typeof weekItems>;
export type OwnRecipeRecord = InferSelectModel<typeof ownRecipes>;
export type OfferRecord = InferSelectModel<typeof offers>;
export type OfferTombstoneRecord = InferSelectModel<typeof offersTombstones>;
export type ReceiptRecord = InferSelectModel<typeof receipts>;

// Create/update inputs per table (issue #21 round 2). `New*` is what
// create()/upsert() take (id, household_id and timestamps are generated by
// the repository); `Update*` is a partial patch for update() methods.
export type NewHousehold = Omit<Household, 'id' | 'created_at'>;
export type NewSetup = Omit<
  SetupRecord,
  'id' | 'household_id' | 'created_at' | 'updated_at'
>;
export type UpdateSetup = Partial<NewSetup>;
/* The dead weeks.offers column is not writable through the repository
   (#25 round 9, fund 4): 'offers' is omitted from both input types, and
   createWeek/updateWeek strip it at runtime too, so the column always
   keeps its '{}' default (legacy blobs seeded before the offers table
   existed are only ever READ, by the one-time backfill). */
export type NewWeek = { year: number; week_number: number } & Partial<
  Omit<
    WeekRecord,
    | 'id'
    | 'household_id'
    | 'created_at'
    | 'updated_at'
    | 'year'
    | 'week_number'
    | 'offers'
  >
>;
export type UpdateWeek = Partial<
  Omit<WeekRecord, 'id' | 'household_id' | 'created_at' | 'updated_at' | 'offers'>
>;
export type NewWeekItem = { week_id: string } & Partial<
  Omit<
    WeekItemRecord,
    'id' | 'household_id' | 'created_at' | 'updated_at' | 'week_id'
  >
>;
export type UpdateWeekItem = Partial<
  Omit<
    WeekItemRecord,
    'id' | 'household_id' | 'created_at' | 'updated_at' | 'week_id'
  >
>;
export type NewOwnRecipe = { name: string } & Partial<
  Omit<OwnRecipeRecord, 'id' | 'household_id' | 'created_at' | 'updated_at' | 'name'>
>;
export type UpdateOwnRecipe = Partial<
  Omit<OwnRecipeRecord, 'id' | 'household_id' | 'created_at' | 'updated_at'>
>;
export type NewOffer = Omit<OfferRecord, 'id' | 'household_id' | 'created_at' | 'updated_at'>;
export type UpdateOffer = Partial<NewOffer>;
export type NewReceipt = {
  year: number;
  week_number: number;
  total_ore: number;
} & Partial<Omit<ReceiptRecord, 'id' | 'household_id' | 'created_at' | 'updated_at' | 'year' | 'week_number' | 'total_ore'>>;
export type UpdateReceipt = Partial<
  Pick<ReceiptRecord, 'year' | 'week_number' | 'total_ore' | 'lines_json' | 'payload'>
>;
