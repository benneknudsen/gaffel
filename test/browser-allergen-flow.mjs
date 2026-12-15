#!/usr/bin/env node
// Standalone browser verification for issue #27 (allergen policy).
// No dependency is added to the repo: Playwright is supplied externally,
// same convention as test/browser-overflow.mjs:
//
//   PLAYWRIGHT_PATH=/abs/path/to/playwright BASE_URL=http://127.0.0.1:3123 \
//     SCREENSHOTS_DIR=/tmp/gaffel-allergen-shots \
//     node test/browser-allergen-flow.mjs
//
// It expects a scratch server started with a fresh GFAFFEL_DB_PATH and drives
// only synthetic, non-personal data through the real UI.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function loadPlaywright(modulePath) {
  const resolved = path.isAbsolute(modulePath) ? modulePath : path.resolve(process.cwd(), modulePath);
  const loaded = require(resolved);
  const chromium = loaded.chromium || loaded.default?.chromium;
  if (!chromium) throw new Error(`Playwright module at ${modulePath} has no chromium export`);
  return chromium;
}

function arg(name, fallback = '') {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return fallback;
}

const playwrightPath = arg('playwright', process.env.PLAYWRIGHT_PATH || '');
const baseUrl = arg('base-url', process.env.BASE_URL || '');
const screenshotsDir = arg(
  'screenshots-dir',
  process.env.SCREENSHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-allergen-shots-')),
);
if (!playwrightPath || !baseUrl) {
  throw new Error('Missing --playwright/PLAYWRIGHT_PATH or --base-url/BASE_URL');
}
fs.mkdirSync(screenshotsDir, { recursive: true });

const chromium = loadPlaywright(playwrightPath);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(15000);
let shotCount = 0;

function log(msg) {
  console.log(`[allergen-browser] ${msg}`);
}

async function shot(name) {
  shotCount += 1;
  const file = path.join(screenshotsDir, `${String(shotCount).padStart(2, '0')}-${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT FAILED: ${message}`);
}

async function settle(ms = 450) {
  await page.waitForTimeout(ms);
}

async function clickAllergen(id, checked) {
  const box = page.locator(`#allergen-${id}`);
  if (checked) await box.check({ force: true });
  else await box.uncheck({ force: true });
}

