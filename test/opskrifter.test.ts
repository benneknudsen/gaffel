import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  chooseRecipeForDay,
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
import { isoWeekAndYear } from '../lib/import/browserstate';

const REPO_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGINAL_CWD = process.cwd();
const tempDirs: string[] = [];

/* Isolation (#24 round 2 NOTE 4): these tests run in a temp workspace:
   chdir into it, with a copy of db/migrations/ and GFAFFEL_DB_PATH inside
   the same dir, so migrate() here never reads the shared db/migrations/
   while other test files run in parallel. (db.test.ts writes its failing
   migration only into its own temp copy since #44, so no file needs
   excluding here.) */
function freshWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-opskrifter-test-'));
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
        steps: [{ t: 'Kog', d: 'Kog pastaen.', timerSec: 120, extraNote: 'bevar mig' }],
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
        sid: i.sid,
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
      steps: [{ t: 'Kog', d: 'Kog pastaen.', timerSec: 120, extraNote: 'bevar mig' }],
    });

    /* Imported per-ingredient prices survived the edit too. */
    const afterForm = rowToForm(after as NonNullable<typeof after>);
    expect(afterForm.ingredients.map((i) => [i.lidl, i.rema])).toEqual([
      [12.5, 14],
      [9, 10],
    ]);

    /* Even editing the steps themselves must preserve the other keys.
       Round 4: renaming the step (new title + description, sid carried,
       no timerSec in the input) merges on sid — the stored timerSec 120
       and the unknown extraNote key survive; they are not reset to 0,
       and the read-time sid is now persisted in base_json. */
    const stepEditedInput: OwnRecipeInput = {
      id: imported.id,
      name: afterForm.name,
      servings: afterForm.servings,
      minutes: afterForm.minutes,
      ingredients: afterForm.ingredients.map((i) => ({
        sid: i.sid,
        name: i.name,
        qty: i.qty,
        unit: i.unit,
        allergenStatus: i.allergenStatus,
        allergen: i.allergen,
        lidl: i.lidl,
        rema: i.rema,
      })),
      steps: [
        {
          sid: afterForm.steps[0].sid,
          title: 'Kog pastaen',
          description: 'Kog pastaen i rigeligt vand.',
        },
      ],
    };
    const stepEdited = await saveOwnRecipe(stepEditedInput);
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
      {
        sid: afterForm.steps[0].sid,
        t: 'Kog pastaen',
        d: 'Kog pastaen i rigeligt vand.',
        timerSec: 120,
        extraNote: 'bevar mig',
      },
    ]);
    /* The domain form carries the preserved timer too. */
    expect(rowToForm(afterSteps as NonNullable<typeof afterSteps>).steps[0].timerSec).toBe(120);
    expect(afterSteps?.source_id).toBe(imported.source_id);
    expect(afterSteps?.offers).toBe(imported.offers);
    expect(afterSteps?.created_at).toBe(imported.created_at);

    /* Merge semantics: a step appended in the form is new and gets the
       default timerSec 0, while the existing step keeps 120; deleting the
       appended step again removes it without touching the first. */
    const formBeforeAppend = rowToForm(afterSteps as NonNullable<typeof afterSteps>);
    const appended = await saveOwnRecipe({
      ...stepEditedInput,
      steps: [...formBeforeAppend.steps, { title: 'Servér', description: 'Servér straks.' }],
    });
    expect(appended.ok).toBe(true);
    if (!appended.ok) throw new Error('expected ok');

    const afterAppend = scope.ownRecipes.getById(imported.id);
    const baseAfterAppend = JSON.parse(afterAppend?.base_json as string);
    expect(baseAfterAppend.steps).toHaveLength(2);
    expect(baseAfterAppend.steps[0]).toEqual({
      sid: formBeforeAppend.steps[0].sid,
      t: 'Kog pastaen',
      d: 'Kog pastaen i rigeligt vand.',
      timerSec: 120,
      extraNote: 'bevar mig',
    });
    /* The appended step is new: default timer, and it received a fresh sid
       at write time (its value is generated, so only its presence is
       asserted, not the exact string). */
    expect(baseAfterAppend.steps[1]).toMatchObject({
      t: 'Servér',
      d: 'Servér straks.',
      timerSec: 0,
    });
    expect(typeof baseAfterAppend.steps[1].sid).toBe('string');
    expect(baseAfterAppend.steps[1].sid).toBeTruthy();
    expect(baseAfterAppend.steps[1].sid).not.toBe(baseAfterAppend.steps[0].sid);

    const formBeforeDelete = rowToForm(afterAppend as NonNullable<typeof afterAppend>);
    const deletedStep = await saveOwnRecipe({
      ...stepEditedInput,
      steps: formBeforeDelete.steps.slice(0, 1),
    });
    expect(deletedStep.ok).toBe(true);
    if (!deletedStep.ok) throw new Error('expected ok');

    const afterDelete = scope.ownRecipes.getById(imported.id);
    const baseAfterDelete = JSON.parse(afterDelete?.base_json as string);
    expect(baseAfterDelete.steps).toEqual([
      {
        sid: formBeforeDelete.steps[0].sid,
        t: 'Kog pastaen',
        d: 'Kog pastaen i rigeligt vand.',
        timerSec: 120,
        extraNote: 'bevar mig',
      },
    ]);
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

