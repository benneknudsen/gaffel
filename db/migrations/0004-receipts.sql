-- 0004-receipts: household-owned manual receipts with separate reconciliation
-- (issue #28). Several receipts may belong to the same household and ISO
-- week. The receipt id is stable across edits; lines_json stores the canonical
-- line array in integer øre (listOre, discountOre, plan/misc) and payload
-- preserves unknown forward-compatible fields. Mirrors the receipts
-- definition in lib/db/schema.ts column for column.

CREATE TABLE receipts (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  week_number INTEGER NOT NULL,
  total_ore INTEGER NOT NULL,
  lines_json TEXT NOT NULL DEFAULT '[]',
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CONSTRAINT receipts_total_ore_range CHECK (
    typeof(total_ore) = 'integer' AND total_ore >= 0 AND total_ore <= 10000000
  ),
  CONSTRAINT receipts_year_range CHECK (
    typeof(year) = 'integer' AND year >= 1970 AND year <= 9999
  ),
  CONSTRAINT receipts_week_range CHECK (
    typeof(week_number) = 'integer' AND week_number >= 1 AND week_number <= 53
  ),
  CONSTRAINT receipts_lines_json_array CHECK (
    json_valid(lines_json) AND json_type(lines_json) = 'array'
  ),
  CONSTRAINT receipts_payload_json_object CHECK (
    json_valid(payload) AND json_type(payload) = 'object'
  )
);

CREATE INDEX receipts_household_week_idx ON receipts (household_id, year, week_number);
