import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  chooseRecipeForDay,
  listOwnRecipes,
  saveOwnRecipe,
  type OwnRecipeInput,
} from '../app/opskrifter/actions';
import { saveSetup } from '../app/setup/actions';
import OverviewPage from '../app/page';
import IndkoebPage from '../app/indkoeb/page';
import UgeStartPage from '../app/uge/start/page';
import OpskrifterPage from '../app/opskrifter/page';
import { createHousehold, getDb, listHouseholds, migrate, withHousehold } from '../lib/db';
import {
  choosePlanRecipe,
  loadLiveWeek,
  lockPlanWeek,
  refreshShoppingList,
  savePlanSettings,
} from '../lib/live-plan-store';
import { rowToForm } from '../lib/opskrifter/mapping';
import { ingredientIdentity } from '../lib/live-plan';

const REPO_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGINAL_CWD = process.cwd();
const tempDirs: string[] = [];

function freshWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-allergen-test-'));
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
    // no connection opened
  }
  process.chdir(ORIGINAL_CWD);
  delete process.env.GFAFFEL_DB_PATH;
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

async function setAllergens(householdId: string, allergens: string[]) {
  const result = await saveSetup({
    householdId,
    adults: 2,
    kids: 0,
    postnummer: '8600',
    shops: ['Lidl Silkeborg'],
    allergens,
    filters: [],
    avoid: [],
    protein: 'ingen præference',
  });
  expect(result.ok).toBe(true);
}

function recipeInput(overrides: Partial<OwnRecipeInput> = {}): OwnRecipeInput {
  return {
    name: 'Testret',
    servings: 4,
    minutes: 20,
    ingredients: [
      { name: 'Ris', qty: 300, unit: 'g', allergenStatus: 'fri' },
      { name: 'Løg', qty: 1, unit: 'stk', allergenStatus: 'fri' },
    ],
    steps: [{ title: 'Kog', description: 'Kog det hele.' }],
    ...overrides,
  };
}

function snapshot(householdId: string): string {
  const scope = withHousehold(householdId);
  return JSON.stringify({
    setup: scope.setups.get(),
    recipes: scope.ownRecipes.list(),
    weeks: scope.weeks.list(),
    items: scope.weekItems.list(),
  });
}

function countRows(table: string): number {
  return (
    getDb().$client.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }
  ).c;
}

describe('allergen actions: conflict save warning, choose block, changed setup re-evaluation', () => {
  it('saves a known conflict with warning, blocks choosing/swapping until it is replaced, and re-evaluates after setup changes', async () => {
    migrate();
    const household = createHousehold('Allergen handling A');
    await setAllergens(household.id, ['Gluten']);

    const conflictInput = recipeInput({
      name: 'Pasta med tomat',
      ingredients: [
        { name: 'Pasta', qty: 400, unit: 'g', allergenStatus: 'fri' },
        { name: 'Tomat', qty: 2, unit: 'stk', allergenStatus: 'indeholder', allergen: 'Gluten' },
      ],
    });
    const saved = await saveOwnRecipe(conflictInput);
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');
    const conflictId = saved.recipe.id as string;
    expect(saved.allergen.decision).toBe('conflict');
    expect(saved.allergen.blocked).toBe(true);
    expect(saved.allergen.warning).toBeTruthy();

    const conflictRow = withHousehold(household.id).ownRecipes.getById(conflictId);
    expect(JSON.parse(conflictRow?.ingredients_json ?? '[]')).toHaveLength(2);

    const listed = await listOwnRecipes();
    expect(listed.ok).toBe(true);
    if (!listed.ok) throw new Error('expected ok');
    expect(listed.assessments[conflictId].decision).toBe('conflict');

    /* Legacy /opskrifter action rejects and creates no week row. */
    const beforeChoose = snapshot(household.id);
    const legacyChoose = await chooseRecipeForDay(conflictId, 'man');
    expect(legacyChoose.ok).toBe(false);
    if (!legacyChoose.ok) expect(legacyChoose.fieldErrors.allergen).toBeTruthy();
    expect(snapshot(household.id)).toBe(beforeChoose);

    const settings = await savePlanSettings({
      householdId: household.id,
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
    });
    expect(settings.ok).toBe(true);
    const beforeLiveChoose = snapshot(household.id);
    const blockedChoose = await choosePlanRecipe({
      householdId: household.id,
      year: 2026,
      week: 1,
      recipeId: conflictId,
      dayKey: 'man',
    });
    expect(blockedChoose.ok).toBe(false);
    if (!blockedChoose.ok) expect(blockedChoose.fieldErrors.allergen).toBeTruthy();
    expect(snapshot(household.id)).toBe(beforeLiveChoose);

    /* Change household allergen to Mælk: Gluten-only dish is now compatible. */
    await setAllergens(household.id, ['Mælk']);
    const compatibleChoose = await choosePlanRecipe({
      householdId: household.id,
      year: 2026,
      week: 1,
      recipeId: conflictId,
      dayKey: 'man',
    });
    expect(compatibleChoose.ok).toBe(true);
    if (!compatibleChoose.ok) throw new Error('expected ok');
    expect(compatibleChoose.state.dishes[0].allergen.decision).toBe('compatible');

    /* Change setup back to Gluten: the existing dish is re-evaluated on read
       and blocks locking/refresh without changing the plan. */
    await setAllergens(household.id, ['Gluten']);
    const reEvaluated = loadLiveWeek(household.id, 2026, 1);
    expect(reEvaluated.allergen.blockedLock).toBe(true);
    expect(reEvaluated.allergen.blockedRefresh).toBe(true);
    expect(reEvaluated.allergen.conflicts).toHaveLength(1);
    expect(reEvaluated.dishes[0].allergen.decision).toBe('conflict');
    const beforeLock = snapshot(household.id);
    const blockedLock = await lockPlanWeek({
      householdId: household.id,
      year: 2026,
      week: 1,
      allergenConfirmation: { confirmed: true, fingerprint: 'forged' },
    });
    expect(blockedLock.ok).toBe(false);
    if (!blockedLock.ok) expect(blockedLock.fieldErrors.allergen).toBeTruthy();
    expect(snapshot(household.id)).toBe(beforeLock);

    /* Replace the offending dish with a compatible own recipe. */
    const replacement = await saveOwnRecipe(
      recipeInput({
        name: 'Ris med løg',
        ingredients: [
          { name: 'Ris', qty: 300, unit: 'g', allergenStatus: 'fri' },
          { name: 'Løg', qty: 1, unit: 'stk', allergenStatus: 'fri' },
        ],
      }),
    );
    expect(replacement.ok).toBe(true);
    if (!replacement.ok) throw new Error('expected ok');
    expect(replacement.allergen.decision).toBe('compatible');
    const swapped = await choosePlanRecipe({
      householdId: household.id,
      year: 2026,
      week: 1,
      recipeId: replacement.recipe.id as string,
      dayKey: 'man',
    });
    expect(swapped.ok).toBe(true);
    if (!swapped.ok) throw new Error('expected ok');
    expect(swapped.state.allergen.blockedLock).toBe(false);

    const locked = await lockPlanWeek({ householdId: household.id, year: 2026, week: 1 });
    expect(locked.ok).toBe(true);
    if (!locked.ok) throw new Error('expected ok');
    expect(locked.state.status).toBe('locked');
    expect(locked.state.shopping.lines.length).toBeGreaterThan(0);
  });
});