describe('round-3 BLOCKER 2: chooseRecipeForDay writes the week row', () => {
  it('writes a dish week_item for the chosen day and reads it back through withHousehold', async () => {
    migrate();
    const household = createHousehold('Opskrift-husstanden 9');
    const scope = withHousehold(household.id);

    const saved = await saveOwnRecipe(validInput());
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');
    const recipeId = saved.recipe.id as string;

    const other = await saveOwnRecipe(validInput({ name: 'Anden ret' }));
    expect(other.ok).toBe(true);
    if (!other.ok) throw new Error('expected ok');
    const otherId = other.recipe.id as string;

    /* The actual choice: call the server action itself, then prove the
       row exists by reading it again through withHousehold — the return
       value (and any redirect in the page wrapper) is not the evidence. */
    const chosen = await chooseRecipeForDay(recipeId, 'man');
    expect(chosen.ok).toBe(true);
    if (!chosen.ok) throw new Error('expected ok');
    expect(chosen.weekItem).toMatchObject({
      dayKey: 'man',
      slot: 1,
      recipeId,
      recipeName: 'Min egen pastagryde',
    });
    expect(chosen.weekItem).not.toHaveProperty('household_id');

    const weeks = scope.weeks.list();
    expect(weeks).toHaveLength(1);
    expect(chosen.weekItem.weekId).toBe(weeks[0].id);

    const items = scope.weekItems.list(weeks[0].id);
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('dish');
    expect(items[0].slot).toBe(1);
    expect(items[0].day_key).toBe('man');
    expect(items[0].recipe_id).toBe(recipeId);
    expect(JSON.parse(items[0].payload)).toEqual({
      name: 'Min egen pastagryde',
      recipeId,
    });

    /* Choosing another recipe for the same day updates the same row. */
    const replaced = await chooseRecipeForDay(otherId, 'man');
    expect(replaced.ok).toBe(true);
    if (!replaced.ok) throw new Error('expected ok');
    expect(replaced.weekItem.id).toBe(items[0].id);

    const afterReplace = scope.weekItems.list(weeks[0].id);
    expect(afterReplace).toHaveLength(1);
    expect(afterReplace[0].recipe_id).toBe(otherId);
    expect(JSON.parse(afterReplace[0].payload)).toEqual({ name: 'Anden ret', recipeId: otherId });

    /* A different day is a different slot in the same current week. */
    const friday = await chooseRecipeForDay(recipeId, 'fre');
    expect(friday.ok).toBe(true);
    if (!friday.ok) throw new Error('expected ok');
    expect(friday.weekItem.slot).toBe(4);

    const afterFriday = scope.weekItems.list(weeks[0].id);
    expect(afterFriday.map((i) => [i.slot, i.day_key, i.recipe_id])).toEqual([
      [1, 'man', otherId],
      [4, 'fre', recipeId],
    ]);

    /* Invalid day, unknown recipe and example sketch write nothing. */
    const badDay = await chooseRecipeForDay(recipeId, 'xyz');
    expect(badDay.ok).toBe(false);
    if (!badDay.ok) expect(badDay.fieldErrors.day).toBeTruthy();

    const unknown = await chooseRecipeForDay('findes-ikke', 'tir');
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.fieldErrors.id).toBeTruthy();

    const sketch = scope.ownRecipes.create({
      name: 'Eksempelskitse',
      source_id: 'r-kartoffelsuppe',
    });
    const sketchChoice = await chooseRecipeForDay(sketch.id, 'tir');
    expect(sketchChoice.ok).toBe(false);
    if (!sketchChoice.ok) expect(sketchChoice.fieldErrors.form).toBeTruthy();

    expect(scope.weekItems.list(weeks[0].id)).toHaveLength(2);
    expect(scope.weeks.list()).toHaveLength(1);
  });

  it('accepts all seven weekdays, preserves the four stored slots and orders chronologically', async () => {
    migrate();
    const household = createHousehold('Syv-dage-husstanden');
    const scope = withHousehold(household.id);

    const saved = await saveOwnRecipe(validInput());
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');
    const recipeId = saved.recipe.id as string;

    /* Choose in a non-chronological order to prove readback ordering does
       not depend on insertion order or numeric slot order. */
    for (const day of ['son', 'ons', 'man', 'lor', 'fre', 'tir', 'tor']) {
      const chosen = await chooseRecipeForDay(recipeId, day);
      expect(chosen.ok).toBe(true);
      if (!chosen.ok) throw new Error('expected ok');
      expect(chosen.weekItem.dayKey).toBe(day);
    }

    const week = scope.weeks.list()[0];
    expect(week).toBeDefined();
    const stored = scope.weekItems
      .list(week.id)
      .filter((item) => item.kind === 'dish')
      .sort((a, b) => ['man', 'tir', 'ons', 'tor', 'fre', 'lor', 'son'].indexOf(a.day_key) - ['man', 'tir', 'ons', 'tor', 'fre', 'lor', 'son'].indexOf(b.day_key));
    expect(stored.map((item) => item.day_key)).toEqual([
      'man',
      'tir',
      'ons',
      'tor',
      'fre',
      'lor',
      'son',
    ]);
    expect(stored.map((item) => item.slot)).toEqual([1, 2, 5, 3, 4, 6, 7]);
    expect(stored.every((item) => item.recipe_id === recipeId)).toBe(true);
  });

  it('with no household, chooseRecipeForDay fails generically and writes nothing', async () => {
    migrate();
    expect(currentHouseholdId()).toBeNull();

    const result = await chooseRecipeForDay('findes-ikke', 'man');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors.household).toBeTruthy();
  });
});

