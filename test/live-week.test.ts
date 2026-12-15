import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LivePlanActions } from '../lib/live-actions';
import { chooseRecipeForDay, deleteOwnRecipe, saveOwnRecipe } from '../app/opskrifter/actions';
import OverviewPage from '../app/page';
import IndkoebPage from '../app/indkoeb/page';
import UgeStartPage from '../app/uge/start/page';
import { createHousehold, getDb, listHouseholds, migrate, withHousehold } from '../lib/db';
import { rowToForm } from '../lib/opskrifter/mapping';
import { loadLiveWeek } from '../lib/live-plan-store';
import {
  DAY_SLOTS,
  deriveShoppingLines,
  formatOre,
  ingredientIdentity,
  mergeSnapshotWithDerived,
  priceShoppingLine,
  priceShoppingList,
} from '../lib/live-plan';

const REPO_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGINAL_CWD = process.cwd();
const tempDirs: string[] = [];

function freshWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-live-week-test-'));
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


/* Extract the encrypted-closure-bound actions the server pages hand to
   their client islands; the test never supplies household authority. */
let actionCache = new Map<string, LivePlanActions>();

function findActions(node: unknown): Partial<LivePlanActions> | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findActions(child);
      if (found) return found;
    }
    return null;
  }
  const el = node as { props?: Record<string, unknown> };
  if (!el.props) return null;
  const actions = el.props.actions;
  if (actions && typeof actions === 'object') return actions as Partial<LivePlanActions>;
  if ('children' in el.props) return findActions(el.props.children);
  return null;
}

async function planActions(householdId: string): Promise<LivePlanActions> {
  const cached = actionCache.get(householdId);
  if (cached) return cached;
  const sp = () =>
    Promise.resolve({ husstand: householdId, aar: '2026', uge: '1' });
  const [overview, start, shop] = await Promise.all([
    OverviewPage({ searchParams: sp() }),
    UgeStartPage({ searchParams: sp() }),
    IndkoebPage({ searchParams: sp() }),
  ]);
  const merged: Partial<LivePlanActions> = {};
  for (const el of [overview, start, shop]) {
    Object.assign(merged, findActions(el) ?? {});
  }
  const required: Array<keyof LivePlanActions> = [
    'savePlanSettings',
    'choosePlanRecipe',
    'removePlanDish',
    'lockPlanWeek',
    'refreshShoppingList',
    'setShoppingLineChecked',
    'addShoppingExtra',
    'updateShoppingExtra',
    'removeShoppingExtra',
    'reorderShoppingLines',
  ];
  for (const key of required) {
    if (typeof merged[key] !== 'function') {
      throw new Error(`missing bound action ${key}`);
    }
  }
  const actions = merged as LivePlanActions;
  actionCache.set(householdId, actions);
  return actions;
}

beforeEach(() => {
  const dir = freshWorkspace();
  process.chdir(dir);
  process.env.GFAFFEL_DB_PATH = path.join(dir, 'test.db');
});