async function saveSetup({ milk, gluten }) {
  await page.goto(`${baseUrl}/setup`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#allergen-Mælk', { state: 'attached' });
  await clickAllergen('Mælk', milk);
  await clickAllergen('Gluten', gluten);
  await page.getByRole('button', { name: 'Næste: butikker' }).click();
  const zip = page.locator('#zip');
  if ((await zip.inputValue()) !== '8600') await zip.fill('8600');
  if (!(await page.locator('#shop-0').isChecked())) {
    await page.locator('#shop-0').check({ force: true });
  }
  await page.getByRole('button', { name: 'Næste: præferencer' }).click();
  await page.getByRole('button', { name: 'Gør ugen klar' }).click();
  await page.waitForSelector('#done:not([hidden])');
  log(`setup saved (Mælk=${milk}, Gluten=${gluten})`);
}

async function createRecipe({ name, ingredient, qty, unit, status, allergen }) {
  await page.goto(`${baseUrl}/opskrifter/ny`, { waitUntil: 'domcontentloaded' });
  await page.fill('#ownName', name);
  await page.getByLabel('Ingrediens 1: navn').fill(ingredient);
  await page.getByLabel('Ingrediens 1: mængde').fill(String(qty));
  await page.getByLabel('Ingrediens 1: enhed').fill(unit);
  await page.selectOption('#ownIngAllergen0', status);
  if (status === 'indeholder' && allergen) {
    await page.fill('#ownIngAllergenName0', allergen);
  }
  await page.fill('#ownStepDesc0', 'Kog ingrediensen og server.');
  await page.getByRole('button', { name: 'Gem opskrift' }).click();
  await page.waitForURL(`${baseUrl}/opskrifter`);
  log(`recipe created: ${name}`);
}

async function openWeekStep4() {
  await page.getByRole('button', { name: 'Næste: butikker' }).click();
  await settle();
  await page.locator('.btn', { hasText: 'Se dine tilbud' }).click();
  await settle(650);
  await page.getByRole('button', { name: 'Foreslå ugens retter' }).click();
  await settle();
}

async function setOnlyMonday() {
  for (const day of ['tir', 'tor', 'fre']) {
    const chip = page.locator(`.daychip[data-day="${day}"]`);
    if ((await chip.getAttribute('aria-pressed')) === 'true') {
      await chip.click();
      await settle(650);
    }
  }
}

async function chooseRecipe(dayKey, recipeName) {
  const select = page.locator(`#live-day-${dayKey}`);
  await select.waitFor({ state: 'visible' });
  const options = await select.locator('option').allTextContents();
  const hit = options.find((text) => text.includes(recipeName));
  assert(hit, `option containing "${recipeName}" exists (options: ${options.join(' | ')})`);
  await select.selectOption({ label: hit });
  await settle(700);
}

async function main() {
  // 1) Setup with Mælk only; Gluten dish is compatible for that selection.
  await saveSetup({ milk: true, gluten: false });
  await createRecipe({
    name: 'Pasta test',
    ingredient: 'Pasta',
    qty: 400,
    unit: 'g',
    status: 'indeholder',
    allergen: 'Gluten',
  });
  await createRecipe({
    name: 'Ukendt test',
    ingredient: 'Hemmelig blanding',
    qty: 2,
    unit: 'dl',
    status: 'ukendt',
  });
  await createRecipe({
    name: 'Ris test',
    ingredient: 'Ris',
    qty: 300,
    unit: 'g',
    status: 'fri',
  });

  // 2) Save -> select via /opskrifter list (compatible under Mælk).
  await page.goto(`${baseUrl}/opskrifter`, { waitUntil: 'domcontentloaded' });
  const pastaPick = page.locator('.pick', { hasText: 'Pasta test' });
  await pastaPick.getByRole('button', { name: 'Vælg til dag' }).click();
  await page.waitForURL(`${baseUrl}/opskrifter`);
  log('selected Pasta test for Monday via /opskrifter');

  // 3) Lock current week normally under Mælk (no confirmation needed).
  await page.goto(`${baseUrl}/uge/start`, { waitUntil: 'domcontentloaded' });
  await setOnlyMonday();
  await openWeekStep4();
  assert(
    (await page.locator('[data-allergen-panel]').count()) === 0 ||
      (await page.locator('[data-allergen-panel="compatible"]').count()) === 1,
    'compatible dish has no blocking/unknown allergen panel',
  );
  await page.locator('#lockBtn').click();
  await page.waitForURL(/\/indkoeb/);
  assert(
    (await page.locator('body').innerText()).includes('Pasta'),
    'locked shopping snapshot contains Pasta',
  );
  await shot('locked-compatible-under-maelk');
  log('locked current week under Mælk without manual confirmation');

  // 4) Change setup to Gluten: reload shows warning/block in recipe list,
  // recipe editor, week views and shopping snapshot.
  await saveSetup({ milk: false, gluten: true });
  await page.goto(`${baseUrl}/opskrifter`, { waitUntil: 'domcontentloaded' });
  const conflictPick = page.locator('.pick', { hasText: 'Pasta test' });
  const conflictText = await conflictPick.innerText();
  assert(conflictText.toLowerCase().includes('konflikt med valgt allergen'), 'recipe list shows conflict warning');
  const conflictDetail = conflictPick.locator('[data-allergen="conflict"]');
  assert((await conflictDetail.count()) === 1, 'recipe list shows detailed conflict warning');
  assert((await conflictDetail.innerText()).includes('Retten indeholder valgt allergen'), 'conflict detail names the selected allergen');
  assert(await conflictPick.getByRole('button', { name: 'Vælg til dag' }).isDisabled(), 'conflict choose button is disabled');
  await shot('recipe-list-conflict-warning');

  const editHref = await conflictPick.locator('a[href^="/opskrifter/"]').last().getAttribute('href');
  await page.goto(`${baseUrl}${editHref}`, { waitUntil: 'domcontentloaded' });
  assert((await page.locator('[data-allergen="conflict"]').count()) === 1, 'recipe editor shows conflict warning');
  await shot('recipe-editor-conflict-warning');

  await page.goto(`${baseUrl}/uge/start`, { waitUntil: 'domcontentloaded' });
  const weekText = await page.locator('body').innerText();
  assert(weekText.toLowerCase().includes('konflikt med husstandens valgte allergen'), 'week start shows conflict warning after setup change');
  await shot('week-start-conflict-warning');

  await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
  const overviewText = await page.locator('body').innerText();
  assert(overviewText.toLowerCase().includes('konflikt med husstandens valgte allergen'), 'week overview shows conflict warning');
  await shot('week-overview-conflict-warning');

  await page.goto(`${baseUrl}/indkoeb`, { waitUntil: 'domcontentloaded' });
  const shoppingText = await page.locator('body').innerText();
  assert(shoppingText.toLowerCase().includes('allergenkonflikt i madplanen'), 'shopping shows conflict warning');
  assert(shoppingText.includes('Pasta'), 'existing shopping snapshot remains intact');
  assert((await page.getByRole('button', { name: /Opdatér indkøbslisten/ }).count()) === 0, 'no conflicting refresh control is offered');
  await shot('shopping-conflict-snapshot-intact');
  log('changed setup re-evaluated conflict across list, editor, week and shopping');

  // 5) Replace the offending dish in the locked week with a compatible one.
  await page.goto(`${baseUrl}/uge/start`, { waitUntil: 'domcontentloaded' });
  await openWeekStep4();
  await chooseRecipe('man', 'Ris test');
  await page.goto(`${baseUrl}/indkoeb`, { waitUntil: 'domcontentloaded' });
  assert((await page.locator('body').innerText()).toLowerCase().includes('madplanen er ændret'), 'normal changed-plan refresh offered after replacement');
  await page.getByRole('button', { name: /Opdatér indkøbslisten/ }).click();
  await settle(700);
  const refreshedText = await page.locator('body').innerText();
  assert(refreshedText.includes('Ris') && !refreshedText.toLowerCase().includes('allergenkonflikt'), 'snapshot refreshed to compatible dish');
  log('conflicting dish replaced and shopping snapshot refreshed');

  // 6) Unknown recipe in a fresh next week: plan allowed, lock requires an
  // active unchecked-by-default manual check; refresh requires a fresh check.
  await page.goto(`${baseUrl}/uge/start`, { waitUntil: 'domcontentloaded' });
  await page.locator('#wkNext').click();
  await page.waitForURL(/aar=\d+&uge=\d+/);
  await settle(700);
  await setOnlyMonday();
  await openWeekStep4();
  await chooseRecipe('man', 'Ukendt test');
  assert((await page.locator('[data-allergen-panel="unknown"]').count()) >= 1, 'unknown panel visible before lock');
  const lockCheck = page.locator('#allergenLockCheck');
  assert(!(await lockCheck.isChecked()), 'lock manual check is not prechecked');
  await page.locator('#lockBtn').click();
  await settle(400);
  assert(!page.url().includes('/indkoeb'), 'unchecked lock is rejected and stays on week start');
  assert((await page.locator('body').innerText()).toLowerCase().includes('bekræft manuelt'), 'missing manual check shows visible toast');
  await shot('unknown-lock-unchecked-warning');
  await lockCheck.check();
  await page.locator('#lockBtn').click();
  await page.waitForURL(/\/indkoeb/);
  await settle(400);
  const unknownShopText = await page.locator('body').innerText();
  assert(unknownShopText.toLowerCase().includes('ukendt allergenstatus — manuel kontrol påkrævet'), 'shopping shows unknown warning');
  const refreshCheck = page.locator('#allergenRefreshCheck');
  assert(!(await refreshCheck.isChecked()), 'refresh manual check is not prechecked');
  const refreshBtn = page.getByRole('button', { name: /Opdatér indkøbslisten/ });
  assert(await refreshBtn.isDisabled(), 'refresh is disabled until manual check is active');
  await shot('unknown-refresh-unchecked');
  await refreshCheck.check();
  assert(!(await refreshBtn.isDisabled()), 'refresh enabled after manual check');
  await refreshBtn.click();
  await settle(700);
  assert(!(await refreshCheck.isChecked()), 'manual check is reset after refresh');
  log('unknown recipe locked and refreshed with fresh active manual checks');

  // 7) No selected allergens: normal lock flow without checkboxes.
  const unknownWeekSearch = new URL(page.url()).search;
  await saveSetup({ milk: false, gluten: false });
  await page.goto(`${baseUrl}/uge/start${unknownWeekSearch}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#wkNext').click();
  await page.waitForURL(/aar=\d+&uge=\d+/);
  await settle(700);
  await setOnlyMonday();
  await openWeekStep4();
  await chooseRecipe('man', 'Pasta test');
  assert((await page.locator('[data-allergen-panel]').count()) === 0, 'no allergen panel when no allergens selected');
  assert((await page.locator('#allergenLockCheck').count()) === 0, 'no manual check when no allergens selected');
  await page.locator('#lockBtn').click();
  await page.waitForURL(/\/indkoeb/);
  await settle(400);
  assert((await page.locator('[data-allergen-panel]').count()) === 0, 'no allergen warnings in shopping when no allergens selected');
  assert((await page.locator('body').innerText()).includes('Pasta'), 'normal flow produces shopping snapshot');
  await shot('no-allergens-normal-flow');
  log('no-allergens normal flow passes without warnings or confirmations');

  log(`PASS — screenshots in ${screenshotsDir}`);
}

try {
  await main();
} catch (err) {
  try {
    await shot('failure');
  } catch {
    // ignore screenshot error
  }
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
