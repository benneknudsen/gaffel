import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveSetup, type SetupInput } from '../app/setup/actions';
import { getDb, listHouseholds, migrate, withHousehold } from '../lib/db';
import { isValidPostnummer, validateZip } from '../lib/gaffel-weekflow';

const REPO_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGINAL_CWD = process.cwd();
const tempDirs: string[] = [];

/* Isolation (#24 round 3 NOTE, same pattern as test/opskrifter.test.ts):
   run in a temp workspace — chdir into it, with a copy of db/migrations/
   and GFAFFEL_DB_PATH inside the same dir — so migrate() here never reads
   the shared db/migrations/ while other test files run in parallel.
   No retry loop needed. */
function freshWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-setup-test-'));
  tempDirs.push(dir);
  const srcDir = path.join(REPO_ROOT, 'db', 'migrations');
  const destDir = path.join(dir, 'db', 'migrations');
  fs.mkdirSync(destDir, { recursive: true });
  for (const file of fs.readdirSync(srcDir)) {
    if (!file.endsWith('.sql')) continue;
    fs.copyFileSync(path.join(srcDir, file), path.join(destDir, file));
  }
  return dir;
}

beforeEach(() => {
  const dir = freshWorkspace();
  process.chdir(dir);
  process.env.GFAFFEL_DB_PATH = path.join(dir, 'test.db');
});

afterEach(() => {
  try {
    const db = getDb();
    if (db.$client.open) db.close();
  } catch {
    // No connection was opened in this test.
  }
  process.chdir(ORIGINAL_CWD);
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
    await migrate();

    const noKids = await saveSetup(validInput({ kids: 0 }));
    expect(noKids.ok).toBe(true);
    if (!noKids.ok) throw new Error('expected ok');
    expect(noKids.setup.kids).toBe(0);
    expect(noKids.household.setup.kids).toBe(0);

    const fourKids = await saveSetup(
      validInput({ kids: 4, zip: '8000', shops: ['Lidl Silkeborg', 'REMA 1000'] }),
    );
    expect(fourKids.ok).toBe(true);
    if (!fourKids.ok) throw new Error('expected ok');
    expect(fourKids.setup.kids).toBe(4);
    expect(withHousehold(fourKids.household.id).setups.get()?.kids).toBe(4);
  });

  it('criterion 3: invalid postal code returns fieldErrors.postnummer and writes nothing', async () => {
    await migrate();
    const before = listHouseholds();

    const result = await saveSetup(validInput({ zip: '860' }));
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.fieldErrors.postnummer).toBeTruthy();

    expect(listHouseholds()).toEqual(before);
  });

  it('criterion 4: editing an existing household keeps its id and updates fields (no duplicate)', async () => {
    await migrate();

    const first = await saveSetup(validInput({ householdName: 'Redigeringstest husstand', zip: '2100', kids: 1 }));
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error('expected ok');
    const countAfterFirst = listHouseholds().length;

    const second = await saveSetup(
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
    await migrate();

    const saved = await saveSetup(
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
    await migrate();

    /* lib/db's contract rejects empty names in createHousehold/ensureHousehold,
       so saveSetup supplies the neutral default itself (see actions.ts). */
    const result = await saveSetup(validInput());
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');

    expect(result.household.name).toMatch(/^Husstand /);
    expect(result.household.name).not.toBe('Demo');
    expect(result.household.name).not.toContain('Demo');
    expect(result.household.name).not.toContain('Sommer');
    expect(result.household.name).not.toContain('Nanna');
  });

  it('rejects out-of-range adults/kids, no shops and unknown allergens without writing', async () => {
    await migrate();

    const badAdults = await saveSetup(validInput({ adults: 0 }));
    expect(badAdults.ok).toBe(false);
    if (!badAdults.ok) expect(badAdults.fieldErrors.adults).toBeTruthy();

    const badKids = await saveSetup(validInput({ kids: 7 }));
    expect(badKids.ok).toBe(false);
    if (!badKids.ok) expect(badKids.fieldErrors.kids).toBeTruthy();

    const noShops = await saveSetup(validInput({ shops: [] }));
    expect(noShops.ok).toBe(false);
    if (!noShops.ok) expect(noShops.fieldErrors.shops).toBeTruthy();

    const badAllergen = await saveSetup(validInput({ allergens: ['Ukendt'] }));
    expect(badAllergen.ok).toBe(false);
    if (!badAllergen.ok) expect(badAllergen.fieldErrors.allergens).toBeTruthy();

    expect(listHouseholds()).toHaveLength(0);
  });

  it('unknown householdId fails generically and writes nothing', async () => {
    await migrate();

    const result = await saveSetup(validInput({ householdId: 'findes-ikke' }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors.household).toBeTruthy();
    expect(listHouseholds()).toHaveLength(0);
  });

  it('accepts the postnummer alias for the postal code field', async () => {
    await migrate();

    const result = await saveSetup({ adults: 2, kids: 0, postnummer: '5000', shops: ['REMA 1000'] });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.setup.zip).toBe('5000');
  });
});
