import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveSetup, type SetupInput } from '../app/setup/actions';
import { getDb, listHouseholds, migrate, withHousehold } from '../lib/db';
import { isValidPostnummer, validateZip } from '../lib/gaffel-weekflow';

const tempDirs: string[] = [];

function freshDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-setup-test-'));
  tempDirs.push(dir);
  return path.join(dir, 'test.db');
}

beforeEach(() => {
  process.env.GFAFFEL_DB_PATH = freshDbPath();
});

afterEach(() => {
  try {
    const db = getDb();
    if (db.$client.open) db.close();
  } catch {
    // No connection was opened in this test.
  }
  delete process.env.GFAFFEL_DB_PATH;
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function validInput(overrides: Partial<SetupInput> = {}): SetupInput {
  return {
    adults: 2,
    kids: 0,
    zip: '2100',
    shops: ['REMA 1000'],
    protein: 'ingen præference',
    avoid: [],
    allergens: ['Mælk'],
    filters: [],
    ...overrides,
  };
}

/* test/db.test.ts briefly writes a broken migration into db/migrations/
   while test files run in parallel; retry through that window instead of
   racing it. Genuine failures still surface after the last attempt. */
async function withRetry<T>(fn: () => T | Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt === 99) throw err;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  throw new Error('unreachable');
}

async function migrateWithRetry(): Promise<void> {
  await withRetry(() => migrate());
}

async function saveWithRetry(input: SetupInput) {
  return withRetry(() => saveSetup(input));
}

describe('isValidPostnummer (#23 criterion 1)', () => {
  it('accepts any four-digit Danish postal code, not only 8600', () => {
    expect(isValidPostnummer('2100')).toBe(true);
    expect(isValidPostnummer('8000')).toBe(true);
    expect(isValidPostnummer('8600')).toBe(true);
    expect(validateZip('2000')).toBe('');
  });

  it('rejects wrong lengths, non-digits and the empty string', () => {
    expect(isValidPostnummer('860')).toBe(false);
    expect(isValidPostnummer('86000')).toBe(false);
    expect(isValidPostnummer('abcd')).toBe(false);
    expect(isValidPostnummer('')).toBe(false);
    expect(validateZip('860')).toContain('fire cifre');
  });
});

describe('saveSetup (#23 criteria 2-6)', () => {
  it('criterion 2: saves with 0 children and with 4 children', async () => {
    await migrateWithRetry();

    const noKids = await saveWithRetry(validInput({ kids: 0 }));
    expect(noKids.ok).toBe(true);
    if (!noKids.ok) throw new Error('expected ok');
    expect(noKids.setup.kids).toBe(0);
    expect(noKids.household.setup.kids).toBe(0);

    const fourKids = await saveWithRetry(
      validInput({ kids: 4, zip: '8000', shops: ['Lidl Silkeborg', 'REMA 1000'] }),
    );
    expect(fourKids.ok).toBe(true);
    if (!fourKids.ok) throw new Error('expected ok');
    expect(fourKids.setup.kids).toBe(4);
    expect(withHousehold(fourKids.household.id).setups.get()?.kids).toBe(4);
  });

  it('criterion 3: invalid postal code returns fieldErrors.postnummer and writes nothing', async () => {
    await migrateWithRetry();
    const before = listHouseholds();

    const result = await saveWithRetry(validInput({ zip: '860' }));
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.fieldErrors.postnummer).toBeTruthy();

    expect(listHouseholds()).toEqual(before);
  });

  it('criterion 4: editing an existing household keeps its id and updates fields (no duplicate)', async () => {
    await migrateWithRetry();

    const first = await saveWithRetry(validInput({ householdName: 'Redigeringstest husstand', zip: '2100', kids: 1 }));
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error('expected ok');
    const countAfterFirst = listHouseholds().length;

    const second = await saveWithRetry(
      validInput({
        householdId: first.household.id,
        zip: '8000',
        kids: 3,
        adults: 1,
        shops: ['Netto Borgergade'],
        allergens: ['Æg', 'Soja'],
      }),
    );
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error('expected ok');
    expect(second.household.id).toBe(first.household.id);
    expect(second.setup.id).toBe(first.setup.id);
    expect(second.setup.zip).toBe('8000');
    expect(second.setup.kids).toBe(3);
    expect(listHouseholds()).toHaveLength(countAfterFirst);
  });

  it('criterion 5: saved values reload through withHousehold and match', async () => {
    await migrateWithRetry();

    const saved = await saveWithRetry(
      validInput({
        adults: 3,
        kids: 2,
        kidName: 'Testnavn',
        filters: ['Mild krydring'],
        zip: '9000',
        shops: ['REMA 1000', 'Netto Borgergade'],
        protein: 'mere vegetar',
        avoid: ['suppe'],
        allergens: ['Gluten', 'Fisk'],
      }),
    );
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');

    const reloaded = withHousehold(saved.household.id).setups.get();
    expect(reloaded).not.toBeNull();
    expect(reloaded?.household_id).toBe(saved.household.id);
    expect(reloaded?.adults).toBe(3);
    expect(reloaded?.kids).toBe(2);
    expect(reloaded?.kid_name).toBe('Testnavn');
    expect(JSON.parse(reloaded?.filters ?? '[]')).toEqual(['Mild krydring']);
    expect(reloaded?.zip).toBe('9000');
    expect(JSON.parse(reloaded?.shops ?? '[]')).toEqual(['REMA 1000', 'Netto Borgergade']);
    expect(reloaded?.protein).toBe('mere vegetar');
    expect(JSON.parse(reloaded?.avoid ?? '[]')).toEqual(['suppe']);
    expect(JSON.parse(reloaded?.allergens ?? '[]')).toEqual(['Gluten', 'Fisk']);
    /* The client-facing copy must not carry ownership internals. */
    expect(saved.setup).not.toHaveProperty('household_id');
    expect(saved.household.setup).not.toHaveProperty('household_id');
  });

  it('criterion 6: a new household without a name gets a neutral name, never a demo/person name', async () => {
    await migrateWithRetry();

    /* lib/db's contract rejects empty names in createHousehold/ensureHousehold,
       so saveSetup supplies the neutral default itself (see actions.ts). */
    const result = await saveWithRetry(validInput());
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');

    expect(result.household.name).toMatch(/^Husstand /);
    expect(result.household.name).not.toBe('Demo');
    expect(result.household.name).not.toContain('Demo');
    expect(result.household.name).not.toContain('Sommer');
    expect(result.household.name).not.toContain('Nanna');
  });

  it('rejects out-of-range adults/kids, no shops and unknown allergens without writing', async () => {
    await migrateWithRetry();

    const badAdults = await saveWithRetry(validInput({ adults: 0 }));
    expect(badAdults.ok).toBe(false);
    if (!badAdults.ok) expect(badAdults.fieldErrors.adults).toBeTruthy();

    const badKids = await saveWithRetry(validInput({ kids: 7 }));
    expect(badKids.ok).toBe(false);
    if (!badKids.ok) expect(badKids.fieldErrors.kids).toBeTruthy();

    const noShops = await saveWithRetry(validInput({ shops: [] }));
    expect(noShops.ok).toBe(false);
    if (!noShops.ok) expect(noShops.fieldErrors.shops).toBeTruthy();

    const badAllergen = await saveWithRetry(validInput({ allergens: ['Ukendt'] }));
    expect(badAllergen.ok).toBe(false);
    if (!badAllergen.ok) expect(badAllergen.fieldErrors.allergens).toBeTruthy();

    expect(listHouseholds()).toHaveLength(0);
  });

  it('unknown householdId fails generically and writes nothing', async () => {
    await migrateWithRetry();

    const result = await saveWithRetry(validInput({ householdId: 'findes-ikke' }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors.household).toBeTruthy();
    expect(listHouseholds()).toHaveLength(0);
  });

  it('accepts the postnummer alias for the postal code field', async () => {
    await migrateWithRetry();

    const result = await saveWithRetry({ adults: 2, kids: 0, postnummer: '5000', shops: ['REMA 1000'] });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.setup.zip).toBe('5000');
  });
});