afterEach(() => {
  actionCache = new Map();
  try {
    const db = getDb();
    if (db.$client.open) db.close();
  } catch {
    // No connection was opened.
  }
  process.chdir(ORIGINAL_CWD);
  delete process.env.GFAFFEL_DB_PATH;
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeOffer(overrides: Record<string, unknown> = {}) {
  return {
    store: 'lidl' as const,
    itemKey: 'kylling',
    label: 'Kylling',
    priceOre: 3995 as number | null,
    validFrom: '2026-12-15',
    validTo: '2026-12-21',
    importedAt: '2026-12-15T08:00:00.000Z',
    source: 'manual' as const,
    sourceId: 'test',
    provenance: 'user-entered' as const,
    ...overrides,
  };
}

function addOffer(
  householdId: string,
  overrides: Partial<Parameters<ReturnType<typeof withHousehold>['offers']['upsert']>[0]> = {},
) {
  return withHousehold(householdId).offers.upsert({
    store: 'lidl',
    item_key: 'kylling',
    label: 'Kylling',
    price_ore: 3995,
    valid_from: '2026-12-15',
    valid_to: '2026-12-21',
    imported_at: '2026-12-15T08:00:00.000Z',
    source: 'manual',
    source_id: 'test-offer',
    provenance: 'user-entered',
    raw_json: null,
    ...overrides,
  });
}

function seedRecipe(
  householdId: string,
  name: string,
  ingredients: Array<{ name: string; qty: number; unit: string }>,
) {
  const scope = withHousehold(householdId);
  const row = scope.ownRecipes.create({
    name,
    servings: 4,
    minutes: 25,
    ingredients_json: JSON.stringify(
      ingredients.map((ing) => ({
        sid: `${name}-${ing.name}-${ing.unit}`,
        ...ing,
        allergenStatus: 'ukendt',
      })),
    ),
    base_json: JSON.stringify({ lidl: 0, rema: 0, kombi: 0, steps: [] }),
  });
  return row.id;
}

describe('durable live week: two households, ISO years, lock, extras, reorder, checks, reopen', () => {
  it('runs choose/swap/lock/extras/reorder/check across separate ISO weeks and survives reopening', async () => {
    migrate();
    const a = createHousehold('Live husstand A');
    const b = createHousehold('Live husstand B');

    withHousehold(a.id).setups.upsert({
      adults: 2,
      kids: 1,
      kid_name: 'Alma',
      zip: '2100',
      shops: JSON.stringify(['Lidl', 'REMA 1000']),
      protein: 'ingen præference',
    });
    withHousehold(b.id).setups.upsert({
      adults: 1,
      kids: 0,
      zip: '8000',
      shops: JSON.stringify(['REMA 1000']),
      protein: 'mere vegetar',
    });

    const aRec = seedRecipe(a.id, 'Kylling med løg', [
      { name: 'Kylling', qty: 2, unit: 'stk' },
      { name: 'Løg', qty: 1, unit: 'stk' },
    ]);
    const aRec2 = seedRecipe(a.id, 'Pasta med løg', [
      { name: 'Pasta', qty: 400, unit: 'g' },
      { name: 'Løg', qty: 1, unit: 'stk' },
    ]);
    const bRec = seedRecipe(b.id, 'B-kylling', [{ name: 'Kylling', qty: 1, unit: 'stk' }]);

    addOffer(a.id, { item_key: 'kylling', label: 'Kylling', price_ore: 3995 });
    addOffer(b.id, { store: 'rema', item_key: 'kylling', label: 'Kylling', price_ore: 3595 });

    /* Same week number 1 in two different ISO years. */
    const aYear = 2026;
    const bYear = 2025;
    const week = 1;

    const settingsA = await (await planActions(a.id)).savePlanSettings({
      year: aYear,
      week,
      days: ['man', 'tir', 'ons'],
      stores: ['lidl', 'rema'],
      store: 'lidl',
      remember: true,
    });
    expect(settingsA.ok).toBe(true);
    if (!settingsA.ok) throw new Error('expected ok');
    expect(settingsA.state.days).toEqual(['man', 'tir', 'ons']);
    expect(JSON.parse(withHousehold(a.id).setups.get()?.week_stores ?? '[]')).toEqual([
      'lidl',
      'rema',
    ]);

    const chosenMan = await (await planActions(a.id)).choosePlanRecipe({
      year: aYear,
      week,
      recipeId: aRec,
      dayKey: 'man',
    });
    expect(chosenMan.ok).toBe(true);
    if (!chosenMan.ok) throw new Error('expected ok');
    const manItemId = chosenMan.weekItem?.id;
    expect(manItemId).toBeTruthy();

    /* Swap the man dish: same row id, new recipe, unknown payload survives. */
    const existingManRow = withHousehold(a.id)
      .weekItems.list(chosenMan.weekItem?.weekId)
      .find((row) => row.id === manItemId);
    expect(existingManRow).toBeDefined();
    withHousehold(a.id).weekItems.update(manItemId as string, {
      payload: JSON.stringify({
        name: 'Kylling med løg',
        recipeId: aRec,
        embedded: { keep: true, list: [1, 2] },
      }),
    });
    const swapped = await (await planActions(a.id)).choosePlanRecipe({
      year: aYear,
      week,
      recipeId: aRec2,
      dayKey: 'man',
    });
    expect(swapped.ok).toBe(true);
    if (!swapped.ok) throw new Error('expected ok');
    expect(swapped.weekItem?.id).toBe(manItemId);
    const swappedRow = withHousehold(a.id).weekItems.getById(manItemId as string);
    expect(JSON.parse(swappedRow?.payload ?? '{}')).toEqual({
      name: 'Pasta med løg',
      recipeId: aRec2,
      embedded: { keep: true, list: [1, 2] },
    });

    /* Swap back to the first recipe so the snapshot contains 2 stk Kylling. */
    const swappedBack = await (await planActions(a.id)).choosePlanRecipe({
      year: aYear,
      week,
      recipeId: aRec,
      dayKey: 'man',
    });
    expect(swappedBack.ok).toBe(true);

    const chosenTue = await (await planActions(a.id)).choosePlanRecipe({
      year: aYear,
      week,
      recipeId: aRec2,
      dayKey: 'tir',
    });
    expect(chosenTue.ok).toBe(true);
    const chosenWed = await (await planActions(a.id)).choosePlanRecipe({
      year: aYear,
      week,
      recipeId: aRec2,
      dayKey: 'ons',
    });
    expect(chosenWed.ok).toBe(true);

    /* Household B plans the same week number in the previous ISO year. */
    const settingsB = await (await planActions(b.id)).savePlanSettings({
      year: bYear,
      week,
      days: ['tor'],
      stores: ['rema'],
      store: 'rema',
    });
    expect(settingsB.ok).toBe(true);
    const bChosen = await (await planActions(b.id)).choosePlanRecipe({
      year: bYear,
      week,
      recipeId: bRec,
      dayKey: 'tor',
    });
    expect(bChosen.ok).toBe(true);

    const lockA = await (await planActions(a.id)).lockPlanWeek({ year: aYear, week });
    expect(lockA.ok).toBe(true);
    if (!lockA.ok) throw new Error('expected ok');
    expect(lockA.state.status).toBe('locked');
    expect(lockA.state.shopping.itemCount).toBe(3);
    expect(lockA.state.shopping.lines.map((line) => [line.identity, line.qtyText])).toEqual([
      [ingredientIdentity('Kylling', 'stk'), '2 stk'],
      [ingredientIdentity('Løg', 'stk'), '3 stk'],
      [ingredientIdentity('Pasta', 'g'), '800 g'],
    ]);

    const lockB = await (await planActions(b.id)).lockPlanWeek({ year: bYear, week });
    expect(lockB.ok).toBe(true);
    if (!lockB.ok) throw new Error('expected ok');
    expect(lockB.state.shopping.lines.map((line) => line.identity)).toEqual([
      ingredientIdentity('Kylling', 'stk'),
    ]);

    /* Different week rows, different dish ids, no cross household rows. */
    const aWeek = withHousehold(a.id).weeks.getByYearWeek(aYear, week);
    const bWeek = withHousehold(b.id).weeks.getByYearWeek(bYear, week);
    expect(aWeek?.id).not.toBe(bWeek?.id);
    expect(withHousehold(b.id).weeks.list()).toHaveLength(1);
    expect(withHousehold(a.id).weeks.list()).toHaveLength(1);
    expect(withHousehold(b.id).weekItems.list(bWeek?.id)).toHaveLength(2); // dish + item

    /* Two extras, reorder, check one generated and one extra. */
    const addX1 = await (await planActions(a.id)).addShoppingExtra({
      year: aYear,
      week,
      id: 'extra-1',
      name: 'Citroner',
      qty: '3 stk',
      dept: 'groent',
    });
    expect(addX1.ok).toBe(true);
    const addX2 = await (await planActions(a.id)).addShoppingExtra({
      year: aYear,
      week,
      id: 'extra-2',
      name: 'Kaffe',
      dept: 'mejeri',
    });
    expect(addX2.ok).toBe(true);
    if (!addX2.ok) throw new Error('expected ok');
    const beforeReorder = addX2.state.shopping.lines.map((line) => ({
      rowId: line.rowId,
      identity: line.identity,
    }));
    expect(beforeReorder.map((l) => l.identity)).toEqual([
      ingredientIdentity('Kylling', 'stk'),
      ingredientIdentity('Løg', 'stk'),
      ingredientIdentity('Pasta', 'g'),
      'extra-1',
      'extra-2',
    ]);

    const reorderedIds = ['extra-2', 'extra-1', 'ing:pasta:g', 'ing:log:stk', 'ing:kylling:stk'];
    const reordered = await (await planActions(a.id)).reorderShoppingLines({
      year: aYear,
      week,
      orderedIdentities: reorderedIds,
    });
    expect(reordered.ok).toBe(true);
    if (!reordered.ok) throw new Error('expected ok');
    expect(reordered.state.shopping.lines.map((line) => line.identity)).toEqual(reorderedIds);
    const afterReorderRows = reordered.state.shopping.lines.map((line) => ({
      rowId: line.rowId,
      identity: line.identity,
    }));
    for (const line of beforeReorder) {
      expect(afterReorderRows.find((x) => x.identity === line.identity)?.rowId).toBe(line.rowId);
    }

    const checkedLine = await (await planActions(a.id)).setShoppingLineChecked({
      year: aYear,
      week,
      identity: ingredientIdentity('Kylling', 'stk'),
      checked: true,
    });
    expect(checkedLine.ok).toBe(true);
    const checkedExtra = await (await planActions(a.id)).setShoppingLineChecked({
      year: aYear,
      week,
      identity: 'extra-1',
      checked: true,
    });
    expect(checkedExtra.ok).toBe(true);
    if (!checkedExtra.ok) throw new Error('expected ok');
    expect(
      checkedExtra.state.shopping.lines
        .filter((line) => line.checked)
        .map((line) => line.identity)
        .sort(),
    ).toEqual([ingredientIdentity('Kylling', 'stk'), 'extra-1'].sort());

    /* Reopen the database file and read via the same scopes. */
    getDb().close();
    const reopenedA = withHousehold(a.id);
    const reopenedWeek = reopenedA.weeks.getByYearWeek(aYear, week);
    expect(reopenedWeek?.status).toBe('locked');
    const reopenedItems = reopenedA.weekItems.list(reopenedWeek?.id);
    const itemRows = reopenedItems.filter((row) => row.kind === 'item');
    const extraRows = reopenedItems.filter((row) => row.kind === 'extra');
    expect(itemRows).toHaveLength(3);
    expect(extraRows).toHaveLength(2);
    expect(itemRows.map((row) => row.id).sort()).toEqual(
      beforeReorder
        .filter((l) => l.identity.startsWith('ing:'))
        .map((l) => l.rowId)
        .sort(),
    );
    expect(itemRows.find((row) => row.item_id === ingredientIdentity('Kylling', 'stk')))
      .toMatchObject({ slot: 2, position: 4 });
    const checkedRow = reopenedItems.find((row) => row.id === itemRows.find((x) => x.item_id === ingredientIdentity('Kylling', 'stk'))?.id);
    expect(JSON.parse(checkedRow?.payload ?? '{}')).toMatchObject({
      qty: 2,
      unit: 'stk',
      checked: true,
    });
    expect(JSON.parse(extraRows.find((row) => row.item_id === 'extra-1')?.payload ?? '{}')).toMatchObject({
      name: 'Citroner',
      qty: '3 stk',
      checked: true,
    });
    expect(reopenedA.weeks.list()).toHaveLength(1);
    expect(withHousehold(b.id).weekItems.list(bWeek?.id)).toHaveLength(2);
  });

  it('rejects foreign ids and missing households without changing either household', async () => {
    migrate();
    const a = createHousehold('Isolation A');
    const b = createHousehold('Isolation B');
    const aRec = seedRecipe(a.id, 'A-ret', [{ name: 'Kylling', qty: 1, unit: 'stk' }]);
    const bRec = seedRecipe(b.id, 'B-ret', [{ name: 'Kylling', qty: 1, unit: 'stk' }]);

    await (await planActions(a.id)).savePlanSettings({
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
    });
    await (await planActions(a.id)).choosePlanRecipe({
      year: 2026,
      week: 1,
      recipeId: aRec,
      dayKey: 'man',
    });
    await (await planActions(a.id)).lockPlanWeek({ year: 2026, week: 1 });
    await (await planActions(a.id)).addShoppingExtra({
      year: 2026,
      week: 1,
      id: 'a-extra',
      name: 'A-vare',
    });
    await (await planActions(b.id)).savePlanSettings({
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
    });
    await (await planActions(b.id)).choosePlanRecipe({
      year: 2026,
      week: 1,
      recipeId: bRec,
      dayKey: 'man',
    });
    await (await planActions(b.id)).lockPlanWeek({ year: 2026, week: 1 });

    const snapshot = () =>
      JSON.stringify({
        a: {
          weeks: withHousehold(a.id).weeks.list(),
          items: withHousehold(a.id).weekItems.list(),
        },
        b: {
          weeks: withHousehold(b.id).weeks.list(),
          items: withHousehold(b.id).weekItems.list(),
        },
      });
    const before = snapshot();

    /* B's action cannot pick A's recipe. */
    const foreignRecipe = await (await planActions(b.id)).choosePlanRecipe({
      year: 2026,
      week: 1,
      recipeId: aRec,
      dayKey: 'man',
    });
    expect(foreignRecipe.ok).toBe(false);

    /* A's shopping actions cannot touch B's identity/year rows. */
    const foreignCheck = await (await planActions(a.id)).setShoppingLineChecked({
      year: 2026,
      week: 1,
      identity: 'a-extra-missing',
      checked: true,
    });
    expect(foreignCheck.ok).toBe(false);
    const bWeek = withHousehold(b.id).weeks.getByYearWeek(2026, 1);
    const bExtra = withHousehold(b.id).weekItems.create({
      week_id: bWeek?.id as string,
      kind: 'extra',
      slot: 0,
      position: 1,
      item_id: 'b-extra',
      payload: JSON.stringify({
        id: 'b-extra',
        name: 'B-vare',
        qty: '',
        dept: 'groent',
        custom: true,
        tag: '',
        use: [],
        checked: false,
      }),
    });
    const beforeForeignRow = snapshot();
    const foreignCheck2 = await (await planActions(a.id)).setShoppingLineChecked({
      year: 2026,
      week: 1,
      identity: 'b-extra',
      checked: true,
    });
    expect(foreignCheck2.ok).toBe(false);
    expect(withHousehold(b.id).weekItems.getById(bExtra.id)).toBeDefined();
    expect(snapshot()).toBe(beforeForeignRow);

    const foreignUpdate = await (await planActions(a.id)).updateShoppingExtra({
      year: 2026,
      week: 1,
      id: 'b-extra',
      patch: { name: 'Stjålet' },
    });
    expect(foreignUpdate.ok).toBe(false);
    expect(snapshot()).toBe(beforeForeignRow);

    const unknownHousehold = await (await planActions(a.id)).lockPlanWeek({
      year: 2026,
      week: 1,
      householdId: 'findes-ikke',
    } as unknown as Parameters<LivePlanActions['lockPlanWeek']>[0]);
    expect(unknownHousehold.ok).toBe(false);
    expect(snapshot()).toBe(beforeForeignRow);

    /* Wrong year with same week number does not reach A's 2026 week. */
    const wrongYearCheck = await (await planActions(a.id)).setShoppingLineChecked({
      year: 2025,
      week: 1,
      identity: 'a-extra',
      checked: true,
    });
    expect(wrongYearCheck.ok).toBe(false);
    expect(snapshot()).toBe(beforeForeignRow);

    /* Sanity: before was not changed by any rejected write. */
    expect(before).toContain('A-ret');
  });

  it('GET routes with zero households create no household or week rows', async () => {
    migrate();
    expect(listHouseholds()).toHaveLength(0);
    await OverviewPage({ searchParams: Promise.resolve({}) });
    await IndkoebPage({ searchParams: Promise.resolve({}) });
    await UgeStartPage({ searchParams: Promise.resolve({}) });
    expect(listHouseholds()).toHaveLength(0);
    const count = (t: string) =>
      (getDb().$client.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get() as { c: number }).c;
    expect(count('weeks')).toBe(0);
    expect(count('week_items')).toBe(0);
    /* Source-level proof for all three live routes: no implicit creation
       and no prototype seed/localStorage fallback. */
    for (const rel of ['app/page.tsx', 'app/indkoeb/page.tsx', 'app/uge/start/page.tsx']) {
      const source = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      expect(source).not.toContain('ensureHousehold');
      expect(source).not.toContain('seedWeek');
      expect(source).not.toContain('setup0');
      expect(source).not.toContain('loadActiveWeek');
      expect(source).not.toContain('listHouseholds()[0]');
      expect(source).toContain('resolveHouseholdSelection');
    }
    expect(listHouseholds()).toHaveLength(0);
    const weeks = (getDb().$client.prepare('SELECT COUNT(*) AS c FROM weeks').get() as { c: number }).c;
    expect(weeks).toBe(0);
  });
});

describe('snapshot independence, refresh by stable identity, payload merge and double submits', () => {
  it('keeps snapshot/checks after recipe edit/delete, refreshes by identity and preserves extras/unknown fields', async () => {
    migrate();
    const a = createHousehold('Refresh husstand');
    const rec = seedRecipe(a.id, 'Ret', [
      { name: 'Kylling', qty: 2, unit: 'stk' },
      { name: 'Løg', qty: 1, unit: 'stk' },
      { name: 'Pasta', qty: 400, unit: 'g' },
    ]);
    await (await planActions(a.id)).savePlanSettings({
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
    });
    await (await planActions(a.id)).choosePlanRecipe({
      year: 2026,
      week: 1,
      recipeId: rec,
      dayKey: 'man',
    });
    const lock = await (await planActions(a.id)).lockPlanWeek({ year: 2026, week: 1 });
    expect(lock.ok).toBe(true);
    if (!lock.ok) throw new Error('expected ok');
    await (await planActions(a.id)).addShoppingExtra({
      year: 2026,
      week: 1,
      id: 'extra-x',
      name: 'Blomster',
    });

    const kyllingId = ingredientIdentity('Kylling', 'stk');
    const logId = ingredientIdentity('Løg', 'stk');
    const pastaId = ingredientIdentity('Pasta', 'g');
    await (await planActions(a.id)).setShoppingLineChecked({
      year: 2026,
      week: 1,
      identity: kyllingId,
      checked: true,
    });
    await (await planActions(a.id)).setShoppingLineChecked({
      year: 2026,
      week: 1,
      identity: logId,
      checked: true,
    });
    await (await planActions(a.id)).setShoppingLineChecked({
      year: 2026,
      week: 1,
      identity: 'extra-x',
      checked: true,
    });

    const week = withHousehold(a.id).weeks.getByYearWeek(2026, 1);
    const rowsBefore = withHousehold(a.id).weekItems.list(week?.id);
    const kyllingRow = rowsBefore.find((row) => row.item_id === kyllingId);
    const logRow = rowsBefore.find((row) => row.item_id === logId);
    const pastaRow = rowsBefore.find((row) => row.item_id === pastaId);
    const extraRow = rowsBefore.find((row) => row.item_id === 'extra-x');
    expect(kyllingRow && logRow && pastaRow && extraRow).toBeTruthy();

    /* Unknown and embedded payload fields on generated and extra lines. */
    withHousehold(a.id).weekItems.update(kyllingRow!.id, {
      payload: JSON.stringify({
        ...JSON.parse(kyllingRow!.payload),
        unknownNote: 'bevar mig',
        nested: { a: 1, b: [2, 3] },
      }),
    });
    withHousehold(a.id).weekItems.update(extraRow!.id, {
      payload: JSON.stringify({
        ...JSON.parse(extraRow!.payload),
        unknownExtra: 'også bevar mig',
        nested: { keep: true },
      }),
    });

    /* One-field extra update preserves unknown/nested fields and id. */
    const updatedExtra = await (await planActions(a.id)).updateShoppingExtra({
      year: 2026,
      week: 1,
      id: 'extra-x',
      patch: { name: 'Blomster og citroner' },
    });
    expect(updatedExtra.ok).toBe(true);
    const extraAfter = withHousehold(a.id).weekItems.getById(extraRow!.id);
    expect(extraAfter?.item_id).toBe('extra-x');
    expect(JSON.parse(extraAfter?.payload ?? '{}')).toMatchObject({
      id: 'extra-x',
      name: 'Blomster og citroner',
      checked: true,
      unknownExtra: 'også bevar mig',
      nested: { keep: true },
    });

    /* Editing the recipe changes the plan but not the locked snapshot. */
    const recipeRow = withHousehold(a.id).ownRecipes.getById(rec);
    const form = rowToForm(recipeRow!);
    const edited = await saveOwnRecipe({
      id: rec,
      name: form.name,
      servings: form.servings,
      minutes: form.minutes,
      ingredients: [
        { sid: form.ingredients[0].sid, name: 'Kylling', qty: 3, unit: 'stk' },
        { sid: form.ingredients[1].sid, name: 'Løg', qty: 1, unit: 'stk' },
        { name: 'Tomat', qty: 2, unit: 'stk' },
      ],
      steps: [{ title: 'Kog', description: 'Kog det.' }],
    });
    expect(edited.ok).toBe(true);

    const afterEdit = await loadLiveWeek(a.id, 2026, 1, { today: '2026-12-16' });
    expect(afterEdit.shopping.changedPlan).toBe(true);
    expect(
      afterEdit.shopping.lines.map((line) => ({
        identity: line.identity,
        qty: line.qtyText,
        checked: line.checked,
        rowId: line.rowId,
      })),
    ).toContainEqual({
      identity: kyllingId,
      qty: '2 stk',
      checked: true,
      rowId: kyllingRow!.id,
    });
    expect(afterEdit.shopping.lines.some((line) => line.identity === ingredientIdentity('Tomat', 'stk'))).toBe(false);

    /* Explicit refresh: unchanged checks kept, changed qty resets check,
       new line added, obsolete line removed, extras and unknown fields kept. */
    const refreshed = await (await planActions(a.id)).refreshShoppingList({
      year: 2026,
      week: 1,
    });
    expect(refreshed.ok).toBe(true);
    if (!refreshed.ok) throw new Error('expected ok');
    expect(refreshed.state.shopping.changedPlan).toBe(false);
    const byId = new Map(refreshed.state.shopping.lines.map((line) => [line.identity, line]));
    expect(byId.get(kyllingId)).toMatchObject({
      rowId: kyllingRow!.id,
      qtyText: '3 stk',
      checked: false,
    });
    expect(byId.get(logId)).toMatchObject({
      rowId: logRow!.id,
      qtyText: '1 stk',
      checked: true,
    });
    expect(byId.has(pastaId)).toBe(false);
    expect(byId.get(ingredientIdentity('Tomat', 'stk'))).toMatchObject({
      qtyText: '2 stk',
      checked: false,
    });
    expect(byId.get('extra-x')).toMatchObject({
      rowId: extraRow!.id,
      name: 'Blomster og citroner',
      checked: true,
    });
    const kyllingAfterRefresh = withHousehold(a.id).weekItems.getById(kyllingRow!.id);
    expect(JSON.parse(kyllingAfterRefresh?.payload ?? '{}')).toMatchObject({
      unknownNote: 'bevar mig',
      nested: { a: 1, b: [2, 3] },
      checked: false,
      qty: 3,
    });
    const extraAfterRefresh = withHousehold(a.id).weekItems.getById(extraRow!.id);
    expect(JSON.parse(extraAfterRefresh?.payload ?? '{}')).toMatchObject({
      unknownExtra: 'også bevar mig',
      nested: { keep: true },
      checked: true,
    });
    expect(withHousehold(a.id).weekItems.getById(pastaRow!.id)).toBeNull();

    /* Deleting the recipe removes the dish row but keeps the snapshot and
       checks until the explicit refresh. */
    const deleted = await deleteOwnRecipe(rec);
    expect(deleted.ok).toBe(true);
    const afterDelete = await loadLiveWeek(a.id, 2026, 1, { today: '2026-12-16' });
    expect(afterDelete.shopping.changedPlan).toBe(true);
    expect(afterDelete.shopping.lines.map((l) => l.identity)).toContain('extra-x');
    expect(afterDelete.shopping.lines.map((l) => l.identity)).toContain(kyllingId);
    const refreshAfterDelete = await (await planActions(a.id)).refreshShoppingList({
      year: 2026,
      week: 1,
    });
    expect(refreshAfterDelete.ok).toBe(true);
    if (!refreshAfterDelete.ok) throw new Error('expected ok');
    expect(refreshAfterDelete.state.shopping.changedPlan).toBe(false);
    expect(refreshAfterDelete.state.shopping.lines.map((l) => l.identity)).toEqual(['extra-x']);
    expect(refreshAfterDelete.state.shopping.lines[0].checked).toBe(true);
  });

  it('rejects locking when a selected night has no own recipe and writes no snapshot', async () => {
    migrate();
    const a = createHousehold('Ufuldstændig husstand');
    const rec = seedRecipe(a.id, 'Ret', [{ name: 'Kylling', qty: 1, unit: 'stk' }]);
    await (await planActions(a.id)).savePlanSettings({
      year: 2026,
      week: 1,
      days: ['man', 'tir'],
      stores: ['lidl'],
    });
    await (await planActions(a.id)).choosePlanRecipe({
      year: 2026,
      week: 1,
      recipeId: rec,
      dayKey: 'man',
    });
    const beforeItems = withHousehold(a.id).weekItems.list();
    const locked = await (await planActions(a.id)).lockPlanWeek({ year: 2026, week: 1 });
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.fieldErrors.day).toBeTruthy();
    const week = withHousehold(a.id).weeks.getByYearWeek(2026, 1);
    expect(week?.status).not.toBe('locked');
    expect(withHousehold(a.id).weekItems.list()).toEqual(beforeItems);
  });

  it('guards double submits for lock and add-extra without duplicating rows', async () => {
    migrate();
    const a = createHousehold('Dobbelt husstand');
    const rec = seedRecipe(a.id, 'Ret', [{ name: 'Kylling', qty: 1, unit: 'stk' }]);
    await (await planActions(a.id)).savePlanSettings({
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
    });
    await (await planActions(a.id)).choosePlanRecipe({
      year: 2026,
      week: 1,
      recipeId: rec,
      dayKey: 'man',
    });

    const [first, second] = await Promise.all([
      (await planActions(a.id)).lockPlanWeek({ year: 2026, week: 1 }),
      (await planActions(a.id)).lockPlanWeek({ year: 2026, week: 1 }),
    ]);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) throw new Error('expected ok');
    const lockedWeek = withHousehold(a.id).weeks.getByYearWeek(2026, 1);
    expect(withHousehold(a.id).weekItems.list(lockedWeek?.id)).toHaveLength(2); // dish + one item
    expect([first.alreadyLocked, second.alreadyLocked].filter(Boolean).length).toBe(1);

    const idsBefore = withHousehold(a.id)
      .weekItems.list(lockedWeek?.id)
      .map((row) => row.id)
      .sort();
    const third = await (await planActions(a.id)).lockPlanWeek({ year: 2026, week: 1 });
    expect(third.ok).toBe(true);
    expect(
      withHousehold(a.id)
        .weekItems.list(lockedWeek?.id)
        .map((row) => row.id)
        .sort(),
    ).toEqual(idsBefore);

    const [x1, x2] = await Promise.all([
      (await planActions(a.id)).addShoppingExtra({
        year: 2026,
        week: 1,
        id: 'same-id',
        name: 'Kaffe',
      }),
      (await planActions(a.id)).addShoppingExtra({
        year: 2026,
        week: 1,
        id: 'same-id',
        name: 'Kaffe',
      }),
    ]);
    expect(x1.ok).toBe(true);
    expect(x2.ok).toBe(true);
    const extras = withHousehold(a.id)
      .weekItems.list(lockedWeek?.id)
      .filter((row) => row.kind === 'extra');
    expect(extras).toHaveLength(1);

    const rejectedDouble = await (await planActions(a.id)).addShoppingExtra({
      year: 2026,
      week: 1,
      id: 'same-id',
      name: 'Kaffe',
    });
    expect(rejectedDouble.ok).toBe(true);
    expect(
      withHousehold(a.id)
        .weekItems.list(lockedWeek?.id)
        .filter((row) => row.kind === 'extra'),
    ).toHaveLength(1);
  });

  it('removing a plan dish after lock leaves snapshot and warning until refresh', async () => {
    migrate();
    const a = createHousehold('Fjern ret husstand');
    const rec = seedRecipe(a.id, 'Ret', [{ name: 'Kylling', qty: 1, unit: 'stk' }]);
    await (await planActions(a.id)).savePlanSettings({
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
    });
    await (await planActions(a.id)).choosePlanRecipe({
      year: 2026,
      week: 1,
      recipeId: rec,
      dayKey: 'man',
    });
    await (await planActions(a.id)).lockPlanWeek({ year: 2026, week: 1 });
    const removed = await (await planActions(a.id)).removePlanDish({
      year: 2026,
      week: 1,
      dayKey: 'man',
    });
    expect(removed.ok).toBe(true);
    if (!removed.ok) throw new Error('expected ok');
    expect(removed.state.shopping.changedPlan).toBe(true);
    expect(removed.state.shopping.itemCount).toBe(1);
    expect(removed.state.shopping.lines[0].identity).toBe(ingredientIdentity('Kylling', 'stk'));
  });
});

