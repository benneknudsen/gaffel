// Own-recipe domain mapping (issue #24): OwnRecipeRecord (lib/db) <-> the
// form the editor and server actions work with. The locked schema (#21) has
// no steps column, so steps ride inside base_json next to the price keys
// ({ lidl, rema, kombi, steps }) — the numeric price keys stay readable for
// Recipe.base consumers, and older rows without a steps key parse to [].
// ingredients_json holds our own ingredient shape, but rows imported from
// the browser (#22) carry the prototype shape ({ name, qty: "300 g", lidl,
// rema }); both are normalised here. An ingredient with no stated allergen
// status is 'ukendt' — never silently treated as 'fri'.

import { randomUUID } from 'node:crypto';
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
  /* Stable per-ingredient id (#24 round 4): assigned at read time, persisted
     in ingredients_json, and echoed back by the form when present. Optional
     in client-created rows — a missing sid means a new ingredient on save. */
  sid?: string;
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
  /* Stable per-step id (#24 round 4), persisted in base_json steps; see
     OwnIngredient.sid. Updates merge on sid, never on position. */
  sid?: string;
  title: string;
  description: string;
  /* Step timer in seconds (prototype shape { t, d, timerSec }). Carried
     through edits unchanged when the form does not set it; absent on a new
     step means "no timer known" and is written as the default 0. */
  timerSec?: number;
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

/* A usable step timer: a finite number >= 0. Anything else is "no timer
   stated" (undefined), never silently a real 0-second timer. */
function asTimerSec(value: unknown): number | undefined {
  const n = asFiniteNumber(value);
  return n !== undefined && n >= 0 ? n : undefined;
}

function timerSecOf(value: unknown): number {
  return asTimerSec(value) ?? 0;
}

/* Stable ids (#24 round 4): a stored sid is kept verbatim. Legacy rows
   (browser-imported steps/ingredients carry no sid) get a deterministic
   id derived from their position and content, so repeated reads of the
   same stored row yield the same sid until a write persists it — that is
   what lets a form carrying only the read-time sid still match its raw
   stored entry (aligned by index in formToUpdateRecipe). */