describe('round-4: steps and ingredients merge on sid, not position', () => {
  it('deleting step 1 of 2 keeps step 2 timerSec 60 and does not inherit step 1 extraNote', async () => {
    migrate();
    const household = createHousehold('Sid-trin-husstanden');
    const scope = withHousehold(household.id);

    const row = scope.ownRecipes.create({
      name: 'To-trins ret',
      servings: 4,
      minutes: 20,
      ingredients_json: JSON.stringify([
        { sid: 'ing-1', name: 'Pasta', qty: 400, unit: 'g', allergenStatus: 'fri', key: 'pasta-key' },
      ]),
      base_json: JSON.stringify({
        lidl: 10,
        rema: 12,
        kombi: 9,
        steps: [
          { sid: 'step-a', t: 'A', d: 'Første trin.', timerSec: 120, extraNote: 'A-only' },
          { sid: 'step-b', t: 'B', d: 'Andet trin.', timerSec: 60 },
        ],
      }),
    });
    const form = rowToForm(row);
    expect(form.steps.map((s) => s.sid)).toEqual(['step-a', 'step-b']);

    /* Delete step 1; step 2 is sent with its sid but no timerSec. Under
       positional merging this wrote timerSec 120 + extraNote 'A-only'. */
    const edited = await saveOwnRecipe({
      id: row.id,
      name: form.name,
      servings: form.servings,
      minutes: form.minutes,
      ingredients: form.ingredients.map((i) => ({
        sid: i.sid,
        name: i.name,
        qty: i.qty,
        unit: i.unit,
        allergenStatus: i.allergenStatus,
      })),
      steps: [{ sid: form.steps[1].sid, title: 'B', description: 'Andet trin.' }],
    });
    expect(edited.ok).toBe(true);
    if (!edited.ok) throw new Error('expected ok');

    const after = scope.ownRecipes.getById(row.id);
    const baseAfter = JSON.parse(after?.base_json as string);
    expect(baseAfter.steps).toEqual([
      { sid: 'step-b', t: 'B', d: 'Andet trin.', timerSec: 60 },
    ]);
    expect(baseAfter.steps[0]).not.toHaveProperty('extraNote');
    expect(baseAfter.lidl).toBe(10);

    /* A step sent without any sid (a client that does not know the field)
       is new: it must not reuse the stored step's timer or extras. */
    const formAfter = rowToForm(after as NonNullable<typeof after>);
    const noSid = await saveOwnRecipe({
      id: row.id,
      name: formAfter.name,
      servings: formAfter.servings,
      minutes: formAfter.minutes,
      ingredients: formAfter.ingredients.map((i) => ({
        name: i.name,
        qty: i.qty,
        unit: i.unit,
        allergenStatus: i.allergenStatus,
      })),
      steps: [{ title: 'B', description: 'Andet trin.' }],
    });
    expect(noSid.ok).toBe(true);
    if (!noSid.ok) throw new Error('expected ok');

    const afterNoSid = scope.ownRecipes.getById(row.id);
    const baseAfterNoSid = JSON.parse(afterNoSid?.base_json as string);
    expect(baseAfterNoSid.steps).toHaveLength(1);
    expect(baseAfterNoSid.steps[0]).toMatchObject({
      t: 'B',
      d: 'Andet trin.',
      timerSec: 0,
    });
    expect(baseAfterNoSid.steps[0]).not.toHaveProperty('extraNote');
    expect(baseAfterNoSid.steps[0].sid).toBeTruthy();
    expect(baseAfterNoSid.steps[0].sid).not.toBe('step-b');
  });

  it("changing ingredient 2's qty leaves ingredient 1's key untouched (sid merge)", async () => {
    migrate();
    const household = createHousehold('Sid-ingrediens-husstanden');
    const scope = withHousehold(household.id);

    const row = scope.ownRecipes.create({
      name: 'To-ingrediens ret',
      servings: 4,
      minutes: 20,
      ingredients_json: JSON.stringify([
        { sid: 'ing-1', name: 'Pasta', qty: 400, unit: 'g', allergenStatus: 'fri', key: 'pasta-key' },
        { sid: 'ing-2', name: 'Ris', qty: 300, unit: 'g', allergenStatus: 'ukendt', key: 'ris-key' },
      ]),
      base_json: JSON.stringify({
        lidl: 5,
        rema: 6,
        kombi: 4,
        steps: [{ sid: 'step-1', t: 'Kog', d: 'Kog det hele.', timerSec: 30 }],
      }),
    });
    const form = rowToForm(row);
    expect(form.ingredients.map((i) => i.sid)).toEqual(['ing-1', 'ing-2']);

    /* Change qty ("q") on ingredient 2 only; ingredient 1 is sent back
       unchanged, carrying its sid. */
    const edited = await saveOwnRecipe({
      id: row.id,
      name: form.name,
      servings: form.servings,
      minutes: form.minutes,
      ingredients: form.ingredients.map((i, idx) => ({
        sid: i.sid,
        name: i.name,
        qty: idx === 1 ? 999 : i.qty,
        unit: i.unit,
        allergenStatus: i.allergenStatus,
      })),
      steps: form.steps.map((s) => ({
        sid: s.sid,
        title: s.title,
        description: s.description,
        timerSec: s.timerSec,
      })),
    });
    expect(edited.ok).toBe(true);
    if (!edited.ok) throw new Error('expected ok');

    const after = scope.ownRecipes.getById(row.id);
    const ingredientsAfter = JSON.parse(after?.ingredients_json as string);
    expect(ingredientsAfter).toEqual([
      {
        sid: 'ing-1',
        name: 'Pasta',
        qty: 400,
        unit: 'g',
        allergenStatus: 'fri',
        key: 'pasta-key',
      },
      {
        sid: 'ing-2',
        name: 'Ris',
        qty: 999,
        unit: 'g',
        allergenStatus: 'ukendt',
        key: 'ris-key',
      },
    ]);

    /* Positional check: deleting ingredient 1 must leave ingredient 2
       with its own key, not ingredient 1's. */
    const formAfter = rowToForm(after as NonNullable<typeof after>);
    const deletedFirst = await saveOwnRecipe({
      id: row.id,
      name: formAfter.name,
      servings: formAfter.servings,
      minutes: formAfter.minutes,
      ingredients: [
        {
          sid: formAfter.ingredients[1].sid,
          name: formAfter.ingredients[1].name,
          qty: formAfter.ingredients[1].qty,
          unit: formAfter.ingredients[1].unit,
          allergenStatus: formAfter.ingredients[1].allergenStatus,
        },
      ],
      steps: formAfter.steps.map((s) => ({
        sid: s.sid,
        title: s.title,
        description: s.description,
        timerSec: s.timerSec,
      })),
    });
    expect(deletedFirst.ok).toBe(true);
    if (!deletedFirst.ok) throw new Error('expected ok');

    const afterDelete = scope.ownRecipes.getById(row.id);
    expect(JSON.parse(afterDelete?.ingredients_json as string)).toEqual([
      {
        sid: 'ing-2',
        name: 'Ris',
        qty: 999,
        unit: 'g',
        allergenStatus: 'ukendt',
        key: 'ris-key',
      },
    ]);
  });
});

