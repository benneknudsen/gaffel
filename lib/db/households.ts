// Household root records (issue #21). Households are the one unscoped table:
// they have no household_id of their own. Everything else goes through
// withHousehold() in scope.ts.

import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDb } from './client';
import { households, type Household } from './schema';

function normalizeName(name: string): string {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new TypeError('Household name must be a non-empty string');
  }
  return name.trim();
}

export function createHousehold(name: string): Household {
  const row: Household = {
    id: randomUUID(),
    name: normalizeName(name),
    created_at: new Date().toISOString(),
  };
  getDb().insert(households).values(row).run();
  return row;
}

// Find-or-create by (unique, trimmed) name: re-running #22's import with the
// same household name returns the existing household instead of a duplicate.
export function ensureHousehold(name: string): Household {
  const trimmed = normalizeName(name);
  const existing = getDb()
    .select()
    .from(households)
    .where(eq(households.name, trimmed))
    .get();
  if (existing) return existing;
  return createHousehold(trimmed);
}

export function getHousehold(id: string): Household | null {
  const row = getDb().select().from(households).where(eq(households.id, id)).get();
  return row ?? null;
}

export function listHouseholds(): Household[] {
  return getDb().select().from(households).all();
}
