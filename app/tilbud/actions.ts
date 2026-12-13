// Offer server actions (issue #25): manual entry, JSON import and removal.
// Everything is written through withHousehold() into the existing
// weeks.offers JSON column (no migration) and read back flattened across
// the household's weeks. Validation reuses validateImport() from
// lib/tilbud/import, so manual entry and JSON import share one rule set;
// an OwnershipError is mapped to a generic message and never serialised
// to the client (household ids must not leak).
//
// Round 3 (fund 1): manual entry and JSON import write ONLY into the
// current ISO week's row (weeks.getByYearWeek, created when missing) and
// merge against that week's own offers only — no other week's offers are
// changed, cleared or copied, and a locked current week (status
// 'locked' in the weeks schema) rejects the write instead of landing
// anywhere else.
// Round 4 (fund 1): removal follows the same rule — it deletes ONLY from
// the current ISO week's row and fails (ok: false) when that row is
// locked or does not hold the named offer. No other week's offers are
// ever changed by a removal.
// Round 6: the read model (collectWeekOffersDetailed) lets the current
// week's post shadow identical older posts and applies removal
// tombstones, so the list and Fjern talk about the same post; every
// result reports `skipped` (stored items preserved but not shown).
// Round 7 fund 2: Fjern hits the post the flattened list actually shows —
// a post held only by an older week is tombstoned in the current week
// (the only row written), so it disappears from the list while every
// historical row stays byte-identical.

'use server';

import { randomUUID } from 'node:crypto';
import { OwnershipError, getHousehold, migrate, withHousehold } from '../../lib/db';
import {
  collectWeekOffersDetailed,
  mergeOffers,
  parseStoredOffers,
  serializeStoredOffersDetailed,
  validateImport,
  type CollectStoredOffersResult,
} from '../../lib/tilbud/import';
import { isoWeekAndYear, offerIdentity, type Offer } from '../../lib/tilbud/model';

export interface ManualOfferInput {
  store: string;
  itemKey: string;
  label?: string;
  /** Price in øre, or null/omitted when the price is unknown. */
  priceOre?: number | null;
  validFrom: string;
  validTo: string;
}

export interface OfferIdentityInput {
  store: string;
  itemKey: string;
  validFrom: string;
  validTo: string;
}

/* `skipped` (#25 round 6 fund 3): how many stored items could not be
   read/validated and were preserved but not shown — reported on every
   result so the UI can display it instead of silently dropping data. */
export type OfferActionResult =
  | { ok: true; offers: Offer[]; skipped: number }
  | { ok: false; errors: string[]; skipped: number };

const HOUSEHOLD_NOT_FOUND = 'Husstanden blev ikke fundet.';
const HOUSEHOLD_OPEN_FAILED = 'Husstanden kunne ikke åbnes. Prøv igen.';
const CURRENT_WEEK_LOCKED =
  'Indeværende uge er låst, så tilbuddet ikke kunne gemmes. Prøv igen i en ulåst uge.';
const CURRENT_WEEK_LOCKED_REMOVE =
  'Indeværende uge er låst, så tilbuddet ikke kunne fjernes. Prøv igen i en ulåst uge.';
const OFFER_NOT_FOUND = 'Tilbuddet blev ikke fundet.';
const EMPTY_IMPORT = 'offers: tom import — indsæt mindst ét tilbud (arrayet er tomt)';

type Scope = ReturnType<typeof withHousehold>;

function resolveScope(householdId: unknown): Scope | null {
  if (typeof householdId !== 'string' || !householdId.trim()) return null;
  migrate();
  const id = householdId.trim();
  if (!getHousehold(id)) return null;
  return withHousehold(id);
}

/* The shared read model (#25 round 6 fund 2): the current ISO week's
   posts shadow identical posts in older weeks, so the list the server
   returns is the list a removal in the current week acts on. */
function readAllDetailed(scope: Scope): CollectStoredOffersResult {
  return collectWeekOffersDetailed(scope.weeks.list());
}

function failedWithSkipped(scope: Scope, errors: string[]): OfferActionResult {
  return { ok: false, errors, skipped: readAllDetailed(scope).skipped };
}

function succeededWithSkipped(scope: Scope, serializedSkipped: number): OfferActionResult {
  const detailed = readAllDetailed(scope);
  return {
    ok: true,
    offers: detailed.offers,
    skipped: Math.max(detailed.skipped, serializedSkipped),
  };
}

/* Merge incoming offers into the current ISO week's own offers (found by
   year+week-number, never the latest row in list order) and write the
   result back to that one row (created first when the household has no
   row for the current ISO week yet) — the only row manual entry and JSON
   import may write to. Other weeks are neither read for merging nor
   written, so their stored offers stay byte-identical. A locked current
   week (weeks.status === 'locked') rejects the write. The returned list
   is the flattened read across all weeks — the same read model the pages
   use — so historical offers remain visible without ever being moved. */