describe('pricing at a fixed date: integer øre, expired/future/foreign offers, unknown total', () => {
  it('uses only the valid own offer for today, reports source/date and keeps missing or ambiguous prices unknown', async () => {
    migrate();
    const a = createHousehold('Pris husstand A');
    const b = createHousehold('Pris husstand B');
    const today = '2026-12-15';

    addOffer(a.id, {
      store: 'lidl',
      item_key: 'kylling',
      label: 'Kylling',
      price_ore: 3995,
      valid_from: '2026-12-15',
      valid_to: '2026-12-21',
      source: 'manual',
      provenance: 'user-entered',
      imported_at: '2026-12-15T08:00:00.000Z',
    });
    /* Expired price for the same item: must never count. */
    addOffer(a.id, {
      store: 'lidl',
      item_key: 'kylling',
      label: 'Kylling',
      price_ore: 1995,
      valid_from: '2026-12-08',
      valid_to: '2026-12-14',
      source: 'json',
      provenance: 'user-imported',
      imported_at: '2026-12-08T08:00:00.000Z',
    });
    /* Future price for the same item: must not count on 15 Dec either. */
    addOffer(a.id, {
      store: 'lidl',
      item_key: 'kylling',
      label: 'Kylling',
      price_ore: 1000,
      valid_from: '2026-12-16',
      valid_to: '2026-12-22',
      source: 'manual',
      provenance: 'user-entered',
      imported_at: '2026-12-15T09:00:00.000Z',
    });
    /* Foreign household's valid offer: never visible to A. */
    addOffer(b.id, {
      store: 'lidl',
      item_key: 'kylling',
      label: 'Kylling',
      price_ore: 500,
      valid_from: '2026-12-15',
      valid_to: '2026-12-21',
    });
    /* Offer without a price: unknown, never 0. */
    addOffer(a.id, {
      store: 'lidl',
      item_key: 'log',
      label: 'Løg',
      price_ore: null,
      valid_from: '2026-12-15',
      valid_to: '2026-12-21',
    });
    /* Weight unit with a valid offer still has ambiguous amount (no pack
       size is assumed), so it is unknown. */
    addOffer(a.id, {
      store: 'lidl',
      item_key: 'pasta',
      label: 'Pasta',
      price_ore: 1295,
      valid_from: '2026-12-15',
      valid_to: '2026-12-21',
    });
    /* A valid offer cannot rescue an unstated amount (qty 0). */
    addOffer(a.id, {
      store: 'lidl',
      item_key: 'ris',
      label: 'Ris',
      price_ore: 1000,
      valid_from: '2026-12-15',
      valid_to: '2026-12-21',
    });

    const rec = seedRecipe(a.id, 'Prisret', [
      { name: 'Kylling', qty: 2, unit: 'stk' },
      { name: 'Løg', qty: 1, unit: 'stk' },
      { name: 'Pasta', qty: 400, unit: 'g' },
      { name: 'Ris', qty: 0, unit: 'stk' },
    ]);
    await (await planActions(a.id)).savePlanSettings({
      year: 2026,
      week: 51,
      days: ['man'],
      stores: ['lidl'],
      store: 'lidl',
    });
    await (await planActions(a.id)).choosePlanRecipe({
      year: 2026,
      week: 51,
      recipeId: rec,
      dayKey: 'man',
    });
    await (await planActions(a.id)).lockPlanWeek({ year: 2026, week: 51 });

    const state = loadLiveWeek(a.id, 2026, 51, { today });
    expect(state.shopping.today).toBe(today);
    const line = (identity: string) => state.shopping.lines.find((l) => l.identity === identity)!;
    const kylling = line(ingredientIdentity('Kylling', 'stk'));
    expect(kylling.price.status).toBe('known');
    expect(kylling.price.totalOre).toBe(7990); // 3995 * 2 in integer øre
    expect(Number.isInteger(kylling.price.totalOre)).toBe(true);
    expect(kylling.price.offer).toMatchObject({
      store: 'lidl',
      validFrom: '2026-12-15',
      validTo: '2026-12-21',
      source: 'manual',
      provenance: 'user-entered',
    });
    /* The expired 1995 and foreign 500 prices did not win. */
    expect(kylling.price.totalOre).not.toBe(3990);
    expect(kylling.price.totalOre).not.toBe(1000);

    const log = line(ingredientIdentity('Løg', 'stk'));
    expect(log.price.status).toBe('unknown');
    expect(log.price.reason).toBe('offer-without-price');
    expect(log.price.totalOre).toBeNull();
    expect(log.price.offer).toMatchObject({
      validFrom: '2026-12-15',
      validTo: '2026-12-21',
      source: 'manual',
    });

    const pasta = line(ingredientIdentity('Pasta', 'g'));
    expect(pasta.price.status).toBe('unknown');
    expect(pasta.price.reason).toBe('ambiguous-amount');
    expect(pasta.price.totalOre).toBeNull();
    expect(pasta.price.offer?.validFrom).toBe('2026-12-15');

    const ris = line(ingredientIdentity('Ris', 'stk'));
    expect(ris.price.status).toBe('unknown');
    expect(ris.price.reason).toBe('ambiguous-amount');
    expect(ris.price.totalOre).toBeNull();

    /* Whole shopping list has an unknown total (not 0), while the known
       part is the valid offer's 79,90 kr. */
    expect(state.shopping.totalOre).toBeNull();
    expect(state.shopping.unknownCount).toBe(3);
    expect(state.shopping.knownTotalOre).toBe(7990);
    expect(formatOre(7990)).toBe('79,90');
    expect(formatOre(null)).toBe('Ukendt');

    /* Pure integer øre arithmetic is independent of float formatting. */
    const pure = priceShoppingList(
      [
        { name: 'Kylling', qty: 3, unit: 'stk' },
        { name: 'Sæbe', qty: 2, unit: 'stk' },
      ],
      [
        makeOffer({
          store: 'lidl',
          itemKey: 'kylling',
          label: 'Kylling',
          priceOre: 1295,
          validFrom: today,
          validTo: today,
          source: 'manual',
          provenance: 'user-entered',
        }),
        makeOffer({
          store: 'lidl',
          itemKey: 'sæbe',
          label: 'Sæbe',
          priceOre: 750,
          validFrom: today,
          validTo: today,
          source: 'manual',
          provenance: 'user-entered',
        }),
      ],
      today,
      'lidl',
    );
    expect(pure.totalOre).toBe(1295 * 3 + 750 * 2);
    expect(pure.totalOre).toBe(5385);
    expect(Number.isInteger(pure.totalOre)).toBe(true);

    /* A single expired offer yields unknown, never its old price. */
    const onlyExpired = priceShoppingLine(
      { name: 'Kylling', qty: 2, unit: 'stk' },
      [
        makeOffer({
          store: 'lidl',
          itemKey: 'kylling',
          label: 'Kylling',
          priceOre: 1995,
          validFrom: '2026-12-08',
          validTo: '2026-12-14',
          source: 'manual',
          provenance: 'user-entered',
        }),
      ],
      today,
      'lidl',
    );
    expect(onlyExpired.status).toBe('unknown');
    expect(onlyExpired.totalOre).toBeNull();
    expect(onlyExpired.unitPriceOre).toBeNull();
    expect(onlyExpired.offer).toBeNull();

    /* Foreign offers never reach A's pricing function through scope. */
    const bState = loadLiveWeek(b.id, 2026, 51, { today });
    expect(bState.shopping.lines).toEqual([]);
  });

  it('planned-week offers are read for the planned ISO week, not today', async () => {
    migrate();
    const a = createHousehold('Planuge husstand');
    addOffer(a.id, {
      store: 'lidl',
      item_key: 'kylling',
      label: 'Kylling',
      price_ore: 3995,
      valid_from: '2025-12-29',
      valid_to: '2026-01-04',
    });
    const state = loadLiveWeek(a.id, 2026, 1, { today: '2026-12-15' });
    expect(state.offers).toHaveLength(1);
    expect(state.range).toEqual({ from: '2025-12-29', to: '2026-01-04' });
  });
});

