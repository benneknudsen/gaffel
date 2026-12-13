// Server action for browser-state import (issue #22).
// The browser snapshot stays the client's copy (it is never deleted or
// changed here); writing happens only through withHousehold(). An
// OwnershipError from lib/db carries household UUIDs, so it is mapped to
// a generic error and never serialized to the client.

'use server';

import { OwnershipError, getHousehold, migrate, withHousehold } from '@/lib/db';
import { commit, type CommitResult } from '@/lib/import/browserstate';

const HOUSEHOLD_NOT_FOUND = 'Husstanden blev ikke fundet.';
const IMPORT_FAILED = 'Importen kunne ikke gennemføres.';

export async function importBrowserState(
  householdId: string,
  snapshot: Record<string, string>,
): Promise<CommitResult> {
  try {
    if (typeof householdId !== 'string' || householdId.trim() === '') {
      throw new Error(HOUSEHOLD_NOT_FOUND);
    }
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
      throw new Error(IMPORT_FAILED);
    }
    migrate();
    if (!getHousehold(householdId)) {
      throw new Error(HOUSEHOLD_NOT_FOUND);
    }
    return commit(withHousehold(householdId), snapshot);
  } catch (err) {
    if (err instanceof OwnershipError) {
      // Generic 403-style mapping: no ids, no ownership details.
      throw new Error(HOUSEHOLD_NOT_FOUND);
    }
    if (
      err instanceof Error &&
      (err.message === HOUSEHOLD_NOT_FOUND || err.message === IMPORT_FAILED)
    ) {
      throw err;
    }
    throw new Error('Importen kunne ikke gennemføres. Prøv igen om lidt.');
  }
}
