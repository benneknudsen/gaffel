import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  deleteOwnRecipe,
  listOwnRecipes,
  saveOwnRecipe,
  type OwnRecipeInput,
} from '../app/opskrifter/actions';
import { createHousehold, getDb, migrate, withHousehold } from '../lib/db';
import {
  allergenStatusOf,
  currentHouseholdId,
  exampleDraftLabel,
  isAllergenFree,
  isExampleDraft,
  rowToForm,
} from '../lib/opskrifter/mapping';
import { hasExampleDraft, scaleQty, synthesizeDraft } from '../lib/gaffel-recipe';

const REPO_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGINAL_CWD = process.cwd();
const tempDirs: string[] = [];

/* Isolation (#24 round 2 NOTE 4): test/db.test.ts briefly writes a broken
   migration into the shared db/migrations/ while files run in parallel.
   These tests therefore run in a temp workspace: chdir into it, with a copy
   of db/migrations/ (minus db.test.ts's transient 0002-delvis.sql) and
   GFAFFEL_DB_PATH inside the same dir, so migrate() here can never see —
   or be poisoned by — that file. No retry loop needed. */
function freshWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-opskrifter-test-'));
  tempDirs.push(dir);
  const srcDir = path.join(REPO_ROOT, 'db', 'migrations');
  const destDir = path.join(dir, 'db', 'migrations');
  fs.mkdirSync(destDir, { recursive: true });
  for (const file of fs.readdirSync(srcDir)) {
    if (!file.endsWith('.sql') || file === '0002-delvis.sql') continue;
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

function validInput(overrides: Partial<OwnRecipeInput> = {}): OwnRecipeInput {
  return {
    name: 'Min egen pastagryde',
    servings: 4,
    minutes: 30,
    ingredients: [
      { name: 'Pasta', qty: 400, unit: 'g', allergenStatus: 'fri' },
      { name: 'Tomat', qty: 500, unit: 'g', allergenStatus: 'indeholder', allergen: 'Gluten' },
      { name: 'Pastaris', qty: 100, unit: 'g' },
    ],
    steps: [
      { title: 'Kog', description: 'Kog pastaen efter pakken.' },
      { title: 'Vend', description: 'Vend pastaen i tomatsaucen og servér.' },
    ],
    ...overrides,
  };
}

describe('criterion 1: create -> save -> reread through withHousehold', () => {
  it('keeps the same name, ingredient count and step count after a reload', async () => {
    migrate();
    const household = createHousehold('Opskrift-husstanden 1');
    /* The server resolves the sole household itself — no client-sent id. */
    expect(currentHouseholdId()).toBe(household.id);

    const saved = await saveOwnRecipe(validInput());
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');

    const row = withHousehold(household.id).ownRecipes.getById(saved.recipe.id as string);
    expect(row).not.toBeNull();
    expect(row?.name).toBe('Min egen pastagryde');

    const reloaded = rowToForm(row as NonNullable<typeof row>);
    expect(reloaded.name).toBe('Min egen pastagryde');
    expect(reloaded.ingredients).toHaveLength(3);
    expect(reloaded.steps).toHaveLength(2);
    expect(reloaded.ingredients.map((i) => i.name)).toEqual(['Pasta', 'Tomat', 'Pastaris']);
    expect(reloaded.steps[0].description).toBe('Kog pastaen efter pakken.');

    const listed = await listOwnRecipes();
    expect(listed.ok).toBe(true);
    if (!listed.ok) throw new Error('expected ok');
    expect(listed.recipes).toHaveLength(1);
    expect(listed.recipes[0].name).toBe('Min egen pastagryde');
    expect(listed.recipes[0]).not.toHaveProperty('household_id');
  });
});

describe('criterion 2: editing preserves id, updates fields, no duplicate', () => {
  it('keeps the same id and source_id stays null after an edit', async () => {
    migrate();
    const household = createHousehold('Opskrift-husstanden 2');

    const created = await saveOwnRecipe(validInput());
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error('expected ok');
    const createdId = created.recipe.id;
    expect(createdId).toBeTruthy();

    const edited = await saveOwnRecipe(
      validInput({
        id: createdId,
        name: 'Pastagryde på ny måde',
        servings: 6,
        steps: [{ title: 'Alt i én gryde', description: 'Det hele simrer sammen i én gryde.' }],
      }),
    );
    expect(edited.ok).toBe(true);
    if (!edited.ok) throw new Error('expected ok');
    expect(edited.recipe.id).toBe(createdId);
    expect(edited.recipe.name).toBe('Pastagryde på ny måde');
    expect(edited.recipe.servings).toBe(6);

    const rows = withHousehold(household.id).ownRecipes.list();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(createdId);
    expect(rows[0].source_id).toBeNull();
    expect(rows[0].name).toBe('Pastagryde på ny måde');

    const reloaded = rowToForm(rows[0]);
    expect(reloaded.steps).toHaveLength(1);
    expect(reloaded.steps[0].title).toBe('Alt i én gryde');
  });
});

describe('round-2 BLOCKER: editing an imported recipe preserves imported fields', () => {
  it('a name-only edit through saveOwnRecipe keeps base_json extras, offers, source_id, created_at and ingredient prices', async () => {
    migrate();
    const household = createHousehold('Import-husstanden');
    const scope = withHousehold(household.id);

    /* A browser-imported row (#22 shape) with fields the editor form does
       not know: extra price keys inside base_json, offers, source_id and
       per-ingredient prices. */
    const imported = scope.ownRecipes.create({
      name: 'Importeret pastaret',
      source_id: 'gaffel-egne-reter:e-123',
      servings: 4,
      minutes: 25,
      cat: 'Pasta',
      protein: 'Kylling',
      cuisine: 'Italiensk',
      difficulty: 'Let',
      season: JSON.stringify(['sommer']),
      kid: 'ja',
      offers: JSON.stringify(['tilbud-1', 'tilbud-2']),
      base_json: JSON.stringify({
        lidl: 41.5,
        rema: 44,
        kombi: 39.25,
        netto: 38,
        note: 'browser-import',
        steps: [{ t: 'Kog', d: 'Kog pastaen.', timerSec: 120 }],
      }),
      ingredients_json: JSON.stringify([
        { name: 'Pasta', qty: '400 g', lidl: 12.5, rema: 14 },
        { name: 'Tomat', qty: '500 g', lidl: 9, rema: 10 },
      ]),
    });
    const form = rowToForm(imported);

    const edited = await saveOwnRecipe({
      id: imported.id,
      name: 'Importeret pastaret (redigeret)',
      servings: form.servings,
      minutes: form.minutes,
      ingredients: form.ingredients.map((i) => ({
        name: i.name,
        qty: i.qty,
        unit: i.unit,
        allergenStatus: i.allergenStatus,
        allergen: i.allergen,
        lidl: i.lidl,
        rema: i.rema,
      })),
      steps: form.steps,
    });
    expect(edited.ok).toBe(true);
    if (!edited.ok) throw new Error('expected ok');

    const after = scope.ownRecipes.getById(imported.id);
    expect(after).not.toBeNull();
    expect(after?.name).toBe('Importeret pastaret (redigeret)');
    expect(after?.source_id).toBe('gaffel-egne-reter:e-123');
    expect(after?.offers).toBe(imported.offers);
    expect(after?.created_at).toBe(imported.created_at);
    expect(after?.cat).toBe('Pasta');
    expect(after?.protein).toBe('Kylling');
    expect(after?.season).toBe(imported.season);

    /* base_json was not rewritten at all (steps unchanged): every key,
       including unknown extras and the step's timerSec, still stands. */
    expect(JSON.parse(after?.base_json as string)).toEqual({
      lidl: 41.5,
      rema: 44,
      kombi: 39.25,
      netto: 38,
      note: 'browser-import',
      steps: [{ t: 'Kog', d: 'Kog pastaen.', timerSec: 120 }],
    });

    /* Imported per-ingredient prices survived the edit too. */
    const afterForm = rowToForm(after as NonNullable<typeof after>);
    expect(afterForm.ingredients.map((i) => [i.lidl, i.rema])).toEqual([
      [12.5, 14],
      [9, 10],
    ]);

    /* Even editing the steps themselves must preserve the other keys. */
    const stepEdited = await saveOwnRecipe({
      id: imported.id,
      name: afterForm.name,
      servings: afterForm.servings,
      minutes: afterForm.minutes,
      ingredients: afterForm.ingredients.map((i) => ({
        name: i.name,
        qty: i.qty,
        unit: i.unit,
        allergenStatus: i.allergenStatus,
        allergen: i.allergen,
        lidl: i.lidl,
        rema: i.rema,
      })),
      steps: [{ title: 'Kog', description: 'Kog pastaen i rigeligt vand.' }],
    });
    expect(stepEdited.ok).toBe(true);
    if (!stepEdited.ok) throw new Error('expected ok');

    const afterSteps = scope.ownRecipes.getById(imported.id);
    const baseAfterSteps = JSON.parse(afterSteps?.base_json as string);
    expect(baseAfterSteps.lidl).toBe(41.5);
    expect(baseAfterSteps.rema).toBe(44);
    expect(baseAfterSteps.kombi).toBe(39.25);
    expect(baseAfterSteps.netto).toBe(38);
    expect(baseAfterSteps.note).toBe('browser-import');
    expect(baseAfterSteps.steps).toEqual([
      { t: 'Kog', d: 'Kog pastaen i rigeligt vand.', timerSec: 0 },
    ]);
    expect(afterSteps?.source_id).toBe(imported.source_id);
    expect(afterSteps?.offers).toBe(imported.offers);
    expect(afterSteps?.created_at).toBe(imported.created_at);
  });
});

describe('criterion 3: portion scaling reads servings from the saved recipe', () => {
  it('scaleQty(100, g, 6, 4) is 150, driven by the stored servings', async () => {
    migrate();
    expect(scaleQty(100, 'g', 6, 4)).toBe(150);

    const household = createHousehold('Opskrift-husstanden 3');
    const saved = await saveOwnRecipe(validInput({ servings: 4 }));
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');

    const row = withHousehold(household.id).ownRecipes.getById(saved.recipe.id as string);
    const form = rowToForm(row as NonNullable<typeof row>);
    expect(form.servings).toBe(4);
    expect(scaleQty(100, 'g', 6, form.servings)).toBe(150);

    /* Same input against a recipe stored with 2 servings scales differently,
       proving the stored value — not a constant — drives the result. */
    const small = await saveOwnRecipe(
      validInput({ name: 'Lille ret', servings: 2 }),
    );
    expect(small.ok).toBe(true);
    if (!small.ok) throw new Error('expected ok');
    const smallForm = rowToForm(
      withHousehold(household.id).ownRecipes.getById(small.recipe.id as string) as NonNullable<
        ReturnType<ReturnType<typeof withHousehold>['ownRecipes']['getById']>
      >,
    );
    expect(smallForm.servings).toBe(2);
    expect(scaleQty(100, 'g', 6, smallForm.servings)).toBe(300);
    expect(scaleQty(100, 'g', 6, smallForm.servings)).not.toBe(
      scaleQty(100, 'g', 6, form.servings),
    );
  });
});

describe('criterion 4: allergen status is three-valued, ukendt is not fri', () => {
  it('an ingredient without a stated status is ukendt and never answers as fri', async () => {
    migrate();
    const household = createHousehold('Opskrift-husstanden 4');

    const saved = await saveOwnRecipe(validInput());
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');

    const row = withHousehold(household.id).ownRecipes.getById(saved.recipe.id as string);
    const form = rowToForm(row as NonNullable<typeof row>);
    const [pasta, tomat, pastaris] = form.ingredients;

    expect(pasta.allergenStatus).toBe('fri');
    expect(isAllergenFree(pasta)).toBe(true);

    expect(tomat.allergenStatus).toBe('indeholder');
    expect(isAllergenFree(tomat)).toBe(false);

    /* No status was given for Pastaris: ukendt, and not free. */
    expect(pastaris.allergenStatus).toBe('ukendt');
    expect(isAllergenFree(pastaris)).toBe(false);
    expect(allergenStatusOf(pastaris)).not.toBe(allergenStatusOf(pasta));
    expect(allergenStatusOf({})).toBe('ukendt');
    expect(allergenStatusOf(null)).toBe('ukendt');
    expect(isAllergenFree({})).toBe(false);
  });

  it('a browser-imported ingredient without allergen status parses to ukendt, not fri', async () => {
    migrate();
    const household = createHousehold('Opskrift-husstanden 4b');
    const scope = withHousehold(household.id);

    /* The exact shape #22 stores from gaffel-egne-reter (no allergen field). */
    const row = scope.ownRecipes.create({
      name: 'Importeret ret',
      source_id: 'gaffel-egne-reter:e-123',
      servings: 4,
      ingredients_json: JSON.stringify([{ name: 'Ris', qty: '300 g', lidl: 5, rema: 6 }]),
      base_json: JSON.stringify({ lidl: 10, rema: 12, kombi: 9 }),
    });

    const form = rowToForm(row);
    expect(form.ingredients).toHaveLength(1);
    expect(form.ingredients[0].name).toBe('Ris');
    expect(form.ingredients[0].qty).toBe(300);
    expect(form.ingredients[0].unit).toBe('g');
    expect(form.ingredients[0].allergenStatus).toBe('ukendt');
    expect(isAllergenFree(form.ingredients[0])).toBe(false);
    expect(form.steps).toEqual([]);
  });
});

describe('criterion 5: example drafts are never presented as saved recipes', () => {
  it('isExampleDraft is true for example ids and false for a user-created recipe', async () => {
    migrate();

    expect(isExampleDraft('r-kartoffelsuppe')).toBe(true);
    expect(isExampleDraft('r-salsicciapasta')).toBe(true);
    expect(isExampleDraft('r-linsecurry')).toBe(true);
    expect(hasExampleDraft('r-kartoffelsuppe')).toBe(true);

    const household = createHousehold('Opskrift-husstanden 5');
    const saved = await saveOwnRecipe(validInput());
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');

    expect(isExampleDraft(saved.recipe.id)).toBe(false);
    expect(isExampleDraft(saved.recipe.sourceId)).toBe(false);
    expect(isExampleDraft('00000000-0000-0000-0000-000000000000')).toBe(false);
    expect(isExampleDraft(null)).toBe(false);
    expect(isExampleDraft(undefined)).toBe(false);
    expect(isExampleDraft('')).toBe(false);

    expect(exampleDraftLabel()).toContain('Eksempel');
    expect(exampleDraftLabel()).toContain('ikke en færdig opskrift');
  });

  it('synthesizeDraft semantics are unchanged: foundation dishes still get a clearly synthetic draft', async () => {
    migrate();

    /* A non-example foundation recipe (r-tomatasuppe has no EXAMPLE_DRAFTS entry). */
    expect(hasExampleDraft('r-tomatasuppe')).toBe(false);
    const draft = synthesizeDraft('r-tomatasuppe', {});
    expect(draft).not.toBeNull();
    expect(draft?.ingredients.length).toBeGreaterThan(0);
    expect(draft?.steps.length).toBeGreaterThan(0);

    /* Example drafts still resolve through recipeDraft/synthesizeDraft as before. */
    const example = synthesizeDraft('r-kartoffelsuppe', {});
    expect(example).not.toBeNull();
    expect(isExampleDraft('r-kartoffelsuppe')).toBe(true);
  });
});

describe('criterion 6: invalid input returns fieldErrors and writes nothing', () => {
  it('empty name returns fieldErrors.name and writes nothing', async () => {
    migrate();
    const household = createHousehold('Opskrift-husstanden 6a');

    const result = await saveOwnRecipe(validInput({ name: '   ' }));
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.fieldErrors.name).toBeTruthy();
    expect(withHousehold(household.id).ownRecipes.list()).toEqual([]);
  });

  it('0 servings returns fieldErrors.servings and writes nothing', async () => {
    migrate();
    const household = createHousehold('Opskrift-husstanden 6b');

    const result = await saveOwnRecipe(validInput({ servings: 0 }));
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.fieldErrors.servings).toBeTruthy();
    expect(withHousehold(household.id).ownRecipes.list()).toEqual([]);
  });

  it('an ingredient without a name returns fieldErrors.ingredients and writes nothing', async () => {
    migrate();
    const household = createHousehold('Opskrift-husstanden 6c');

    const result = await saveOwnRecipe(
      validInput({
        ingredients: [
          { name: 'Pasta', qty: 400, unit: 'g', allergenStatus: 'fri' },
          { name: '', qty: 100, unit: 'g' },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected failure');
    expect(result.fieldErrors.ingredients).toBeTruthy();
    expect(withHousehold(household.id).ownRecipes.list()).toEqual([]);
  });
});

describe('criterion 7: household isolation', () => {
  it("server-resolved household: another household's recipe is invisible and untouchable", async () => {
    migrate();
    /* A is created first, so it is the sole household the server actions
       resolve (currentHouseholdId) — the client sends no household id. */
    const a = createHousehold('Opskrift-husstand A');
    const b = createHousehold('Opskrift-husstand B');
    expect(currentHouseholdId()).toBe(a.id);

    const saved = await saveOwnRecipe(validInput());
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');
    const recipeId = saved.recipe.id as string;

    /* Written straight into B's scope, bypassing the actions. */
    const bRecipe = withHousehold(b.id).ownRecipes.create({
      name: 'B-ret',
      source_id: 'r-b',
    });

    const listed = await listOwnRecipes();
    expect(listed.ok).toBe(true);
    if (!listed.ok) throw new Error('expected ok');
    expect(listed.recipes.map((r) => r.id)).toEqual([recipeId]);
    expect(withHousehold(b.id).ownRecipes.list()).toHaveLength(1);

    /* The actions' scope (A) cannot update or delete B's recipe, and the
       errors leak no household ids. */
    const bEdit = await saveOwnRecipe(validInput({ id: bRecipe.id, name: 'Stjålet ret' }));
    expect(bEdit.ok).toBe(false);
    if (!bEdit.ok) {
      const text = Object.values(bEdit.fieldErrors).join(' ');
      expect(text).not.toContain(a.id);
      expect(text).not.toContain(b.id);
      expect(text).not.toContain('belongs to household');
    }

    const bDelete = await deleteOwnRecipe(bRecipe.id);
    expect(bDelete.ok).toBe(false);
    if (!bDelete.ok) {
      const text = Object.values(bDelete.fieldErrors).join(' ');
      expect(text).not.toContain(a.id);
      expect(text).not.toContain(b.id);
    }

    /* Both recipes are untouched in their own households. */
    const stillThere = withHousehold(a.id).ownRecipes.getById(recipeId);
    expect(stillThere?.name).toBe('Min egen pastagryde');
    expect(withHousehold(b.id).ownRecipes.getById(bRecipe.id)?.name).toBe('B-ret');
  });
});

describe('delete and unknown household', () => {
  it('deleteOwnRecipe removes the saved recipe', async () => {
    migrate();
    const household = createHousehold('Opskrift-husstanden 8');

    const saved = await saveOwnRecipe(validInput());
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');

    const removed = await deleteOwnRecipe(saved.recipe.id as string);
    expect(removed.ok).toBe(true);
    expect(withHousehold(household.id).ownRecipes.list()).toEqual([]);
  });

  it('with no household at all, actions fail generically and write nothing', async () => {
    migrate();
    expect(currentHouseholdId()).toBeNull();

    const saved = await saveOwnRecipe(validInput());
    expect(saved.ok).toBe(false);
    if (!saved.ok) expect(saved.fieldErrors.household).toBeTruthy();

    const listed = await listOwnRecipes();
    expect(listed.ok).toBe(false);
    if (!listed.ok) expect(listed.fieldErrors.household).toBeTruthy();

    const removed = await deleteOwnRecipe('findes-ikke');
    expect(removed.ok).toBe(false);
    if (!removed.ok) expect(removed.fieldErrors.household).toBeTruthy();
  });
});