describe('future-only offers stay visible as metadata without contributing a price', () => {
  it('shows the future offer dates/source explicitly and keeps the total unknown', async () => {
    migrate();
    const a = createHousehold('Fremtidig tilbud husstand');
    const today = '2026-12-15';
    addOffer(a.id, {
      store: 'lidl',
      item_key: 'kylling',
      label: 'Kylling',
      price_ore: 1000,
      valid_from: '2026-12-16',
      valid_to: '2026-12-22',
      source: 'manual',
      provenance: 'user-entered',
      imported_at: '2026-12-15T09:00:00.000Z',
    });
    const rec = seedRecipe(a.id, 'Fremtidsret', [
      { name: 'Kylling', qty: 2, unit: 'stk' },
    ]);
    await (await planActions(a.id)).savePlanSettings({
      year: 2026,
      week: 51,
      days: ['man'],
      stores: ['lidl'],
      store: 'lidl',
    });
    await (await planActions(a.id)).choosePlanRecipe({
      year: 2026,
      week: 51,
      recipeId: rec,
      dayKey: 'man',
    });
    await (await planActions(a.id)).lockPlanWeek({ year: 2026, week: 51 });

    const state = loadLiveWeek(a.id, 2026, 51, { today });
    const line = state.shopping.lines.find(
      (l) => l.identity === ingredientIdentity('Kylling', 'stk'),
    )!;
    expect(line.price.status).toBe('unknown');
    expect(line.price.reason).toBe('not-current');
    expect(line.price.totalOre).toBeNull();
    expect(line.price.unitPriceOre).toBeNull();
    expect(line.price.offer).toMatchObject({
      store: 'lidl',
      label: 'Kylling',
      validFrom: '2026-12-16',
      validTo: '2026-12-22',
      source: 'manual',
      provenance: 'user-entered',
    });
    /* Not active yet: the total is unknown, never 0 and never the future price. */
    expect(state.shopping.totalOre).toBeNull();
    expect(state.shopping.knownTotalOre).toBe(0);
    expect(state.shopping.unknownCount).toBe(1);
  });
});

