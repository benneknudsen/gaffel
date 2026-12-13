-- 0002-offers: offers as a household-owned table (issue #25).
-- Replaces the JSON blob in weeks.offers: an offer belongs to the household
-- and applies by validity dates, not to a week row. There is deliberately
-- no week_id. Existing blob data is copied by the JS backfill in
-- lib/db/offers-backfill.ts (marker 'backfill-offers-v1'); the weeks.offers
-- column itself is left unchanged and becomes dead data.
-- Mirrors the offers definition in lib/db/schema.ts column for column.
-- price_ore is NULL for an unknown price, never 0.
-- raw_json keeps unknown fields of the original post, never lost.

CREATE TABLE offers (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  store TEXT NOT NULL,
  item_key TEXT NOT NULL,
  label TEXT NOT NULL,
  price_ore INTEGER,
  valid_from TEXT NOT NULL,
  valid_to TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL DEFAULT '',
  provenance TEXT NOT NULL,
  raw_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- Round 3, fund 6 + round 4, fund 5: the schema itself enforces what
  -- scope.ts validates, so a raw INSERT cannot bypass the invariants
  -- either (store, non-empty label/item_key, date shape + order, price
  -- integer within the ceiling). One invariant SQL cannot express with
  -- these CHECKs is that a shaped date is a real calendar day (no
  -- '2026-02-30'): that stays enforced in scope.ts / tilbud import
  -- validation (isCalendarDate) on every write through the repository.
  CONSTRAINT offers_store_known CHECK (store IN ('lidl', 'rema', 'netto')),
  CONSTRAINT offers_label_nonempty CHECK (length(trim(label)) > 0),
  CONSTRAINT offers_item_key_nonempty CHECK (length(trim(item_key)) > 0),
  CONSTRAINT offers_valid_from_format CHECK (
    valid_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
  ),
  CONSTRAINT offers_valid_to_format CHECK (
    valid_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
  ),
  CONSTRAINT offers_price_ore_positive CHECK (
    price_ore IS NULL
    OR (typeof(price_ore) = 'integer' AND price_ore > 0 AND price_ore <= 10000000)
  ),
  CONSTRAINT offers_validity_ordered CHECK (valid_to >= valid_from),
  CONSTRAINT offers_provenance_known CHECK (
    provenance IN ('user-entered', 'user-imported')
  ),
  CONSTRAINT offers_source_provenance_paired CHECK (
    (source = 'manual' AND provenance = 'user-entered')
    OR (source = 'json' AND provenance = 'user-imported')
  )
);

CREATE UNIQUE INDEX offers_identity_unique
  ON offers (household_id, store, item_key, valid_from, valid_to);

CREATE INDEX offers_household_validity_idx ON offers (household_id, valid_to, valid_from);
