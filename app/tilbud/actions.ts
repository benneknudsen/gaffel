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
// anywhere else. Removal is the one explicit exception to "current week
// only": it deletes the named offer from the week row that actually
// stores it, leaving every other week untouched.

'use server';

import { randomUUID } from 'node:crypto';
import { OwnershipError, getHousehold, migrate, withHousehold } from '../../lib/db';
import { isoWeekAndYear } from '../../lib/import/browserstate';
import {
  collectStoredOffers,
  mergeOffers,
  parseStoredOffers,
  serializeStoredOffers,
  validateImport,
} from '../../lib/tilbud/import';
import { offerIdentity, type Offer } from '../../lib/tilbud/model';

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

export type OfferActionResult =
  | { ok: true; offers: Offer[] }
  | { ok: false; errors: string[] };

const HOUSEHOLD_NOT_FOUND = 'Husstanden blev ikke fundet.';
const HOUSEHOLD_OPEN_FAILED = 'Husstanden kunne ikke åbnes. Prøv igen.';
const CURRENT_WEEK_LOCKED =
  'Indeværende uge er låst, så tilbuddet ikke kunne gemmes. Prøv igen i en ulåst uge.';

type Scope = ReturnType<typeof withHousehold>;

function resolveScope(householdId: unknown): Scope | null {
  if (typeof householdId !== 'string' || !householdId.trim()) return null;
  migrate();
  const id = householdId.trim();
  if (!getHousehold(id)) return null;
  return withHousehold(id);
}

function readAllOffers(scope: Scope): Offer[] {
  return collectStoredOffers(scope.weeks.list().map((week) => week.offers));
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
  const { year, week } = isoWeekAndYear(new Date());
  const record = scope.weeks.getByYearWeek(year, week);
  if (record?.status === 'locked') {
    return { ok: false, errors: [CURRENT_WEEK_LOCKED] };
  }
  const currentOffers = record ? parseStoredOffers(record.offers).offers : [];
  const merged = mergeOffers(currentOffers, incoming);
  if (record) {
    scope.weeks.update(record.id, { offers: serializeStoredOffers(merged, record.offers) });
  } else {
    scope.weeks.create({
      year,
      week_number: week,
      offers: serializeStoredOffers(merged, '{}'),
    });
  }
  return { ok: true, offers: readAllOffers(scope) };
}

/* Removal deletes the named offer from the week row(s) that actually
   store it (each such row is rewritten without that one offer); weeks
   that do not store it are never touched. Nothing is migrated between
   weeks. */
function removeFromStoringWeeks(scope: Scope, key: string): Offer[] {
  for (const week of scope.weeks.list()) {
    const stored = parseStoredOffers(week.offers).offers;
    if (!stored.some((offer) => offerIdentity(offer) === key)) continue;
    const remaining = stored.filter((offer) => offerIdentity(offer) !== key);
    scope.weeks.update(week.id, { offers: serializeStoredOffers(remaining, week.offers) });
  }
  return readAllOffers(scope);
}

/* Shared action skeleton: resolve the household scope, then run the action;
   an OwnershipError anywhere inside maps to the generic failure message. */
function runWithScope(
  householdId: string,
  action: (scope: Scope) => OfferActionResult,
): OfferActionResult {
  try {
    const scope = resolveScope(householdId);
    if (!scope) return { ok: false, errors: [HOUSEHOLD_NOT_FOUND] };
    return action(scope);
  } catch (err) {
    if (err instanceof OwnershipError) {
      return { ok: false, errors: [HOUSEHOLD_OPEN_FAILED] };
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
      return { ok: false, errors: ['offers[0]: tilbud mangler'] };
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
    if (!check.ok) return { ok: false, errors: check.errors };

    return persistToCurrentWeek(scope, check.offers);
  });
}

export async function importOffers(
  householdId: string,
  jsonText: string,
): Promise<OfferActionResult> {
  return runWithScope(householdId, (scope) => {
    const check = validateImport(jsonText);
    if (!check.ok) return { ok: false, errors: check.errors };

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
    return { ok: true, offers: removeFromStoringWeeks(scope, key) };
  });
}
