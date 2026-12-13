// Offer server actions (issue #25): manual entry, JSON import and removal.
// Everything is written through withHousehold().offers into the offers
// table (no JSON serialisation, no week rows involved — weeks.offers is
// never touched by this write path). Validation reuses validateImport()
// from lib/tilbud/import, so manual entry and JSON import share one rule
// set; identity conflicts (same store + item + validity period) update the
// existing row via offers.upsert(). An OwnershipError is mapped to a
// generic message and never serialised to the client (household ids must
// not leak). `skipped` on every result comes from the import validation
// (items that did not validate), never from stored data.

'use server';

import { randomUUID } from 'node:crypto';
import { OwnershipError, getHousehold, migrate, withHousehold } from '../../lib/db';
import {
  offerFromRecord,
  validateImport,
  type ValidateImportResult,
} from '../../lib/tilbud/import';
import type { Offer } from '../../lib/tilbud/model';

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

/* `skipped`: how many input items did not validate, from validateImport()
   (0 on a successful save). */
export type OfferActionResult =
  | { ok: true; offers: Offer[]; skipped: number }
  | { ok: false; errors: string[]; skipped: number };

const HOUSEHOLD_NOT_FOUND = 'Husstanden blev ikke fundet.';
const HOUSEHOLD_OPEN_FAILED = 'Husstanden kunne ikke åbnes. Prøv igen.';
const OFFER_NOT_FOUND = 'Tilbuddet blev ikke fundet.';

type Scope = ReturnType<typeof withHousehold>;

function resolveScope(householdId: unknown): Scope | null {
  if (typeof householdId !== 'string') return null;
  const id = householdId.trim();
  if (!id) return null;
  migrate();
  if (!getHousehold(id)) return null;
  return withHousehold(id);
}

/* The list every result carries: the household's offers rows, mapped to
   the Offer shape the editor renders. */
function listOffers(scope: Scope): Offer[] {
  return scope.offers.list().map(offerFromRecord);
}

function failure(errors: string[], skipped = 0): OfferActionResult {
  return { ok: false, errors, skipped };
}

/* Validate-then-persist shared by manual entry and JSON import: nothing is
   written on a failed check; on success every row is upserted. */
function saveValidated(scope: Scope, check: ValidateImportResult): OfferActionResult {
  if (!check.ok) return failure(check.errors, check.skipped);
  for (const row of check.offers) scope.offers.upsert(row);
  return { ok: true, offers: listOffers(scope), skipped: check.skipped };
}

/* Shared action skeleton: resolve the household scope, then run the action;
   an OwnershipError anywhere inside maps to the generic failure message. */
function runWithScope(
  householdId: string,
  action: (scope: Scope) => OfferActionResult,
): OfferActionResult {
  try {
    const scope = resolveScope(householdId);
    if (!scope) return failure([HOUSEHOLD_NOT_FOUND]);
    return action(scope);
  } catch (err) {
    if (err instanceof OwnershipError) {
      return failure([HOUSEHOLD_OPEN_FAILED]);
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
      return failure(['offers[0]: tilbud mangler'], 1);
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
    return saveValidated(scope, validateImport([candidate]));
  });
}

export async function importOffers(
  householdId: string,
  jsonText: string,
): Promise<OfferActionResult> {
  return runWithScope(householdId, (scope) => saveValidated(scope, validateImport(jsonText)));
}

/* First string value among `keys` on `raw`, or '' when none is a string. */
function stringField(raw: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === 'string') return value;
  }
  return '';
}

/* Removal by identity (what the editor sends) or directly by offers-row id.
   The row is deleted from the offers table only; no week row is read or
   written. A missing offer fails without writing anything. */
export async function removeOffer(
  householdId: string,
  identity: OfferIdentityInput | string,
): Promise<OfferActionResult> {
  return runWithScope(householdId, (scope) => {
    if (typeof identity === 'string') {
      if (!scope.offers.remove(identity)) return failure([OFFER_NOT_FOUND]);
    } else {
      const raw = (identity ?? {}) as unknown as Record<string, unknown>;
      const store = stringField(raw, 'store');
      const itemKey = stringField(raw, 'itemKey', 'item_key');
      const validFrom = stringField(raw, 'validFrom', 'valid_from');
      const validTo = stringField(raw, 'validTo', 'valid_to');
      const target = scope.offers
        .list()
        .find(
          (row) =>
            row.store === store &&
            row.item_key === itemKey &&
            row.valid_from === validFrom &&
            row.valid_to === validTo,
        );
      if (!target) return failure([OFFER_NOT_FOUND]);
      scope.offers.remove(target.id);
    }
    return { ok: true, offers: listOffers(scope), skipped: 0 };
  });
}
