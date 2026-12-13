-- 0001-init: server-side foundation for households, setup and weeks (issue #21).
-- Mirrors lib/db/schema.ts column for column. households is the root table;
-- every other table carries household_id with ON DELETE CASCADE.

CREATE TABLE households (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE setups (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  adults INTEGER NOT NULL DEFAULT 2,
  kids INTEGER NOT NULL DEFAULT 1,
  kid_name TEXT NOT NULL DEFAULT '',
  filters TEXT NOT NULL DEFAULT '[]',
  zip TEXT NOT NULL DEFAULT '',
  shops TEXT NOT NULL DEFAULT '[]',
  ai TEXT NOT NULL DEFAULT '',
  week_stores TEXT,
  protein TEXT NOT NULL DEFAULT '',
  avoid TEXT NOT NULL DEFAULT '[]',
  allergens TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX setups_household_id_unique ON setups (household_id);

CREATE TABLE weeks (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  week_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  days TEXT NOT NULL DEFAULT '[]',
  stores TEXT NOT NULL DEFAULT '[]',
  store TEXT NOT NULL DEFAULT 'lidl',
  news TEXT NOT NULL DEFAULT '',
  offers TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX weeks_household_year_week_unique ON weeks (household_id, year, week_number);

CREATE TABLE week_items (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  week_id TEXT NOT NULL REFERENCES weeks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'dish',
  slot INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  day_key TEXT NOT NULL DEFAULT '',
  recipe_id TEXT NOT NULL DEFAULT '',
  pick_index INTEGER NOT NULL DEFAULT 0,
  locked_by TEXT NOT NULL DEFAULT '',
  kept INTEGER NOT NULL DEFAULT 0,
  item_id TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX week_items_week_kind_slot_unique ON week_items (week_id, kind, slot);

CREATE INDEX week_items_household_week_idx ON week_items (household_id, week_id, kind, position);

CREATE TABLE own_recipes (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  source_id TEXT,
  name TEXT NOT NULL,
  cat TEXT NOT NULL DEFAULT '',
  protein TEXT NOT NULL DEFAULT '',
  cuisine TEXT NOT NULL DEFAULT '',
  minutes INTEGER NOT NULL DEFAULT 0,
  difficulty TEXT NOT NULL DEFAULT '',
  season TEXT NOT NULL DEFAULT '[]',
  servings INTEGER NOT NULL DEFAULT 4,
  kid TEXT NOT NULL DEFAULT '',
  offers TEXT NOT NULL DEFAULT '[]',
  base_json TEXT NOT NULL DEFAULT '{}',
  ingredients_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX own_recipes_household_source_unique ON own_recipes (household_id, source_id);

CREATE INDEX own_recipes_household_name_idx ON own_recipes (household_id, name);
