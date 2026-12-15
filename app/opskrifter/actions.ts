// Own-recipe server actions (#24): list / save / delete the household's own
// full recipes server-side via lib/db (the only DB entry point). Validation
// is inline and returns fieldErrors (never a thrown validation error);
// OwnershipError is mapped to a generic message — it carries household ids
// and must never be serialized to the client (lib/db README rule 6).
// Unexpected infrastructure failures throw, as in app/setup/actions.ts.

'use server';

import { OwnershipError, migrate, withHousehold } from '../../lib/db';
import { chooseRecipeForDayCore } from '../../lib/live-plan-store';
import {
  assessRecipeAllergens,
  parseSelectedAllergens,
  type AllergenAssessment,
} from '../../lib/opskrifter/allergen-policy';
import {
  currentHouseholdId,
  formToNewRecipe,
  formToUpdateRecipe,
  isExampleDraftForm,
  normalizeAllergenStatus,
  rowToForm,
  type OwnIngredient,
  type OwnRecipeForm,
  type OwnStep,
} from '../../lib/opskrifter/mapping';

export interface OwnRecipeIngredientInput {
  /* Stable id from reading the recipe (#24 round 4). Optional: absent
     means a new ingredient on save, never a positional match. */
  sid?: string;
  name: string;
  qty: number;
  unit: string;
  /* Missing means 'ukendt' — never 'fri'. */
  allergenStatus?: string;
  allergen?: string;
  /* Per-ingredient prices from browser-imported rows: carried through
     unchanged by the editor, never editable there (#24 round 2). */
  lidl?: number;
  rema?: number;
}

export interface OwnRecipeStepInput {
  /* Stable id from reading the recipe (#24 round 4). Optional: absent
     means a new step on save, never a positional match. */
  sid?: string;
  title: string;
  description: string;
  /* Step timer in seconds when known (carried through unchanged by the
     editor, like the ingredient prices). Absent means "keep the timer of
     the sid-matched stored step on update, default 0 for a new step" —
     never a positional inheritance (#24 round 4). */
  timerSec?: number;
}

export interface OwnRecipeInput {
  /* No householdId: the household is resolved server-side
     (currentHouseholdId) — the client never sends it as authority. */
  /* Present -> update that row (id preserved); absent -> create. */
  id?: string | null;
  name: string;
  servings: number;
  minutes?: number;
  ingredients: OwnRecipeIngredientInput[];
  steps: OwnRecipeStepInput[];
}

export type OwnRecipeFieldKey =
  | 'name'
  | 'servings'
  | 'minutes'
  | 'ingredients'
  | 'steps'
  | 'household'
  | 'id'
  | 'day'
  | 'form'
  | 'allergen';

export type OwnRecipeFieldErrors = Partial<Record<OwnRecipeFieldKey, string>>;

export type SaveOwnRecipeResult =
  | { ok: true; recipe: OwnRecipeForm; allergen: AllergenAssessment }
  | { ok: false; fieldErrors: OwnRecipeFieldErrors };

export type ListOwnRecipesResult =
  | {
      ok: true;
      recipes: OwnRecipeForm[];
      assessments: Record<string, AllergenAssessment>;
    }
  | { ok: false; fieldErrors: OwnRecipeFieldErrors };

export type DeleteOwnRecipeResult =
  | { ok: true; id: string }
  | { ok: false; fieldErrors: OwnRecipeFieldErrors };

export interface ChosenWeekItem {
  id: string;
  weekId: string;
  dayKey: string;
  slot: number;
  recipeId: string;
  recipeName: string;
}

export type ChooseRecipeForDayResult =
  | { ok: true; weekItem: ChosenWeekItem }
  | { ok: false; fieldErrors: OwnRecipeFieldErrors };

const NOT_FOUND = 'Opskriften blev ikke fundet.';
const HOUSEHOLD_NOT_FOUND = 'Husstanden blev ikke fundet.';
const SAVE_FAILED = 'Opskriften kunne ikke gemmes. Prøv igen.';

