-- 0003-offer-tombstones: persistent user-deleted offer identities (issue #25 round 9, fund 1).
-- Written by offers.remove (the /tilbud delete path) when a household deletes
-- an offer. The snapshot replay guard (lib/tilbud/import.ts) snapshots these
-- at import start and refuses to resurrect a tombstoned identity from a
-- snapshot post unless the import runs with explicit overwrite: true — a
-- plain re-import of the same snapshot must not bring a deleted offer back
-- merely because the deleted row no longer appears in the pre-import
-- snapshot of existing rows. Mirrors the offers_tombstones definition in
-- lib/db/schema.ts column for column; the identity is the unique index.

CREATE TABLE offers_tombstones (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  store TEXT NOT NULL,
  item_key TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  valid_to TEXT NOT NULL,
  removed_at TEXT NOT NULL,
  CONSTRAINT offers_tombstones_store_known CHECK (store IN ('lidl', 'rema', 'netto')),
  CONSTRAINT offers_tombstones_item_key_nonempty CHECK (length(trim(item_key)) > 0),
  CONSTRAINT offers_tombstones_valid_from_format CHECK (
    valid_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
  ),
  CONSTRAINT offers_tombstones_valid_to_format CHECK (
    valid_to GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
  ),
  CONSTRAINT offers_tombstones_validity_ordered CHECK (valid_to >= valid_from)
);

CREATE UNIQUE INDEX offers_tombstones_identity_unique
  ON offers_tombstones (household_id, store, item_key, valid_from, valid_to);

CREATE INDEX offers_tombstones_household_idx ON offers_tombstones (household_id);
