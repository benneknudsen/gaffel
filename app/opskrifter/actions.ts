// Own-recipe server actions (#24): list / save / delete the household's own
// full recipes server-side via lib/db (the only DB entry point). Validation
// is inline and returns fieldErrors (never a thrown validation error);
// OwnershipError is mapped to a generic message — it carries household ids
// and must never be serialized to the client (lib/db README rule 6).
// Unexpected infrastructure failures throw, as in app/setup/actions.ts.

'use server';

import { OwnershipError, migrate, withHousehold } from '../../lib/db';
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
  title: string;
  description: string;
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
  | 'form';

export type OwnRecipeFieldErrors = Partial<Record<OwnRecipeFieldKey, string>>;

export type SaveOwnRecipeResult =
  | { ok: true; recipe: OwnRecipeForm }
  | { ok: false; fieldErrors: OwnRecipeFieldErrors };

export type ListOwnRecipesResult =
  | { ok: true; recipes: OwnRecipeForm[] }
  | { ok: false; fieldErrors: OwnRecipeFieldErrors };

export type DeleteOwnRecipeResult =
  | { ok: true; id: string }
  | { ok: false; fieldErrors: OwnRecipeFieldErrors };

const NOT_FOUND = 'Opskriften blev ikke fundet.';
const HOUSEHOLD_NOT_FOUND = 'Husstanden blev ikke fundet.';
const SAVE_FAILED = 'Opskriften kunne ikke gemmes. Prøv igen.';

function validateInput(input: OwnRecipeInput): {
  fieldErrors: OwnRecipeFieldErrors;
  form: Omit<OwnRecipeForm, 'id' | 'sourceId'> | null;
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

  let minutes = 0;
  if (input.minutes !== undefined && input.minutes !== null) {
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
      ingredients.push({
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
      steps.push({
        title: raw && typeof raw.title === 'string' ? raw.title.trim() : '',
        description,
      });
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { fieldErrors, form: null };
  }
  return {
    fieldErrors,
    form: { name, servings, minutes, ingredients, steps },
  };
}

export async function listOwnRecipes(): Promise<ListOwnRecipesResult> {
  try {
    migrate();
    const id = currentHouseholdId();
    if (!id) {
      return { ok: false, fieldErrors: { household: HOUSEHOLD_NOT_FOUND } };
    }
    const recipes = withHousehold(id).ownRecipes.list().map(rowToForm);
    return { ok: true, recipes };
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
  const { fieldErrors, form } = validateInput(input);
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
        formToUpdateRecipe({ ...form, id: existing.id, sourceId: existing.source_id }, existing),
      );
      return { ok: true, recipe: rowToForm(updated) };
    }

    const created = scope.ownRecipes.create(formToNewRecipe({ ...form, id: null, sourceId: null }));
    return { ok: true, recipe: rowToForm(created) };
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
    scope.ownRecipes.remove(existing.id);
    return { ok: true, id: existing.id };
  } catch (err) {
    if (err instanceof OwnershipError) {
      return { ok: false, fieldErrors: { form: NOT_FOUND } };
    }
    throw err;
  }
}