function trimmedSid(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  /* Cap client-supplied ids (#47): slice after trim, never reject — a
     too-long id must not surface a user-facing error. */
  return trimmed ? trimmed.slice(0, 200) : undefined;
}

function validateInput(input: OwnRecipeInput): {
  fieldErrors: OwnRecipeFieldErrors;
  form: Omit<OwnRecipeForm, 'id' | 'sourceId'> | null;
  /* Whether minutes was actually sent (#47): undefined/null means "keep"
     on update, while an explicit 0 means "set to 0". OwnRecipeForm.minutes
     stays a number (create defaults it to 0), so the distinction rides
     beside form instead of inside it. */
  minutesProvided: boolean;
} {
  const fieldErrors: OwnRecipeFieldErrors = {};

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) {
    fieldErrors.name = 'Skriv et navn på retten.';
  } else if (name.length > 200) {
    fieldErrors.name = 'Navnet er for langt.';
  }

  let servings = 0;
  if (
    typeof input.servings !== 'number' ||
    !Number.isInteger(input.servings) ||
    input.servings < 1 ||
    input.servings > 12
  ) {
    fieldErrors.servings = 'Vælg mellem 1 og 12 portioner.';
  } else {
    servings = input.servings;
  }

  const minutesProvided = input.minutes !== undefined && input.minutes !== null;
  let minutes = 0;
  if (minutesProvided) {
    if (
      typeof input.minutes !== 'number' ||
      !Number.isInteger(input.minutes) ||
      input.minutes < 0 ||
      input.minutes > 600
    ) {
      fieldErrors.minutes = 'Skriv et tal mellem 0 og 600 minutter.';
    } else {
      minutes = input.minutes;
    }
  }

  const ingredients: OwnIngredient[] = [];
  if (!Array.isArray(input.ingredients) || input.ingredients.length === 0) {
    fieldErrors.ingredients = 'Tilføj mindst én ingrediens.';
  } else {
    for (const raw of input.ingredients) {
      const ingName = raw && typeof raw.name === 'string' ? raw.name.trim() : '';
      if (!ingName) {
        fieldErrors.ingredients = 'Hver ingrediens skal have et navn.';
        break;
      }
      if (typeof raw.qty !== 'number' || !Number.isFinite(raw.qty) || raw.qty < 0) {
        fieldErrors.ingredients = 'Skriv en mængde for hver ingrediens.';
        break;
      }
      if (raw.unit !== undefined && typeof raw.unit !== 'string') {
        fieldErrors.ingredients = 'Skriv enhed som tekst, fx g, ml eller stk.';
        break;
      }
      if (
        raw.allergenStatus !== undefined &&
        raw.allergenStatus !== 'indeholder' &&
        raw.allergenStatus !== 'fri' &&
        raw.allergenStatus !== 'ukendt'
      ) {
        fieldErrors.ingredients = 'Vælg allergenstatus: indeholder, fri eller ukendt.';
        break;
      }
      if (
        raw.lidl !== undefined &&
        (typeof raw.lidl !== 'number' || !Number.isFinite(raw.lidl) || raw.lidl < 0)
      ) {
        fieldErrors.ingredients = 'En ingredienspris skal være et tal på 0 eller derover.';
        break;
      }
      if (
        raw.rema !== undefined &&
        (typeof raw.rema !== 'number' || !Number.isFinite(raw.rema) || raw.rema < 0)
      ) {
        fieldErrors.ingredients = 'En ingredienspris skal være et tal på 0 eller derover.';
        break;
      }
      const allergen = typeof raw.allergen === 'string' ? raw.allergen.trim() : '';
      const sid = trimmedSid(raw.sid);
      ingredients.push({
        ...(sid ? { sid } : {}),
        name: ingName,
        qty: raw.qty,
        unit: typeof raw.unit === 'string' ? raw.unit.trim() : '',
        allergenStatus: normalizeAllergenStatus(raw.allergenStatus),
        ...(allergen ? { allergen } : {}),
        ...(typeof raw.lidl === 'number' ? { lidl: raw.lidl } : {}),
        ...(typeof raw.rema === 'number' ? { rema: raw.rema } : {}),
      });
    }
  }

  const steps: OwnStep[] = [];
  if (!Array.isArray(input.steps) || input.steps.length === 0) {
    fieldErrors.steps = 'Tilføj mindst ét trin.';
  } else {
    for (const raw of input.steps) {
      const description =
        raw && typeof raw.description === 'string' ? raw.description.trim() : '';
      if (!description) {
        fieldErrors.steps = 'Hvert trin skal have en beskrivelse.';
        break;
      }
      if (
        raw.timerSec !== undefined &&
        (typeof raw.timerSec !== 'number' || !Number.isFinite(raw.timerSec) || raw.timerSec < 0)
      ) {
        fieldErrors.steps = 'En trintimer skal være sekunder på 0 eller derover.';
        break;
      }
      const sid = trimmedSid(raw.sid);
      steps.push({
        ...(sid ? { sid } : {}),
        title: raw && typeof raw.title === 'string' ? raw.title.trim() : '',
        description,
        ...(typeof raw.timerSec === 'number' ? { timerSec: raw.timerSec } : {}),
      });
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { fieldErrors, form: null, minutesProvided };
  }
  return {
    fieldErrors,
    form: { name, servings, minutes, ingredients, steps },
    minutesProvided,
  };
}