describe('allergen actions: unknown requires fresh active confirmation each time', () => {
  it('allows planning an unknown recipe but rejects missing, false, malformed and stale confirmations for lock and refresh', async () => {
    migrate();
    const household = createHousehold('Allergen ukendt');
    await setAllergens(household.id, ['Mælk']);
    const saved = await saveOwnRecipe(
      recipeInput({
        name: 'Ukendt gryde',
        ingredients: [{ name: 'Hemmelig blanding', qty: 2, unit: 'dl', allergenStatus: 'ukendt' }],
      }),
    );
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');
    const recipeId = saved.recipe.id as string;
    expect(saved.allergen.decision).toBe('unknown');
    expect(saved.allergen.requiresManualCheck).toBe(true);

    await savePlanSettings({
      householdId: household.id,
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
    });
    const chosen = await choosePlanRecipe({
      householdId: household.id,
      year: 2026,
      week: 1,
      recipeId,
      dayKey: 'man',
    });
    expect(chosen.ok).toBe(true);
    if (!chosen.ok) throw new Error('expected ok');
    expect(chosen.state.allergen.requiresLockConfirmation).toBe(true);
    expect(chosen.state.allergen.unknowns).toHaveLength(1);

    const beforeLock = loadLiveWeek(household.id, 2026, 1);
    const lockFp = beforeLock.allergen.lockFingerprint;
    expect(typeof lockFp).toBe('string');
    expect(lockFp).toBeTruthy();

    const beforeLockSnapshot = snapshot(household.id);
    const invalidConfirmations: unknown[] = [
      undefined,
      { confirmed: false, fingerprint: lockFp },
      { confirmed: 'true', fingerprint: lockFp },
      { confirmed: true, fingerprint: '' },
      { confirmed: true, fingerprint: null },
      { confirmed: true, fingerprint: 'stale-fingerprint' },
      null,
      ['confirmed', lockFp],
    ];
    for (const confirmation of invalidConfirmations) {
      const result = await lockPlanWeek({
        householdId: household.id,
        year: 2026,
        week: 1,
        allergenConfirmation: confirmation as never,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.fieldErrors.allergen).toBeTruthy();
      expect(snapshot(household.id)).toBe(beforeLockSnapshot);
    }

    const locked = await lockPlanWeek({
      householdId: household.id,
      year: 2026,
      week: 1,
      allergenConfirmation: { confirmed: true, fingerprint: lockFp as string },
    });
    expect(locked.ok).toBe(true);
    if (!locked.ok) throw new Error('expected ok');
    expect(locked.state.status).toBe('locked');
    expect(locked.state.shopping.itemCount).toBe(1);

    /* Edit the recipe after lock: changed plan + a new fingerprint. */
    const oldRefreshFp = beforeLock.allergen.refreshFingerprint as string;
    expect(oldRefreshFp).toBeTruthy();
    const recipeRow = withHousehold(household.id).ownRecipes.getById(recipeId);
    const form = rowToForm(recipeRow!);
    const edited = await saveOwnRecipe({
      id: recipeId,
      name: form.name,
      servings: form.servings,
      minutes: form.minutes,
      ingredients: form.ingredients.map((ing) => ({
        sid: ing.sid,
        name: ing.name,
        qty: ing.qty + 1,
        unit: ing.unit,
        allergenStatus: ing.allergenStatus,
      })),
      steps: form.steps,
    });
    expect(edited.ok).toBe(true);

    const afterEdit = loadLiveWeek(household.id, 2026, 1);
    expect(afterEdit.shopping.changedPlan).toBe(true);
    expect(afterEdit.allergen.requiresRefreshConfirmation).toBe(true);
    const freshRefreshFp = afterEdit.allergen.refreshFingerprint as string;
    expect(freshRefreshFp).toBeTruthy();
    expect(freshRefreshFp).not.toBe(oldRefreshFp);

    const beforeRefreshSnapshot = snapshot(household.id);
    const badRefreshConfirmations: unknown[] = [
      undefined,
      { confirmed: false, fingerprint: freshRefreshFp },
      { confirmed: 'true', fingerprint: freshRefreshFp },
      { confirmed: true, fingerprint: null },
      { confirmed: true, fingerprint: oldRefreshFp },
      { confirmed: true, fingerprint: 'wrong' },
    ];
    for (const confirmation of badRefreshConfirmations) {
      const result = await refreshShoppingList({
        householdId: household.id,
        year: 2026,
        week: 1,
        allergenConfirmation: confirmation as never,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.fieldErrors.allergen).toBeTruthy();
      expect(snapshot(household.id)).toBe(beforeRefreshSnapshot);
    }

    const refreshed = await refreshShoppingList({
      householdId: household.id,
      year: 2026,
      week: 1,
      allergenConfirmation: { confirmed: true, fingerprint: freshRefreshFp },
    });
    expect(refreshed.ok).toBe(true);
    if (!refreshed.ok) throw new Error('expected ok');
    expect(refreshed.state.shopping.changedPlan).toBe(false);
    expect(
      refreshed.state.shopping.lines[0].identity,
    ).toBe(ingredientIdentity('Hemmelig blanding', 'dl'));

    /* Changing the setup invalidates the next refresh confirmation too. */
    const beforeSetupChange = loadLiveWeek(household.id, 2026, 1).allergen.refreshFingerprint as string;
    await setAllergens(household.id, ['Mælk', 'Æg']);
    const afterSetupChange = loadLiveWeek(household.id, 2026, 1);
    expect(afterSetupChange.allergen.refreshFingerprint).not.toBe(beforeSetupChange);
    const staleAfterSetup = await refreshShoppingList({
      householdId: household.id,
      year: 2026,
      week: 1,
      allergenConfirmation: { confirmed: true, fingerprint: beforeSetupChange },
    });
    expect(staleAfterSetup.ok).toBe(false);
    if (!staleAfterSetup.ok) expect(staleAfterSetup.fieldErrors.allergen).toBeTruthy();
    const validAfterSetup = await refreshShoppingList({
      householdId: household.id,
      year: 2026,
      week: 1,
      allergenConfirmation: {
        confirmed: true,
        fingerprint: afterSetupChange.allergen.refreshFingerprint as string,
      },
    });
    expect(validAfterSetup.ok).toBe(true);
  });

  it('a lock confirmation is stale after setup allergen or recipe changes before locking', async () => {
    migrate();
    const household = createHousehold('Allergen stale lock');
    await setAllergens(household.id, ['Mælk']);
    const saved = await saveOwnRecipe(
      recipeInput({
        name: 'Ukendt ret',
        ingredients: [{ name: 'Blanding', qty: 1, unit: 'stk', allergenStatus: 'ukendt' }],
      }),
    );
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');
    const recipeId = saved.recipe.id as string;
    await savePlanSettings({
      householdId: household.id,
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
    });
    const chosen = await choosePlanRecipe({
      householdId: household.id,
      year: 2026,
      week: 1,
      recipeId,
      dayKey: 'man',
    });
    expect(chosen.ok).toBe(true);

    const fp1 = loadLiveWeek(household.id, 2026, 1).allergen.lockFingerprint as string;
    await setAllergens(household.id, ['Mælk', 'Æg']);
    const snapshotBefore1 = snapshot(household.id);
    const staleSetup = await lockPlanWeek({
      householdId: household.id,
      year: 2026,
      week: 1,
      allergenConfirmation: { confirmed: true, fingerprint: fp1 },
    });
    expect(staleSetup.ok).toBe(false);
    expect(snapshot(household.id)).toBe(snapshotBefore1);

    const fp2 = loadLiveWeek(household.id, 2026, 1).allergen.lockFingerprint as string;
    const form = rowToForm(withHousehold(household.id).ownRecipes.getById(recipeId)!);
    const edited = await saveOwnRecipe({
      id: recipeId,
      name: form.name,
      servings: form.servings,
      minutes: form.minutes,
      ingredients: form.ingredients.map((ing) => ({
        sid: ing.sid,
        name: ing.name,
        qty: 2,
        unit: ing.unit,
        allergenStatus: ing.allergenStatus,
      })),
      steps: form.steps,
    });
    expect(edited.ok).toBe(true);
    const snapshotBefore2 = snapshot(household.id);
    const staleRecipe = await lockPlanWeek({
      householdId: household.id,
      year: 2026,
      week: 1,
      allergenConfirmation: { confirmed: true, fingerprint: fp2 },
    });
    expect(staleRecipe.ok).toBe(false);
    expect(snapshot(household.id)).toBe(snapshotBefore2);

    const fp3 = loadLiveWeek(household.id, 2026, 1).allergen.lockFingerprint as string;
    const valid = await lockPlanWeek({
      householdId: household.id,
      year: 2026,
      week: 1,
      allergenConfirmation: { confirmed: true, fingerprint: fp3 },
    });
    expect(valid.ok).toBe(true);
  });
});

describe('allergen actions: conflict blocks refresh and keeps existing snapshot intact', () => {
  it('blocks refresh after setup change, keeps snapshot/plan, and allows replacement then normal refresh', async () => {
    migrate();
    const household = createHousehold('Allergen refresh blok');
    await setAllergens(household.id, ['Mælk']);
    const glutenDish = await saveOwnRecipe(
      recipeInput({
        name: 'Brødret',
        ingredients: [
          { name: 'Brød', qty: 4, unit: 'stk', allergenStatus: 'indeholder', allergen: 'Gluten' },
        ],
      }),
    );
    expect(glutenDish.ok).toBe(true);
    if (!glutenDish.ok) throw new Error('expected ok');
    const glutenId = glutenDish.recipe.id as string;
    expect(glutenDish.allergen.decision).toBe('compatible');

    await savePlanSettings({
      householdId: household.id,
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
    });
    const chosen = await choosePlanRecipe({
      householdId: household.id,
      year: 2026,
      week: 1,
      recipeId: glutenId,
      dayKey: 'man',
    });
    expect(chosen.ok).toBe(true);
    const locked = await lockPlanWeek({ householdId: household.id, year: 2026, week: 1 });
    expect(locked.ok).toBe(true);
    if (!locked.ok) throw new Error('expected ok');

    await setAllergens(household.id, ['Gluten']);
    const lockedSnapshot = snapshot(household.id);
    const state = loadLiveWeek(household.id, 2026, 1);
    expect(state.allergen.blockedRefresh).toBe(true);
    expect(state.allergen.conflicts[0].recipeName).toBe('Brødret');
    expect(state.shopping.lines.map((l) => l.identity)).toEqual([ingredientIdentity('Brød', 'stk')]);

    const blockedRefresh = await refreshShoppingList({
      householdId: household.id,
      year: 2026,
      week: 1,
      allergenConfirmation: { confirmed: true, fingerprint: state.allergen.refreshFingerprint ?? 'x' },
    });
    expect(blockedRefresh.ok).toBe(false);
    if (!blockedRefresh.ok) expect(blockedRefresh.fieldErrors.allergen).toBeTruthy();
    expect(snapshot(household.id)).toBe(lockedSnapshot);

    const replacement = await saveOwnRecipe(
      recipeInput({
        name: 'Grøntsager',
        ingredients: [
          { name: 'Gulerod', qty: 3, unit: 'stk', allergenStatus: 'fri' },
        ],
      }),
    );
    expect(replacement.ok).toBe(true);
    if (!replacement.ok) throw new Error('expected ok');
    const swapped = await choosePlanRecipe({
      householdId: household.id,
      year: 2026,
      week: 1,
      recipeId: replacement.recipe.id as string,
      dayKey: 'man',
    });
    expect(swapped.ok).toBe(true);
    if (!swapped.ok) throw new Error('expected ok');
    expect(swapped.state.shopping.lines.map((l) => l.identity)).toEqual([
      ingredientIdentity('Brød', 'stk'),
    ]);
    expect(swapped.state.shopping.changedPlan).toBe(true);
    expect(swapped.state.allergen.blockedRefresh).toBe(false);

    const refreshed = await refreshShoppingList({
      householdId: household.id,
      year: 2026,
      week: 1,
    });
    expect(refreshed.ok).toBe(true);
    if (!refreshed.ok) throw new Error('expected ok');
    expect(refreshed.state.shopping.lines.map((l) => l.identity)).toEqual([
      ingredientIdentity('Gulerod', 'stk'),
    ]);
    expect(refreshed.state.shopping.changedPlan).toBe(false);
  });
});

describe('allergen actions: isolation, foreign recipe ids, ambiguous household and GET no-create', () => {
  it('rejects foreign recipe ids, keeps households isolated and does not fall back to the first household', async () => {
    migrate();
    const a = createHousehold('Isolation allergen A');
    const b = createHousehold('Isolation allergen B');
    await setAllergens(a.id, ['Mælk']);
    await setAllergens(b.id, ['Gluten']);

    const scopeA = withHousehold(a.id);
    const scopeB = withHousehold(b.id);
    const conflictIngredient = JSON.stringify([
      { name: 'Pasta', qty: 400, unit: 'g', allergenStatus: 'indeholder', allergen: 'Gluten' },
    ]);
    const aRecipe = scopeA.ownRecipes.create({
      name: 'A pasta',
      servings: 4,
      minutes: 15,
      ingredients_json: conflictIngredient,
      base_json: JSON.stringify({ lidl: 0, rema: 0, kombi: 0, steps: [] }),
    });
    const bRecipe = scopeB.ownRecipes.create({
      name: 'B pasta',
      servings: 4,
      minutes: 15,
      ingredients_json: conflictIngredient,
      base_json: JSON.stringify({ lidl: 0, rema: 0, kombi: 0, steps: [] }),
    });

    await savePlanSettings({
      householdId: a.id,
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
    });
    await savePlanSettings({
      householdId: b.id,
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
    });

    const beforeA = snapshot(a.id);
    const beforeB = snapshot(b.id);
    const foreign = await choosePlanRecipe({
      householdId: a.id,
      year: 2026,
      week: 1,
      recipeId: bRecipe.id,
      dayKey: 'man',
    });
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.fieldErrors.recipe).toBeTruthy();
    expect(snapshot(a.id)).toBe(beforeA);

    const bConflict = await choosePlanRecipe({
      householdId: b.id,
      year: 2026,
      week: 1,
      recipeId: bRecipe.id,
      dayKey: 'man',
    });
    expect(bConflict.ok).toBe(false);
    if (!bConflict.ok) expect(bConflict.fieldErrors.allergen).toBeTruthy();
    expect(snapshot(b.id)).toBe(beforeB);

    const aCompatible = await choosePlanRecipe({
      householdId: a.id,
      year: 2026,
      week: 1,
      recipeId: aRecipe.id,
      dayKey: 'man',
    });
    expect(aCompatible.ok).toBe(true);

    /* With two households, the live week/start selection is ambiguous and
       must show a chooser instead of falling back to the first household or
       writing anything. */
    const beforeAmbiguous = { a: snapshot(a.id), b: snapshot(b.id) };
    const startPage = await UgeStartPage({ searchParams: Promise.resolve({}) });
    const rendered = JSON.stringify(startPage);
    expect(rendered).toContain('"households"');
    expect(rendered).toContain('Isolation allergen A');
    expect(rendered).toContain('Isolation allergen B');
    expect(rendered).not.toContain('"live"');
    expect(snapshot(a.id)).toBe(beforeAmbiguous.a);
    expect(snapshot(b.id)).toBe(beforeAmbiguous.b);
  });

  it('GET routes with zero households create no household and no rows', async () => {
    migrate();
    expect(listHouseholds()).toHaveLength(0);
    await OverviewPage({ searchParams: Promise.resolve({}) });
    await IndkoebPage({ searchParams: Promise.resolve({}) });
    await UgeStartPage({ searchParams: Promise.resolve({}) });
    await OpskrifterPage({ searchParams: Promise.resolve({}) });
    const noHousehold = await saveOwnRecipe(recipeInput());
    expect(noHousehold.ok).toBe(false);
    if (!noHousehold.ok) expect(noHousehold.fieldErrors.household).toBeTruthy();
    expect(listHouseholds()).toHaveLength(0);
    for (const table of ['households', 'setups', 'weeks', 'week_items', 'own_recipes']) {
      expect(countRows(table), table).toBe(0);
    }
  });
});

describe('allergen actions: partial update preserves nested metadata and matches on sid', () => {
  it('changing status preserves source ids, extras, timers, stable sids and unknown nested keys with no automatic removal', async () => {
    migrate();
    const household = createHousehold('Metadata husstand');
    await setAllergens(household.id, ['Gluten']);
    const scope = withHousehold(household.id);
    const rawBase = {
      lidl: 41.5,
      rema: 44,
      kombi: 39.25,
      netto: 38,
      note: 'import-extra',
      nested: { a: [1, 2] },
      steps: [
        {
          sid: 'step-a',
          t: 'Kog',
          d: 'Kog pastaen.',
          timerSec: 120,
          extraNote: 'keep-step-extra',
          nestedStep: { keep: true },
        },
      ],
    };
    const seeded = scope.ownRecipes.create({
      name: 'Importeret metadata',
      source_id: 'gaffel-egne-reter:meta-1',
      servings: 4,
      minutes: 25,
      cat: 'Pasta',
      protein: 'Kylling',
      cuisine: 'Italiensk',
      difficulty: 'Let',
      season: JSON.stringify(['vinter']),
      kid: 'ja',
      offers: JSON.stringify(['offer-a', 'offer-b']),
      base_json: JSON.stringify(rawBase),
      ingredients_json: JSON.stringify([
        {
          sid: 'ing-1',
          name: 'Pasta',
          qty: 400,
          unit: 'g',
          allergenStatus: 'indeholder',
          allergen: 'Gluten',
          lidl: 12.5,
          rema: 14,
          key: 'pasta-key',
          nested: { keep: [1, 2] },
        },
        {
          sid: 'ing-2',
          name: 'Sauce',
          qty: 2,
          unit: 'dl',
          allergenStatus: 'ukendt',
          key: 'sauce-key',
          deep: { x: true },
        },
      ]),
    });
    const createdAt = seeded.created_at;

    /* Change status of ing-2 while sending reversed order: each raw entry
       must be matched by sid, never by position. */
    const firstEdit = await saveOwnRecipe({
      id: seeded.id,
      name: 'Importeret metadata',
      servings: 4,
      minutes: 25,
      ingredients: [
        { sid: 'ing-2', name: 'Sauce', qty: 2, unit: 'dl', allergenStatus: 'fri' },
        {
          sid: 'ing-1',
          name: 'Pasta',
          qty: 400,
          unit: 'g',
          allergenStatus: 'indeholder',
          allergen: 'Gluten',
        },
      ],
      steps: [{ sid: 'step-a', title: 'Kog', description: 'Kog pastaen.' }],
    });
    expect(firstEdit.ok).toBe(true);
    if (!firstEdit.ok) throw new Error('expected ok');
    expect(firstEdit.allergen.decision).toBe('conflict');

    const afterFirst = scope.ownRecipes.getById(seeded.id)!;
    expect(afterFirst.source_id).toBe('gaffel-egne-reter:meta-1');
    expect(afterFirst.offers).toBe(JSON.stringify(['offer-a', 'offer-b']));
    expect(afterFirst.created_at).toBe(createdAt);
    expect(afterFirst.cat).toBe('Pasta');
    expect(afterFirst.season).toBe(JSON.stringify(['vinter']));
    expect(JSON.parse(afterFirst.base_json)).toEqual(rawBase);
    expect(JSON.parse(afterFirst.ingredients_json)).toEqual([
      {
        sid: 'ing-2',
        name: 'Sauce',
        qty: 2,
        unit: 'dl',
        allergenStatus: 'fri',
        key: 'sauce-key',
        deep: { x: true },
      },
      {
        sid: 'ing-1',
        name: 'Pasta',
        qty: 400,
        unit: 'g',
        allergenStatus: 'indeholder',
        allergen: 'Gluten',
        lidl: 12.5,
        rema: 14,
        key: 'pasta-key',
        nested: { keep: [1, 2] },
      },
    ]);

    /* A contradictory client free flag must not erase the saved allergen
       or any metadata, and no ingredient is removed automatically. */
    const contradictory = await saveOwnRecipe({
      id: seeded.id,
      name: 'Importeret metadata',
      servings: 4,
      minutes: 25,
      ingredients: [
        { sid: 'ing-2', name: 'Sauce', qty: 2, unit: 'dl', allergenStatus: 'fri' },
        { sid: 'ing-1', name: 'Pasta', qty: 400, unit: 'g', allergenStatus: 'fri' },
      ],
      steps: [{ sid: 'step-a', title: 'Kog', description: 'Kog pastaen.' }],
    });
    expect(contradictory.ok).toBe(true);
    if (!contradictory.ok) throw new Error('expected ok');
    expect(contradictory.allergen.decision).toBe('conflict');
    const afterContradictory = scope.ownRecipes.getById(seeded.id)!;
    const ingsAfter = JSON.parse(afterContradictory.ingredients_json);
    expect(ingsAfter).toHaveLength(2);
    expect(ingsAfter[1]).toMatchObject({
      sid: 'ing-1',
      allergenStatus: 'fri',
      allergen: 'Gluten',
      lidl: 12.5,
      rema: 14,
      key: 'pasta-key',
      nested: { keep: [1, 2] },
    });
    expect(ingsAfter[0]).toMatchObject({
      sid: 'ing-2',
      key: 'sauce-key',
      deep: { x: true },
    });
    expect(JSON.parse(afterContradictory.base_json)).toEqual(rawBase);

    /* Editing a step rewrites base_json but keeps root extras, step timer,
       step extras and sid verbatim. */
    const stepEdit = await saveOwnRecipe({
      id: seeded.id,
      name: 'Importeret metadata',
      servings: 4,
      minutes: 25,
      ingredients: ingsAfter.map((ing: Record<string, unknown>) => ({
        sid: ing.sid as string,
        name: ing.name as string,
        qty: ing.qty as number,
        unit: ing.unit as string,
        allergenStatus: ing.allergenStatus as string,
        allergen: ing.allergen as string | undefined,
      })),
      steps: [{ sid: 'step-a', title: 'Kog', description: 'Kog pastaen i rigeligt vand.' }],
    });
    expect(stepEdit.ok).toBe(true);
    if (!stepEdit.ok) throw new Error('expected ok');
    const afterStep = scope.ownRecipes.getById(seeded.id)!;
    expect(JSON.parse(afterStep.base_json)).toEqual({
      ...rawBase,
      steps: [
        {
          ...rawBase.steps[0],
          d: 'Kog pastaen i rigeligt vand.',
        },
      ],
    });
    expect(JSON.parse(afterStep.ingredients_json)).toEqual(ingsAfter);
    expect(afterStep.source_id).toBe('gaffel-egne-reter:meta-1');
    expect(afterStep.created_at).toBe(createdAt);
  });
});

describe('allergen actions: contradictory status updates keep the bound stored allergen', () => {
  const declarations = [
    { label: 'missing', supplied: undefined },
    { label: 'empty', supplied: '' },
    { label: 'different', supplied: 'Mælk' },
    { label: 'unchanged', supplied: 'Gluten' },
  ] as const;

  for (const status of ['fri', 'ukendt'] as const) {
    for (const { label, supplied } of declarations) {
      it(`${status} with ${label} declaration preserves stored Gluten, metadata and blocks planning`, async () => {
        migrate();
        const household = createHousehold(`QR ${status} ${label}`);
        await setAllergens(household.id, ['Gluten']);
        const scope = withHousehold(household.id);
        const seeded = scope.ownRecipes.create({
          name: 'QR ret',
          source_id: 'gaffel-egne-reter:qr-1',
          servings: 4,
          minutes: 20,
          base_json: JSON.stringify({
            lidl: 40,
            rema: 42,
            kombi: 38,
            note: 'keep-base',
            steps: [
              {
                sid: 'step-1',
                t: 'Kog',
                d: 'Kog pastaen.',
                timerSec: 300,
                extraNote: 'keep-step',
              },
            ],
          }),
          ingredients_json: JSON.stringify([
            {
              sid: 'ing-1',
              name: 'Pasta',
              qty: 400,
              unit: 'g',
              allergenStatus: 'indeholder',
              allergen: 'Gluten',
              lidl: 12.5,
              rema: 14,
              key: 'pasta-key',
              nested: { keep: [1, 2] },
            },
          ]),
        });

        const ingredient: {
          sid: string;
          name: string;
          qty: number;
          unit: string;
          allergenStatus: string;
          allergen?: string;
        } = {
          sid: 'ing-1',
          name: 'Pasta',
          qty: 400,
          unit: 'g',
          allergenStatus: status,
        };
        if (supplied !== undefined) ingredient.allergen = supplied;

        const saved = await saveOwnRecipe({
          id: seeded.id,
          name: 'QR ret',
          servings: 4,
          minutes: 20,
          ingredients: [ingredient],
          steps: [{ sid: 'step-1', title: 'Kog', description: 'Kog pastaen.' }],
        });
        expect(saved.ok).toBe(true);
        if (!saved.ok) throw new Error('expected ok');
        expect(saved.allergen.decision).toBe('conflict');
        expect(saved.allergen.blocked).toBe(true);
        expect(saved.allergen.conflicts).toHaveLength(1);
        expect(saved.allergen.conflicts[0].allergens).toEqual(['Gluten']);

        const row = scope.ownRecipes.getById(seeded.id)!;
        const stored = JSON.parse(row.ingredients_json) as Array<Record<string, unknown>>;
        expect(stored).toHaveLength(1);
        expect(stored[0]).toMatchObject({
          sid: 'ing-1',
          name: 'Pasta',
          qty: 400,
          unit: 'g',
          allergenStatus: status,
          lidl: 12.5,
          rema: 14,
          key: 'pasta-key',
          nested: { keep: [1, 2] },
        });
        const storedAllergen = stored[0].allergen as string;
        expect(storedAllergen).toContain('Gluten');
        if (label === 'different') expect(storedAllergen).toContain('Mælk');
        else expect(storedAllergen).toBe('Gluten');
        expect(row.source_id).toBe('gaffel-egne-reter:qr-1');
        expect(JSON.parse(row.base_json)).toMatchObject({ note: 'keep-base' });
        expect(JSON.parse(row.base_json).steps[0]).toMatchObject({
          sid: 'step-1',
          timerSec: 300,
          extraNote: 'keep-step',
        });

        const listed = await listOwnRecipes();
        expect(listed.ok).toBe(true);
        if (!listed.ok) throw new Error('expected ok');
        expect(listed.assessments[seeded.id].decision).toBe('conflict');
        expect(listed.recipes[0].ingredients[0].allergen).toBe(storedAllergen);

        const settings = await savePlanSettings({
          householdId: household.id,
          year: 2026,
          week: 1,
          days: ['man'],
          stores: ['lidl'],
        });
        expect(settings.ok).toBe(true);
        const beforeChoose = snapshot(household.id);
        const blockedChoose = await choosePlanRecipe({
          householdId: household.id,
          year: 2026,
          week: 1,
          recipeId: seeded.id,
          dayKey: 'man',
        });
        expect(blockedChoose.ok).toBe(false);
        if (!blockedChoose.ok) expect(blockedChoose.fieldErrors.allergen).toBeTruthy();
        expect(snapshot(household.id)).toBe(beforeChoose);

        const beforeLegacy = snapshot(household.id);
        const blockedLegacy = await chooseRecipeForDay(seeded.id, 'man');
        expect(blockedLegacy.ok).toBe(false);
        if (!blockedLegacy.ok) expect(blockedLegacy.fieldErrors.allergen).toBeTruthy();
        expect(snapshot(household.id)).toBe(beforeLegacy);

        if (label === 'different') {
          /* A newly supplied Mælk declaration is preserved alongside Gluten
             and blocks planning when the household selects Mælk as well. */
          await setAllergens(household.id, ['Mælk']);
          const mælkList = await listOwnRecipes();
          expect(mælkList.ok).toBe(true);
          if (!mælkList.ok) throw new Error('expected ok');
          expect(mælkList.assessments[seeded.id].decision).toBe('conflict');
          expect(mælkList.assessments[seeded.id].conflicts[0].allergens).toEqual(['Mælk']);
          const beforeMælkChoose = snapshot(household.id);
          const mælkChoose = await choosePlanRecipe({
            householdId: household.id,
            year: 2026,
            week: 1,
            recipeId: seeded.id,
            dayKey: 'man',
          });
          expect(mælkChoose.ok).toBe(false);
          if (!mælkChoose.ok) expect(mælkChoose.fieldErrors.allergen).toBeTruthy();
          expect(snapshot(household.id)).toBe(beforeMælkChoose);
        }
      });
    }
  }

  it('allows an explicit indeholder declaration to correct the stored allergen', async () => {
    migrate();
    const household = createHousehold('QR correction');
    await setAllergens(household.id, ['Mælk']);
    const scope = withHousehold(household.id);
    const seeded = scope.ownRecipes.create({
      name: 'Ret at rette',
      source_id: null,
      servings: 2,
      minutes: 10,
      base_json: JSON.stringify({ lidl: 0, rema: 0, kombi: 0, steps: [] }),
      ingredients_json: JSON.stringify([
        {
          sid: 'ing-1',
          name: 'Sauce',
          qty: 1,
          unit: 'dl',
          allergenStatus: 'indeholder',
          allergen: 'Gluten',
          key: 'keep-key',
        },
      ]),
    });
    const corrected = await saveOwnRecipe({
      id: seeded.id,
      name: 'Ret at rette',
      servings: 2,
      minutes: 10,
      ingredients: [
        {
          sid: 'ing-1',
          name: 'Sauce',
          qty: 1,
          unit: 'dl',
          allergenStatus: 'indeholder',
          allergen: 'Mælk',
        },
      ],
      steps: [{ title: 'Rør', description: 'Rør saucen.' }],
    });
    expect(corrected.ok).toBe(true);
    if (!corrected.ok) throw new Error('expected ok');
    expect(corrected.allergen.decision).toBe('conflict');
    expect(corrected.allergen.conflicts[0].allergens).toEqual(['Mælk']);
    const stored = JSON.parse(scope.ownRecipes.getById(seeded.id)!.ingredients_json);
    expect(stored[0]).toMatchObject({
      sid: 'ing-1',
      allergenStatus: 'indeholder',
      allergen: 'Mælk',
      key: 'keep-key',
    });
  });
});

describe('allergen actions: no selected allergens preserves normal flows', () => {
  it('does not warn, block or ask for confirmation when the household selected no allergens', async () => {
    migrate();
    const household = createHousehold('Ingen allergener');
    await setAllergens(household.id, []);
    const saved = await saveOwnRecipe(
      recipeInput({
        name: 'Glutenret',
        ingredients: [
          { name: 'Pasta', qty: 400, unit: 'g', allergenStatus: 'indeholder', allergen: 'Gluten' },
        ],
      }),
    );
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');
    expect(saved.allergen.decision).toBe('none');
    expect(saved.allergen.warning).toBeNull();
    expect(saved.allergen.blocked).toBe(false);

    await savePlanSettings({
      householdId: household.id,
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
    });
    const chosen = await choosePlanRecipe({
      householdId: household.id,
      year: 2026,
      week: 1,
      recipeId: saved.recipe.id as string,
      dayKey: 'man',
    });
    expect(chosen.ok).toBe(true);
    if (!chosen.ok) throw new Error('expected ok');
    expect(chosen.state.allergen.selectedAllergens).toEqual([]);
    expect(chosen.state.allergen.lockFingerprint).toBeNull();

    const locked = await lockPlanWeek({ householdId: household.id, year: 2026, week: 1 });
    expect(locked.ok).toBe(true);
    if (!locked.ok) throw new Error('expected ok');

    const form = rowToForm(withHousehold(household.id).ownRecipes.getById(saved.recipe.id as string)!);
    const edited = await saveOwnRecipe({
      id: saved.recipe.id as string,
      name: form.name,
      servings: form.servings,
      minutes: form.minutes,
      ingredients: form.ingredients.map((ing) => ({
        sid: ing.sid,
        name: ing.name,
        qty: 900,
        unit: ing.unit,
        allergenStatus: ing.allergenStatus,
        allergen: ing.allergen,
      })),
      steps: form.steps,
    });
    expect(edited.ok).toBe(true);
    const refreshed = await refreshShoppingList({
      householdId: household.id,
      year: 2026,
      week: 1,
    });
    expect(refreshed.ok).toBe(true);
    if (!refreshed.ok) throw new Error('expected ok');
    expect(refreshed.state.shopping.changedPlan).toBe(false);
  });
});