describe('round-2 action boundary: forged household payloads are rejected', () => {
  it('rejects a forged B householdId from A with valid B data and returns or changes no B state', async () => {
    migrate();
    const a = createHousehold('Grifte A');
    const b = createHousehold('Grifte B');
    const aRec = seedRecipe(a.id, 'A-ret', [{ name: 'Kylling', qty: 1, unit: 'stk' }]);
    const bRec = seedRecipe(b.id, 'B-ret', [{ name: 'Kylling', qty: 3, unit: 'stk' }]);
    addOffer(b.id, {
      store: 'lidl',
      item_key: 'kylling',
      label: 'Kylling',
      price_ore: 2500,
      valid_from: '2026-12-15',
      valid_to: '2026-12-21',
    });

    await (await planActions(a.id)).savePlanSettings({
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
      store: 'lidl',
    });
    await (await planActions(a.id)).choosePlanRecipe({
      year: 2026,
      week: 1,
      recipeId: aRec,
      dayKey: 'man',
    });
    await (await planActions(a.id)).lockPlanWeek({ year: 2026, week: 1 });
    await (await planActions(a.id)).addShoppingExtra({
      year: 2026,
      week: 1,
      id: 'a-extra',
      name: 'A-vare',
    });

    /* B has complete valid data in the same ISO week and another week. */
    await (await planActions(b.id)).savePlanSettings({
      year: 2026,
      week: 1,
      days: ['man'],
      stores: ['lidl'],
      store: 'lidl',
    });
    await (await planActions(b.id)).choosePlanRecipe({
      year: 2026,
      week: 1,
      recipeId: bRec,
      dayKey: 'man',
    });
    await (await planActions(b.id)).lockPlanWeek({ year: 2026, week: 1 });
    const bExtra = await (await planActions(b.id)).addShoppingExtra({
      year: 2026,
      week: 1,
      id: 'b-extra',
      name: 'B-vare',
    });
    expect(bExtra.ok).toBe(true);
    if (!bExtra.ok) throw new Error('expected ok');

    const snapshot = (id: string) =>
      JSON.stringify({
        setups: withHousehold(id).setups.get(),
        recipes: withHousehold(id).ownRecipes.list(),
        offers: withHousehold(id).offers.list(),
        weeks: withHousehold(id).weeks.list(),
        items: withHousehold(id).weekItems.list(),
      });
    const bBefore = snapshot(b.id);
    const aBefore = snapshot(a.id);
    const bItems = withHousehold(b.id).weekItems.list();
    const bExtraRowId = bItems.find((row) => row.kind === 'extra')?.item_id ?? '';
    const bDishDay = bItems.find((row) => row.kind === 'dish')?.day_key ?? 'man';

    const actionsA = await planActions(a.id);
    const forgedBase = { year: 2026, week: 1, householdId: b.id };
    const forgedCalls: Array<[string, Promise<unknown>]> = [
      ['savePlanSettings', actionsA.savePlanSettings({ ...forgedBase, days: ['tir'], stores: ['lidl'] } as never)],
      ['choosePlanRecipe', actionsA.choosePlanRecipe({ ...forgedBase, recipeId: bRec, dayKey: 'tir' } as never)],
      ['removePlanDish', actionsA.removePlanDish({ ...forgedBase, dayKey: bDishDay } as never)],
      ['lockPlanWeek', actionsA.lockPlanWeek({ ...forgedBase } as never)],
      ['refreshShoppingList', actionsA.refreshShoppingList({ ...forgedBase } as never)],
      ['setShoppingLineChecked', actionsA.setShoppingLineChecked({ ...forgedBase, identity: 'b-extra', checked: false } as never)],
      ['addShoppingExtra', actionsA.addShoppingExtra({ ...forgedBase, id: 'forged-extra', name: 'Stjålet' } as never)],
      ['updateShoppingExtra', actionsA.updateShoppingExtra({ ...forgedBase, id: bExtraRowId, patch: { name: 'Stjålet' } } as never)],
      ['removeShoppingExtra', actionsA.removeShoppingExtra({ ...forgedBase, id: bExtraRowId } as never)],
      ['reorderShoppingLines', actionsA.reorderShoppingLines({ ...forgedBase, orderedIdentities: ['b-extra'] } as never)],
    ];
    for (const [name, call] of forgedCalls) {
      const result = (await call) as { ok: boolean; fieldErrors?: Record<string, string>; state?: unknown };
      expect(result.ok, name).toBe(false);
      expect(result.fieldErrors?.household, name).toBeTruthy();
      expect('state' in result, name).toBe(false);
      expect(JSON.stringify(result)).not.toContain(b.id);
    }
    expect(snapshot(b.id)).toBe(bBefore);
    expect(snapshot(a.id)).toBe(aBefore);

    /* The old /opskrifter options payload is rejected too and cannot reach B. */
    const forgedChoose = await chooseRecipeForDay(
      bRec,
      'tir',
      { householdId: b.id } as never,
    );
    expect(forgedChoose.ok).toBe(false);
    expect(snapshot(b.id)).toBe(bBefore);
    expect(snapshot(a.id)).toBe(aBefore);
  });
});