export async function listOwnRecipes(): Promise<ListOwnRecipesResult> {
  try {
    migrate();
    const id = currentHouseholdId();
    if (!id) {
      return { ok: false, fieldErrors: { household: HOUSEHOLD_NOT_FOUND } };
    }
    const scope = withHousehold(id);
    const selectedAllergens = parseSelectedAllergens(scope.setups.get()?.allergens ?? '[]');
    const rows = scope.ownRecipes.list();
    const recipes = rows.map(rowToForm);
    const assessments: Record<string, AllergenAssessment> = {};
    for (const row of rows) {
      assessments[row.id] = assessRecipeAllergens(row.ingredients_json, selectedAllergens);
    }
    return { ok: true, recipes, assessments };
  } catch (err) {
    if (err instanceof OwnershipError) {
      return { ok: false, fieldErrors: { form: HOUSEHOLD_NOT_FOUND } };
    }
    /* Unexpected failures surface as server errors (setup-action precedent);
       validation and ownership failures above return fieldErrors. */
    throw err;
  }
}

export async function saveOwnRecipe(input: OwnRecipeInput): Promise<SaveOwnRecipeResult> {
  if (!input || typeof input !== 'object') {
    return { ok: false, fieldErrors: { form: SAVE_FAILED } };
  }

  /* Validate everything before touching the database: an invalid submit
     writes nothing. */
  const { fieldErrors, form, minutesProvided } = validateInput(input);
  if (!form) {
    return { ok: false, fieldErrors };
  }

  try {
    migrate();
    const householdId = currentHouseholdId();
    if (!householdId) {
      return { ok: false, fieldErrors: { household: HOUSEHOLD_NOT_FOUND } };
    }
    const scope = withHousehold(householdId);
    const selectedAllergens = parseSelectedAllergens(scope.setups.get()?.allergens ?? '[]');
    const wantedId = typeof input.id === 'string' ? input.id.trim() : '';

    if (wantedId) {
      const existing = scope.ownRecipes.getById(wantedId);
      if (!existing) {
        return { ok: false, fieldErrors: { id: NOT_FOUND } };
      }
      if (isExampleDraftForm(rowToForm(existing))) {
        /* An example sketch is never saved over as a real own recipe. */
        return {
          ok: false,
          fieldErrors: { form: 'Eksempelskitser kan ikke gemmes som egne opskrifter.' },
        };
      }
      const updated = scope.ownRecipes.update(
        existing.id,
        formToUpdateRecipe(
          { ...form, id: existing.id, sourceId: existing.source_id },
          existing,
          /* Only patch minutes when the input actually carried it (#47):
             an omitted minutes keeps the stored duration, explicit 0
             still writes 0. The create path below keeps the 0 default. */
          { minutesProvided },
        ),
      );
      return {
        ok: true,
        recipe: rowToForm(updated),
        allergen: assessRecipeAllergens(updated.ingredients_json, selectedAllergens),
      };
    }

    const created = scope.ownRecipes.create(formToNewRecipe({ ...form, id: null, sourceId: null }));
    return {
      ok: true,
      recipe: rowToForm(created),
      allergen: assessRecipeAllergens(created.ingredients_json, selectedAllergens),
    };
  } catch (err) {
    if (err instanceof OwnershipError) {
      return { ok: false, fieldErrors: { form: NOT_FOUND } };
    }
    throw err;
  }
}

