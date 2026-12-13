// Own-recipe domain mapping (issue #24): OwnRecipeRecord (lib/db) <-> the
// form the editor and server actions work with. The locked schema (#21) has
// no steps column, so steps ride inside base_json next to the price keys
// ({ lidl, rema, kombi, steps }) — the numeric price keys stay readable for
// Recipe.base consumers, and older rows without a steps key parse to [].
// ingredients_json holds our own ingredient shape, but rows imported from
// the browser (#22) carry the prototype shape ({ name, qty: "300 g", lidl,
// rema }); both are normalised here. An ingredient with no stated allergen
// status is 'ukendt' — never silently treated as 'fri'.

import {
  listHouseholds,
  type NewOwnRecipe,
  type OwnRecipeRecord,
  type UpdateOwnRecipe,
} from '../db';
import { hasExampleDraft, parseItemQty } from '../gaffel-recipe';
import type { PriceSet } from '../gaffel-data';

/* The one household, resolved server-side: server actions and pages never
   trust a household id sent from the client (#24 round 2). Callers must
   have run migrate() first. Null when no household exists yet — the pages
   then show the empty state linking to /setup instead of creating one. */
export function currentHouseholdId(): string | null {
  return listHouseholds()[0]?.id ?? null;
}

export type AllergenStatus = 'indeholder' | 'fri' | 'ukendt';

export const ALLERGEN_STATUSES: readonly AllergenStatus[] = ['indeholder', 'fri', 'ukendt'];

export interface OwnIngredient {
  name: string;
  qty: number;
  unit: string;
  allergenStatus: AllergenStatus;
  /* Which allergen, when the user named one (status 'indeholder'). */
  allergen?: string;
  /* Per-ingredient prices, only present on rows imported from the browser;
     carried through unchanged so an edit never loses them silently. */
  lidl?: number;
  rema?: number;
}

export interface OwnStep {
  title: string;
  description: string;
}

export interface OwnRecipeForm {
  id: string | null;
  sourceId: string | null;
  name: string;
  servings: number;
  minutes: number;
  ingredients: OwnIngredient[];
  steps: OwnStep[];
}

export interface AllergenSummary {
  contains: OwnIngredient[];
  free: OwnIngredient[];
  unknown: OwnIngredient[];
}

export function normalizeAllergenStatus(value: unknown): AllergenStatus {
  return value === 'indeholder' || value === 'fri' || value === 'ukendt' ? value : 'ukendt';
}

/* Three-valued allergen status: missing/invalid input is 'ukendt', and only
   an explicit 'fri' counts as free. 'ukendt' must never answer like 'fri'. */
export function allergenStatusOf(
  ing: { allergenStatus?: unknown } | null | undefined,
): AllergenStatus {
  return normalizeAllergenStatus(ing?.allergenStatus);
}

export function isAllergenFree(
  ing: { allergenStatus?: unknown } | null | undefined,
): boolean {
  return allergenStatusOf(ing) === 'fri';
}

export function allergenSummary(
  ingredients: readonly { allergenStatus?: unknown }[],
): AllergenSummary {
  const contains: OwnIngredient[] = [];
  const free: OwnIngredient[] = [];
  const unknown: OwnIngredient[] = [];
  for (const ing of ingredients) {
    const status = allergenStatusOf(ing);
    const entry = ing as OwnIngredient;
    if (status === 'indeholder') contains.push(entry);
    else if (status === 'fri') free.push(entry);
    else unknown.push(entry);
  }
  return { contains, free, unknown };
}

/* ───────── Example drafts (#24): a sketch is never a saved recipe ───────── */

export function isExampleDraft(id: string | null | undefined): boolean {
  return hasExampleDraft(id);
}

export function isExampleDraftForm(
  form: { id: string | null; sourceId: string | null } | null | undefined,
): boolean {
  if (!form) return false;
  return isExampleDraft(form.id) || isExampleDraft(form.sourceId);
}

export const EXAMPLE_DRAFT_LABEL = 'Eksempelskitse · ikke en færdig opskrift';

export function exampleDraftLabel(): string {
  return EXAMPLE_DRAFT_LABEL;
}

/* ───────── JSON helpers ───────── */

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseJsonObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    return asRecord(JSON.parse(raw));
  } catch {
    return {};
  }
}