function persistToCurrentWeek(scope: Scope, incoming: Offer[]): OfferActionResult {
  /* An empty import writes nothing (#25 round 5) — in particular it must
     not create an empty current-week row. validateImport() already rejects
     an empty list; this guards the write path itself. */
  if (incoming.length === 0) {
    return failedWithSkipped(scope, [EMPTY_IMPORT]);
  }
  const { year, week } = isoWeekAndYear(new Date());
  const record = scope.weeks.getByYearWeek(year, week);
  if (record?.status === 'locked') {
    return failedWithSkipped(scope, [CURRENT_WEEK_LOCKED]);
  }
  const currentOffers = record ? parseStoredOffers(record.offers).offers : [];
  const merged = mergeOffers(currentOffers, incoming);
  const serialized = serializeStoredOffersDetailed(merged, record?.offers ?? '{}');
  if (record) {
    scope.weeks.update(record.id, { offers: serialized.raw });
  } else {
    scope.weeks.create({
      year,
      week_number: week,
      offers: serialized.raw,
    });
  }
  return succeededWithSkipped(scope, serialized.skipped);
}

/* Removal hits the post the flattened list actually shows (#25 round 7
   fund 2). The list flattens every week, so a post held only by an older
   week is shown — and its Fjern button must work, not answer "not found
   in the current week". The current ISO week is the only row ever
   written (the same row manual entry and import may write to; created
   when missing, rejected when locked):
   - when the current row holds the identity it is deleted there;
   - otherwise, when an older week holds/shows it (newest historical
     included — a current-week tombstone shadows every older copy in
     the read model, which reads the current week last), a tombstone in
     the current week hides the shown identity;
   - when no week shows it, nothing is written (ok: false).
   Either way the removal is recorded as a tombstone in the current
   week's column (#25 round 6 fund 2): older weeks keep their
   byte-identical copies, so no other week's offers change beyond the
   chosen (current) row. */
function removeShownOffer(scope: Scope, key: string): OfferActionResult {
  const { year, week } = isoWeekAndYear(new Date());
  const record = scope.weeks.getByYearWeek(year, week);
  if (record?.status === 'locked') {
    return failedWithSkipped(scope, [CURRENT_WEEK_LOCKED_REMOVE]);
  }
  const currentOffers = record ? parseStoredOffers(record.offers).offers : [];
  const heldInCurrent = currentOffers.some((offer) => offerIdentity(offer) === key);
  if (
    !heldInCurrent &&
    !readAllDetailed(scope).offers.some((offer) => offerIdentity(offer) === key)
  ) {
    return failedWithSkipped(scope, [OFFER_NOT_FOUND]);
  }
  const remaining = currentOffers.filter((offer) => offerIdentity(offer) !== key);
  const serialized = serializeStoredOffersDetailed(remaining, record?.offers ?? '{}', {
    removedIdentities: [key],
  });
  if (record) {
    scope.weeks.update(record.id, { offers: serialized.raw });
  } else {
    scope.weeks.create({ year, week_number: week, offers: serialized.raw });
  }
  return succeededWithSkipped(scope, serialized.skipped);
}

/* Shared action skeleton: resolve the household scope, then run the action;
   an OwnershipError anywhere inside maps to the generic failure message. */
function runWithScope(
  householdId: string,
  action: (scope: Scope) => OfferActionResult,
): OfferActionResult {
  try {
    const scope = resolveScope(householdId);
    if (!scope) return { ok: false, errors: [HOUSEHOLD_NOT_FOUND], skipped: 0 };
    return action(scope);
  } catch (err) {
    if (err instanceof OwnershipError) {
      return { ok: false, errors: [HOUSEHOLD_OPEN_FAILED], skipped: 0 };
    }
    throw err;
  }
}

export async function addOffer(
  householdId: string,
  input: ManualOfferInput,
): Promise<OfferActionResult> {
  return runWithScope(householdId, (scope) => {
    if (!input || typeof input !== 'object') {
      return failedWithSkipped(scope, ['offers[0]: tilbud mangler']);
    }

    const candidate = {
      store: input.store,
      itemKey: input.itemKey,
      label: input.label,
      priceOre: input.priceOre ?? null,
      validFrom: input.validFrom,
      validTo: input.validTo,
      importedAt: new Date().toISOString(),
      source: 'manual',
      sourceId: `manual:${randomUUID()}`,
      provenance: 'user-entered',
    };
    const check = validateImport([candidate]);
    if (!check.ok) return failedWithSkipped(scope, check.errors);

    return persistToCurrentWeek(scope, check.offers);
  });
}

export async function importOffers(
  householdId: string,
  jsonText: string,
): Promise<OfferActionResult> {
  return runWithScope(householdId, (scope) => {
    const check = validateImport(jsonText);
    if (!check.ok) return failedWithSkipped(scope, check.errors);

    return persistToCurrentWeek(scope, check.offers);
  });
}

export async function removeOffer(
  householdId: string,
  identity: OfferIdentityInput,
): Promise<OfferActionResult> {
  return runWithScope(householdId, (scope) => {
    const key = [
      identity?.store ?? '',
      identity?.itemKey ?? '',
      identity?.validFrom ?? '',
      identity?.validTo ?? '',
    ].join('|');
    return removeShownOffer(scope, key);
  });
}