export async function deleteOwnRecipe(id: string): Promise<DeleteOwnRecipeResult> {
  try {
    migrate();
    const hid = currentHouseholdId();
    if (!hid) {
      return { ok: false, fieldErrors: { household: HOUSEHOLD_NOT_FOUND } };
    }
    const wantedId = typeof id === 'string' ? id.trim() : '';
    if (!wantedId) {
      return { ok: false, fieldErrors: { id: NOT_FOUND } };
    }
    const scope = withHousehold(hid);
    const existing = scope.ownRecipes.getById(wantedId);
    if (!existing) {
      return { ok: false, fieldErrors: { id: NOT_FOUND } };
    }
    /* No dead plan rows (#24 round 4): week_items.recipe_id has no FK, so
       deleting the recipe alone would leave plan rows pointing at a gone
       recipe. Chosen remedy: remove this household's week_items rows that
       point at the recipe, before removing the recipe itself. Removing the
       row (rather than nulling recipe_id, which is NOT NULL with '' as the
       no-recipe sentinel) frees the day slot honestly — the day is simply
       unplanned again — instead of leaving a ghost dish name occupying it.
       scope.weekItems.list() is household-scoped, so other households'
       rows are never touched. */
    for (const item of scope.weekItems.list()) {
      if (item.recipe_id === existing.id) {
        scope.weekItems.remove(item.id);
      }
    }
    scope.ownRecipes.remove(existing.id);
    return { ok: true, id: existing.id };
  } catch (err) {
    if (err instanceof OwnershipError) {
      return { ok: false, fieldErrors: { form: NOT_FOUND } };
    }
    throw err;
  }
}

/* ───────── “Vælg til dag” (#24 round 3, all seven days in #26) ───────── */

/* The day selector and server validation support all seven ISO weekdays.
   Stored slots stay man=1, tir=2, tor=3, fre=4; ons/lør/søn take 5–7 and
   chronological ordering comes from the weekday list, never slot numbers.
   The write itself goes through the shared durable plan store so the
   /opskrifter selector and the /uge/start flow use one plan system. */
export async function chooseRecipeForDay(
  recipeId: string,
  dayKey: string,
  ...forged: unknown[]
): Promise<ChooseRecipeForDayResult> {
  /* The household is server-selected; any client-supplied options payload
     (including a householdId) is rejected outright. */
  if (forged.length > 0) {
    return { ok: false, fieldErrors: { household: HOUSEHOLD_NOT_FOUND } };
  }
  const result = await chooseRecipeForDayCore(recipeId, dayKey);
  if (!result.ok) {
    const mapped: OwnRecipeFieldErrors = {};
    const fe = result.fieldErrors;
    if (fe.household) mapped.household = fe.household;
    if (fe.day) mapped.day = fe.day;
    if (fe.week) mapped.form = fe.week;
    if (fe.recipe) {
      if (fe.recipe.includes('Eksempelskitse')) mapped.form = fe.recipe;
      else mapped.id = fe.recipe;
    }
    if (fe.form) mapped.form = fe.form;
    if (fe.allergen) mapped.allergen = fe.allergen;
    return { ok: false, fieldErrors: mapped };
  }
  return { ok: true, weekItem: result.weekItem };
}