describe('round-4: deleting a recipe leaves no dead week_items', () => {
  it('deleteOwnRecipe removes the week_items rows pointing at the deleted recipe', async () => {
    migrate();
    const household = createHousehold('Slet-uge-husstanden');
    const scope = withHousehold(household.id);

    const saved = await saveOwnRecipe(validInput());
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');
    const recipeId = saved.recipe.id as string;

    const other = await saveOwnRecipe(validInput({ name: 'Behold-ret' }));
    expect(other.ok).toBe(true);
    if (!other.ok) throw new Error('expected ok');
    const otherId = other.recipe.id as string;

    const chosen = await chooseRecipeForDay(recipeId, 'man');
    expect(chosen.ok).toBe(true);
    if (!chosen.ok) throw new Error('expected ok');
    const chosenOther = await chooseRecipeForDay(otherId, 'fre');
    expect(chosenOther.ok).toBe(true);
    if (!chosenOther.ok) throw new Error('expected ok');

    expect(scope.weekItems.list().map((i) => i.recipe_id).sort()).toEqual(
      [recipeId, otherId].sort(),
    );

    const removed = await deleteOwnRecipe(recipeId);
    expect(removed.ok).toBe(true);
    expect(scope.ownRecipes.getById(recipeId)).toBeNull();

    /* No row points at the deleted id any more; the row for the other
       recipe/day is untouched. */
    const remaining = scope.weekItems.list();
    expect(remaining.every((i) => i.recipe_id !== recipeId)).toBe(true);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].recipe_id).toBe(otherId);
    expect(remaining[0].day_key).toBe('fre');
  });
});