function asSid(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function sidAtRead(rec: Record<string, unknown>, kind: string, index: number): string {
  const stored = asSid(rec.sid);
  if (stored) return stored;
  const raw = JSON.stringify(rec);
  let hash = 5381;
  for (let i = 0; i < raw.length; i += 1) {
    hash = ((hash << 5) + hash + raw.charCodeAt(i)) | 0;
  }
  return `${kind}-legacy-${index}-${(hash >>> 0).toString(16)}`;
}

/* Claim a stored entry by sid at most once (#24 round 4): the first element
   carrying a sid claims it; later duplicates match nothing and are treated
   as new. claimedSid is the provided sid when it was claimable (matched or
   not), so a new element keeps the sid it arrived with. */
function claimBySid<T>(
  provided: string | undefined,
  bySid: ReadonlyMap<string, T>,
  usedSids: Set<string>,
): { matched: T | undefined; claimedSid: string | undefined } {
  if (!provided || usedSids.has(provided)) {
    return { matched: undefined, claimedSid: undefined };
  }
  usedSids.add(provided);
  return { matched: bySid.get(provided), claimedSid: provided };
}

function parseIngredient(entry: unknown, index = 0): OwnIngredient {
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
    sid: sidAtRead(rec, 'ingredient', index),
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

function parseStep(entry: unknown, index = 0): OwnStep {
  const rec = asRecord(entry);
  return {
    sid: sidAtRead(rec, 'step', index),
    title: asString(rec.title) || asString(rec.t),
    description: asString(rec.description) || asString(rec.d),
    timerSec: timerSecOf(rec.timerSec),
  };
}

function parseBase(raw: string | null | undefined): { base: PriceSet; steps: OwnStep[] } {
  const obj = parseJsonObject(raw);
  const base: PriceSet = {
    lidl: asFiniteNumber(obj.lidl) ?? 0,
    rema: asFiniteNumber(obj.rema) ?? 0,
    kombi: asFiniteNumber(obj.kombi) ?? 0,
  };
  const steps = Array.isArray(obj.steps)
    ? obj.steps.map((entry, i) => parseStep(entry, i))
    : [];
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

/* Merge on sid (#24 round 4): an element whose sid matches a stored entry
   starts from that raw entry, so keys the form does not know (a step's
   timerSec/extraNote, an ingredient's key, ...) survive; canonical fields
   are always taken from the form. An element without a (matching) sid is
   new: it inherits nothing, and gets the sid it arrived with or a fresh
   one. Stored sids absent from the form are deleted steps/ingredients
   and drop out with their data. A sid may only claim its stored entry
   once — a duplicate is treated as new. */
/* #27: keep both the bound stored allergen and any new declaration supplied
   with a contradictory free/unknown status, de-duplicated case-insensitively.
   The policy splits comma-separated declarations itself. */
function mergeDeclaredAllergens(stored: string, supplied: string): string {
  if (!supplied) return stored;
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const source of [stored, supplied]) {
    for (const raw of source.split(/[,;]/)) {
      const token = raw.trim();
      if (!token) continue;
      const key = token.toLowerCase().replace(/\s+/g, ' ');
      if (seen.has(key)) continue;
      seen.add(key);
      parts.push(token);
    }
  }
  return parts.join(', ');
}

function mergeIngredients(
  ingredients: readonly OwnIngredient[],
  rawBySid: ReadonlyMap<string, Record<string, unknown>>,
): Array<Record<string, unknown>> {
  const usedSids = new Set<string>();
  return ingredients.map((ing) => {
    const { matched, claimedSid } = claimBySid(asSid(ing.sid), rawBySid, usedSids);
    const out: Record<string, unknown> = matched ? { ...matched } : {};
    if (matched) {
      /* Superseded aliases of the canonical fields must not linger. */
      delete out.n;
      delete out.q;
      delete out.u;
      delete out.allergen_status;
      delete out.status;
    }
    const sid = claimedSid ?? randomUUID();
    usedSids.add(sid);
    out.sid = sid;
    out.name = ing.name;
    out.qty = ing.qty;
    out.unit = ing.unit;
    const allergenStatus = normalizeAllergenStatus(ing.allergenStatus);
    out.allergenStatus = allergenStatus;
    const suppliedAllergen = typeof ing.allergen === 'string' ? ing.allergen.trim() : '';
    const storedAllergen =
      matched && typeof matched.allergen === 'string' ? matched.allergen.trim() : '';
    /* #27: a contradictory free/unknown flag from a client must not erase a
       known saved allergen for the same sid, even when the client supplies a
       different declaration. The stored allergen always survives; any newly
       supplied declaration is kept alongside it so a new conflict is not
       hidden either. An explicit 'indeholder' declaration may still correct
       the stored allergen. The policy then sees every conflict and
       warns/blocks instead of silently upgrading the ingredient. */
    let nextAllergen: string;
    if (allergenStatus === 'indeholder') {
      nextAllergen = suppliedAllergen || storedAllergen;
    } else if (storedAllergen) {
      nextAllergen = mergeDeclaredAllergens(storedAllergen, suppliedAllergen);
    } else {
      nextAllergen = suppliedAllergen;
    }
    if (nextAllergen) {
      out.allergen = nextAllergen;
    } else {
      delete out.allergen;
    }
    for (const key of ['lidl', 'rema'] as const) {
      const value =
        ing[key] !== undefined ? ing[key] : matched ? asFiniteNumber(matched[key]) : undefined;
      if (value !== undefined) out[key] = value;
      else delete out[key];
    }
    return out;
  });
}

function ingredientsToJson(ingredients: readonly OwnIngredient[]): string {
  return JSON.stringify(mergeIngredients(ingredients, new Map()));
}

function mergeSteps(
  steps: readonly OwnStep[],
  rawBySid: ReadonlyMap<string, Record<string, unknown>>,
): Array<Record<string, unknown>> {
  const usedSids = new Set<string>();
  return steps.map((s) => {
    const { matched, claimedSid } = claimBySid(asSid(s.sid), rawBySid, usedSids);
    const out: Record<string, unknown> = matched ? { ...matched } : {};
    if (matched) {
      delete out.title;
      delete out.description;
    }
    const sid = claimedSid ?? randomUUID();
    usedSids.add(sid);
    out.t = s.title;
    out.d = s.description;
    out.timerSec = asTimerSec(s.timerSec) ?? (matched ? timerSecOf(matched.timerSec) : 0);
    out.sid = sid;
    return out;
  });
}

function baseToJson(base: PriceSet, steps: readonly OwnStep[]): string {
  return JSON.stringify({
    lidl: base.lidl,
    rema: base.rema,
    kombi: base.kombi,
    steps: mergeSteps(steps, new Map()),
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
   created_at are never part of the patch.

   Steps and ingredients are merged on sid, never on position (#24 round 4):
   an element whose sid matches a stored entry inherits every stored key
   the form does not know (timerSec unless the form sets one, plus imported
   extras such as extraNote or an ingredient's key). An element without a
   matching sid is new — it inherits nothing (default timerSec 0) — and a
   stored sid absent from the form is deleted with its data, so deleting
   step 1 can never let step 2 inherit step 1's metadata. Title/description
   (and name/qty/unit) are always taken from the form. */
export function formToUpdateRecipe(
  form: OwnRecipeForm,
  existing: OwnRecipeRecord,
  /* minutesProvided (#47): false means the caller never sent minutes, so
     the stored duration is kept — form.minutes (the create default 0) must
     not reset it. An explicit 0 arrives as minutesProvided true and still
     writes 0. Omitting the option keeps the plain changed-value compare
     for direct form callers. */
  options?: { minutesProvided?: boolean },
): UpdateOwnRecipe {
  const patch: UpdateOwnRecipe = {};
  const existingForm = rowToForm(existing);

  if (form.name !== existing.name) patch.name = form.name;
  if (form.servings !== existing.servings) patch.servings = form.servings;
  if (options?.minutesProvided !== false && form.minutes !== existing.minutes) {
    patch.minutes = form.minutes;
  }

  /* Raw stored entries keyed by the sid rowToForm assigned them: stored
     sids verbatim, or the deterministic legacy sid for a sid-less entry.
     Raw arrays and parsed forms align by index by construction. */
  const rawIngredients = parseJsonArray(existing.ingredients_json).map(asRecord);
  const rawIngredientBySid = new Map<string, Record<string, unknown>>();
  existingForm.ingredients.forEach((ing, i) => {
    const sid = asSid(ing.sid);
    if (sid && rawIngredients[i] && !rawIngredientBySid.has(sid)) {
      rawIngredientBySid.set(sid, rawIngredients[i]);
    }
  });
  const formIngredientsJson = JSON.stringify(
    mergeIngredients(form.ingredients, rawIngredientBySid),
  );
  const existingIngredientsJson = JSON.stringify(
    mergeIngredients(existingForm.ingredients, rawIngredientBySid),
  );
  if (formIngredientsJson !== existingIngredientsJson) {
    patch.ingredients_json = formIngredientsJson;
  }

  const existingBase = parseJsonObject(existing.base_json);
  const existingRawSteps = Array.isArray(existingBase.steps)
    ? existingBase.steps.map(asRecord)
    : [];
  const existingStepBySid = new Map<string, OwnStep>();
  const rawStepBySid = new Map<string, Record<string, unknown>>();
  existingForm.steps.forEach((s, i) => {
    const sid = asSid(s.sid);
    if (!sid) return;
    if (!existingStepBySid.has(sid)) existingStepBySid.set(sid, s);
    if (!rawStepBySid.has(sid)) rawStepBySid.set(sid, existingRawSteps[i] ?? {});
  });
  /* Effective timer for change detection: a form step that does not state
     a timer means "keep the stored (sid-matched) one", so it must not look
     like a change (and must not trigger a base_json rewrite that would
     reset it). A step without a matching sid is new: default timer 0. */
  const usedStepSids = new Set<string>();
  const effectiveSteps = form.steps.map((s) => {
    const { matched } = claimBySid(asSid(s.sid), existingStepBySid, usedStepSids);
    return {
      title: s.title,
      description: s.description,
      timerSec: asTimerSec(s.timerSec) ?? matched?.timerSec ?? 0,
    };
  });
  const storedStepsForComparison = existingForm.steps.map((s) => ({
    title: s.title,
    description: s.description,
    timerSec: timerSecOf(s.timerSec),
  }));
  if (JSON.stringify(effectiveSteps) !== JSON.stringify(storedStepsForComparison)) {
    const mergedSteps = mergeSteps(form.steps, rawStepBySid);
    patch.base_json = JSON.stringify({ ...existingBase, steps: mergedSteps });
  }
  return patch;
}
