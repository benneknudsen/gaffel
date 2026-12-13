// Offer server actions (issue #25): manual entry, JSON import and removal.
// Everything is written through withHousehold() into the existing
// weeks.offers JSON column (no migration) and read back flattened across
// the household's weeks. Validation reuses validateImport() from
// lib/tilbud/import, so manual entry and JSON import share one rule set;
// an OwnershipError is mapped to a generic message and never serialised
// to the client (household ids must not leak).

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

/* Offers are kept in one place: the household's latest week row (created for
   the current ISO week when the household has none yet). Other weeks have
   their stored items cleared so a flattened read never sees duplicates. */
function persistOffers(scope: Scope, offers: Offer[]): Offer[] {
  const weeks = scope.weeks.list();
  if (weeks.length === 0) {
    const { year, week } = isoWeekAndYear(new Date());
    scope.weeks.create({ year, week_number: week, offers: serializeStoredOffers(offers, '{}') });
    return readAllOffers(scope);
  }
  const target = weeks[weeks.length - 1];
  for (const week of weeks) {
    if (week.id === target.id) {
      scope.weeks.update(week.id, { offers: serializeStoredOffers(offers, week.offers) });
    } else if (parseStoredOffers(week.offers).length > 0) {
      scope.weeks.update(week.id, { offers: serializeStoredOffers([], week.offers) });
    }
  }
  return readAllOffers(scope);
}

function failure(err: unknown): OfferActionResult {
  if (err instanceof OwnershipError) {
    return { ok: false, errors: [HOUSEHOLD_OPEN_FAILED] };
  }
  throw err;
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
    return failure(err);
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

    return { ok: true, offers: persistOffers(scope, mergeOffers(readAllOffers(scope), check.offers)) };
  });
}

export async function importOffers(
  householdId: string,
  jsonText: string,
): Promise<OfferActionResult> {
  return runWithScope(householdId, (scope) => {
    const check = validateImport(jsonText);
    if (!check.ok) return { ok: false, errors: check.errors };

    return { ok: true, offers: persistOffers(scope, mergeOffers(readAllOffers(scope), check.offers)) };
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
    const remaining = readAllOffers(scope).filter((offer) => offerIdentity(offer) !== key);
    return { ok: true, offers: persistOffers(scope, remaining) };
  });
}