function parseJsonArray(raw: string | null | undefined): unknown[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function parseIngredient(entry: unknown): OwnIngredient {
  const rec = asRecord(entry);
  const name = asString(rec.name) || asString(rec.n);

  let qty: number;
  let unit: string;
  const qtyNumber = asFiniteNumber(rec.qty) ?? asFiniteNumber(rec.q);
  if (qtyNumber !== undefined) {
    qty = qtyNumber;
    unit = asString(rec.unit) || asString(rec.u);
  } else {
    /* Browser-imported shape: qty is a string like "300 g". */
    const parsed = parseItemQty(asString(rec.qty));
    qty = parsed.q;
    unit = parsed.u;
  }

  const allergenStatus = normalizeAllergenStatus(
    rec.allergenStatus ?? rec.allergen_status ?? rec.status,
  );
  const allergen = asString(rec.allergen).trim();

  const ing: OwnIngredient = {
    name,
    qty,
    unit: unit.trim(),
    allergenStatus,
    ...(allergen ? { allergen } : {}),
  };
  const lidl = asFiniteNumber(rec.lidl);
  const rema = asFiniteNumber(rec.rema);
  if (lidl !== undefined) ing.lidl = lidl;
  if (rema !== undefined) ing.rema = rema;
  return ing;
}

function parseStep(entry: unknown): OwnStep {
  const rec = asRecord(entry);
  return {
    title: asString(rec.title) || asString(rec.t),
    description: asString(rec.description) || asString(rec.d),
  };
}

function parseBase(raw: string | null | undefined): { base: PriceSet; steps: OwnStep[] } {
  const obj = parseJsonObject(raw);
  const base: PriceSet = {
    lidl: asFiniteNumber(obj.lidl) ?? 0,
    rema: asFiniteNumber(obj.rema) ?? 0,
    kombi: asFiniteNumber(obj.kombi) ?? 0,
  };
  const steps = Array.isArray(obj.steps) ? obj.steps.map(parseStep) : [];
  return { base, steps };
}

/* ───────── Row -> domain form ───────── */

export function rowToForm(row: OwnRecipeRecord): OwnRecipeForm {
  const { steps } = parseBase(row.base_json);
  return {
    id: row.id,
    sourceId: row.source_id,
    name: row.name,
    servings: row.servings,
    minutes: row.minutes,
    ingredients: parseJsonArray(row.ingredients_json).map(parseIngredient),
    steps,
  };
}

/* ───────── Domain form -> DB fields ───────── */

function ingredientsToJson(ingredients: readonly OwnIngredient[]): string {
  return JSON.stringify(
    ingredients.map((ing) => {
      const out: Record<string, unknown> = {
        name: ing.name,
        qty: ing.qty,
        unit: ing.unit,
        allergenStatus: normalizeAllergenStatus(ing.allergenStatus),
      };
      if (ing.allergen) out.allergen = ing.allergen;
      if (ing.lidl !== undefined) out.lidl = ing.lidl;
      if (ing.rema !== undefined) out.rema = ing.rema;
      return out;
    }),
  );
}

function baseToJson(base: PriceSet, steps: readonly OwnStep[]): string {
  return JSON.stringify({
    lidl: base.lidl,
    rema: base.rema,
    kombi: base.kombi,
    steps: steps.map((s) => ({ t: s.title, d: s.description, timerSec: 0 })),
  });
}

const EMPTY_BASE: PriceSet = { lidl: 0, rema: 0, kombi: 0 };

/* New own recipe written by the user: source_id is null (no external source). */
export function formToNewRecipe(form: OwnRecipeForm): NewOwnRecipe {
  return {
    name: form.name,
    servings: form.servings,
    minutes: form.minutes,
    source_id: null,
    ingredients_json: ingredientsToJson(form.ingredients),
    base_json: baseToJson(EMPTY_BASE, form.steps),
  };
}

/* Update patch (partial update): only fields the user actually changed are
   written, so an edit can never null out imported data the form does not
   know about (#24 round 2 BLOCKER). base_json is left untouched unless the
   steps changed, and then every other key of the existing row — prices and
   any imported extras — is carried over verbatim. offers, source_id and
   created_at are never part of the patch. */
export function formToUpdateRecipe(
  form: OwnRecipeForm,
  existing: OwnRecipeRecord,
): UpdateOwnRecipe {
  const patch: UpdateOwnRecipe = {};
  const existingForm = rowToForm(existing);

  if (form.name !== existing.name) patch.name = form.name;
  if (form.servings !== existing.servings) patch.servings = form.servings;
  if (form.minutes !== existing.minutes) patch.minutes = form.minutes;

  if (ingredientsToJson(form.ingredients) !== ingredientsToJson(existingForm.ingredients)) {
    patch.ingredients_json = ingredientsToJson(form.ingredients);
  }

  const stepsOf = (steps: readonly OwnStep[]) =>
    steps.map((s) => ({ title: s.title, description: s.description }));
  if (JSON.stringify(stepsOf(form.steps)) !== JSON.stringify(stepsOf(existingForm.steps))) {
    patch.base_json = JSON.stringify({
      ...parseJsonObject(existing.base_json),
      steps: form.steps.map((s) => ({ t: s.title, d: s.description, timerSec: 0 })),
    });
  }
  return patch;
}