describe('derivation and merge helpers stay on stable identities', () => {
  it('derives by name+unit, merges only on identity and resets checks on changed quantity', () => {
    const derived = deriveShoppingLines([
      {
        recipeId: 'r1',
        recipeName: 'R1',
        ingredients: [
          { name: 'Løg', qty: 1, unit: 'stk' },
          { name: 'Kylling', qty: 2, unit: 'stk' },
        ],
      },
      {
        recipeId: 'r2',
        recipeName: 'R2',
        ingredients: [
          { name: 'Loeg', qty: 1, unit: 'stk' }, // different normalised name
          { name: 'Løg', qty: 1, unit: 'stk' },
        ],
      },
    ]);
    expect(derived).toHaveLength(3);
    const log = derived.find((d) => d.identity === ingredientIdentity('Løg', 'stk'))!;
    expect(log.qty).toBe(2);
    expect(log.sourceRecipeIds).toEqual(['r1', 'r2']);

    const previous = [
      {
        v: 1 as const,
        identity: log.identity,
        name: 'Løg',
        qty: 2,
        unit: 'stk',
        qtyLabel: '2 stk',
        checked: true,
        sourceRecipeIds: ['r1'],
        unknownField: { nested: true },
      },
    ];
    const unchanged = mergeSnapshotWithDerived(derived, previous);
    expect(unchanged.changed).toBe(true); // other lines are new
    const sameLine = unchanged.lines.find((l) => l.identity === log.identity)!;
    expect(sameLine.checked).toBe(true);
    expect((sameLine as Record<string, unknown>).unknownField).toEqual({ nested: true });

    const changed = mergeSnapshotWithDerived(
      deriveShoppingLines([
        { recipeId: 'r1', recipeName: 'R1', ingredients: [{ name: 'Løg', qty: 3, unit: 'stk' }] },
      ]),
      previous,
    );
    expect(changed.changed).toBe(true);
    expect(changed.lines[0].qty).toBe(3);
    expect(changed.lines[0].checked).toBe(false);
    expect((changed.lines[0] as Record<string, unknown>).unknownField).toEqual({ nested: true });
  });
});