describe('round-4 negative isolation: a foreign week cannot be written to', () => {
  it("chooseRecipeForDay from household A is rejected for household B's recipe/week and writes nothing there", async () => {
    migrate();
    /* A is created first, so the server actions resolve A. */
    const a = createHousehold('Isolation A');
    const b = createHousehold('Isolation B');
    expect(currentHouseholdId()).toBe(a.id);
    const scopeA = withHousehold(a.id);
    const scopeB = withHousehold(b.id);

    /* B's recipe and B's week for the current ISO week, written directly
       into B's scope (the actions never see B's scope). */
    const bRecipe = scopeB.ownRecipes.create({ name: 'B-ret', source_id: 'r-b-uge' });
    const { year, week } = isoWeekAndYear(new Date());
    const bWeek = scopeB.weeks.create({ year, week_number: week });

    /* Household A's action must not write into B's week with B's recipe:
       the scoped lookup rejects it generically (no household ids leak). */
    const foreign = await chooseRecipeForDay(bRecipe.id, 'man');
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) {
      const text = Object.values(foreign.fieldErrors).join(' ');
      expect(text).not.toContain(a.id);
      expect(text).not.toContain(b.id);
    }
    expect(scopeB.weekItems.list(bWeek.id)).toEqual([]);
    expect(scopeA.weeks.list()).toEqual([]);
    expect(scopeA.weekItems.list()).toEqual([]);

    /* A legitimate choice for A lands in A's own week and still never
       touches B's week. */
    const saved = await saveOwnRecipe(validInput());
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');
    const own = await chooseRecipeForDay(saved.recipe.id as string, 'man');
    expect(own.ok).toBe(true);
    if (!own.ok) throw new Error('expected ok');

    expect(scopeB.weekItems.list(bWeek.id)).toEqual([]);
    expect(scopeB.weeks.list()).toHaveLength(1);
    const aItems = scopeA.weekItems.list();
    expect(aItems).toHaveLength(1);
    expect(aItems[0].week_id).not.toBe(bWeek.id);
    expect(aItems[0].recipe_id).toBe(saved.recipe.id as string);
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

describe('issue #47: partial update keeps stored minutes, sid capped at 200', () => {
  it('criterion 1: update without minutes keeps the stored minutes 45', async () => {
    migrate();
    const household = createHousehold('Issue47-minutes-husstanden');

    const created = await saveOwnRecipe(validInput({ minutes: 45 }));
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error('expected ok');
    const recipeId = created.recipe.id as string;

    /* A client that omits minutes entirely: "keep", never "reset to 0". */
    const update = validInput({ id: recipeId });
    delete update.minutes;
    const edited = await saveOwnRecipe(update);
    expect(edited.ok).toBe(true);
    if (!edited.ok) throw new Error('expected ok');

    const row = withHousehold(household.id).ownRecipes.getById(recipeId);
    expect(row?.minutes).toBe(45);
    expect(edited.recipe.minutes).toBe(45);
  });

  it('criterion 2: explicit minutes 0 on update writes 0', async () => {
    migrate();
    const household = createHousehold('Issue47-minutes-nul-husstanden');

    const created = await saveOwnRecipe(validInput({ minutes: 45 }));
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error('expected ok');
    const recipeId = created.recipe.id as string;

    const edited = await saveOwnRecipe(validInput({ id: recipeId, minutes: 0 }));
    expect(edited.ok).toBe(true);
    if (!edited.ok) throw new Error('expected ok');

    const row = withHousehold(household.id).ownRecipes.getById(recipeId);
    expect(row?.minutes).toBe(0);
    expect(edited.recipe.minutes).toBe(0);
  });

  it('criterion 3: create without minutes defaults to 0', async () => {
    migrate();
    const household = createHousehold('Issue47-opret-husstanden');

    const input = validInput();
    delete input.minutes;
    const created = await saveOwnRecipe(input);
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error('expected ok');

    const row = withHousehold(household.id).ownRecipes.getById(created.recipe.id as string);
    expect(row?.minutes).toBe(0);
    expect(created.recipe.minutes).toBe(0);
  });

  it('criterion 4: a sid of 300 chars is stored capped at 200', async () => {
    migrate();
    const household = createHousehold('Issue47-sid-husstanden');
    const longSid = 'x'.repeat(300);

    const created = await saveOwnRecipe(
      validInput({
        ingredients: [
          { sid: longSid, name: 'Pasta', qty: 400, unit: 'g', allergenStatus: 'fri' },
        ],
        steps: [{ sid: longSid, title: 'Kog', description: 'Kog pastaen efter pakken.' }],
      }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error('expected ok');

    const row = withHousehold(household.id).ownRecipes.getById(created.recipe.id as string);
    expect(row).not.toBeNull();
    const form = rowToForm(row as NonNullable<typeof row>);
    expect(form.ingredients[0].sid).toHaveLength(200);
    expect(form.ingredients[0].sid).toBe(longSid.slice(0, 200));
    expect(form.steps[0].sid).toHaveLength(200);
    expect(form.steps[0].sid).toBe(longSid.slice(0, 200));

    /* The cap applies to what was actually persisted, not just the read. */
    const rawIngredients = JSON.parse(row?.ingredients_json as string);
    expect(rawIngredients[0].sid).toHaveLength(200);
  });

  it('criterion 5: a sid of exactly 200 chars is stored unchanged', async () => {
    migrate();
    const household = createHousehold('Issue47-sid-200-husstanden');
    const exactSid = 'y'.repeat(200);

    const created = await saveOwnRecipe(
      validInput({
        ingredients: [
          { sid: exactSid, name: 'Pasta', qty: 400, unit: 'g', allergenStatus: 'fri' },
        ],
        steps: [{ sid: exactSid, title: 'Kog', description: 'Kog pastaen efter pakken.' }],
      }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error('expected ok');

    const row = withHousehold(household.id).ownRecipes.getById(created.recipe.id as string);
    const form = rowToForm(row as NonNullable<typeof row>);
    expect(form.ingredients[0].sid).toBe(exactSid);
    expect(form.steps[0].sid).toBe(exactSid);
  });

  it('criterion 6: minutes 601 on update fails and leaves the row unchanged', async () => {
    migrate();
    const household = createHousehold('Issue47-minutes-601-husstanden');

    const created = await saveOwnRecipe(validInput({ minutes: 45 }));
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error('expected ok');
    const recipeId = created.recipe.id as string;

    const invalid = await saveOwnRecipe(
      validInput({ id: recipeId, minutes: 601, name: 'Må ikke gemmes' }),
    );
    expect(invalid.ok).toBe(false);
    if (invalid.ok) throw new Error('expected failure');
    expect(invalid.fieldErrors.minutes).toBeTruthy();

    const row = withHousehold(household.id).ownRecipes.getById(recipeId);
    expect(row?.minutes).toBe(45);
    expect(row?.name).toBe('Min egen pastagryde');
  });
});
