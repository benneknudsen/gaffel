// Server-side binding layer between encrypted inline server-action closures
// and lib/live-plan-store (#26 round 2). The bound household id is supplied
// only by the server page that selected it; anything client-supplied in the
// payload is rejected, so a forged householdId can neither switch household
// nor return another household's state.

import {
  addShoppingExtra,
  choosePlanRecipe,
  chooseRecipeForDayCore,
  lockPlanWeek,
  refreshShoppingList,
  removePlanDish,
  removeShoppingExtra,
  reorderShoppingLines,
  savePlanSettings,
  setShoppingLineChecked,
  updateShoppingExtra,
  type ChosenWeekItem,
  type LiveFieldErrors,
  type LiveMutationResult,
  type LiveWeekLoad,
} from './live-plan-store';
import type {
  AddShoppingExtraInput,
  ChoosePlanRecipeInput,
  LockPlanWeekInput,
  RefreshShoppingListInput,
  RemovePlanDishInput,
  RemoveShoppingExtraInput,
  ReorderShoppingLinesInput,
  SavePlanSettingsInput,
  SetShoppingLineCheckedInput,
  UpdateShoppingExtraInput,
} from './live-actions';

const HOUSEHOLD_NOT_FOUND = 'Husstanden blev ikke fundet.';

function forgedHouseholdResult(): { ok: false; fieldErrors: LiveFieldErrors } {
  return { ok: false, fieldErrors: { household: HOUSEHOLD_NOT_FOUND } };
}

function containsClientHousehold(input: unknown): boolean {
  if (!input || typeof input !== 'object') return false;
  const record = input as Record<string, unknown>;
  return (
    Object.prototype.hasOwnProperty.call(record, 'householdId') ||
    Object.prototype.hasOwnProperty.call(record, 'household_id')
  );
}

export async function savePlanSettingsBound(
  householdId: string,
  input: SavePlanSettingsInput,
): Promise<LiveMutationResult> {
  if (containsClientHousehold(input)) return forgedHouseholdResult();
  return savePlanSettings({ ...(input as SavePlanSettingsInput), householdId });
}

export async function choosePlanRecipeBound(
  householdId: string,
  input: ChoosePlanRecipeInput,
): Promise<LiveMutationResult> {
  if (containsClientHousehold(input)) return forgedHouseholdResult();
  return choosePlanRecipe({ ...(input as ChoosePlanRecipeInput), householdId });
}

export async function removePlanDishBound(
  householdId: string,
  input: RemovePlanDishInput,
): Promise<LiveMutationResult> {
  if (containsClientHousehold(input)) return forgedHouseholdResult();
  return removePlanDish({ ...(input as RemovePlanDishInput), householdId });
}

export async function lockPlanWeekBound(
  householdId: string,
  input: LockPlanWeekInput,
): Promise<LiveMutationResult> {
  if (containsClientHousehold(input)) return forgedHouseholdResult();
  return lockPlanWeek({ ...(input as LockPlanWeekInput), householdId });
}

export async function refreshShoppingListBound(
  householdId: string,
  input: RefreshShoppingListInput,
): Promise<LiveMutationResult> {
  if (containsClientHousehold(input)) return forgedHouseholdResult();
  return refreshShoppingList({ ...(input as RefreshShoppingListInput), householdId });
}

export async function setShoppingLineCheckedBound(
  householdId: string,
  input: SetShoppingLineCheckedInput,
): Promise<LiveMutationResult> {
  if (containsClientHousehold(input)) return forgedHouseholdResult();
  return setShoppingLineChecked({ ...(input as SetShoppingLineCheckedInput), householdId });
}

export async function addShoppingExtraBound(
  householdId: string,
  input: AddShoppingExtraInput,
): Promise<LiveMutationResult> {
  if (containsClientHousehold(input)) return forgedHouseholdResult();
  return addShoppingExtra({ ...(input as AddShoppingExtraInput), householdId });
}

export async function updateShoppingExtraBound(
  householdId: string,
  input: UpdateShoppingExtraInput,
): Promise<LiveMutationResult> {
  if (containsClientHousehold(input)) return forgedHouseholdResult();
  return updateShoppingExtra({ ...(input as UpdateShoppingExtraInput), householdId });
}

export async function removeShoppingExtraBound(
  householdId: string,
  input: RemoveShoppingExtraInput,
): Promise<LiveMutationResult> {
  if (containsClientHousehold(input)) return forgedHouseholdResult();
  return removeShoppingExtra({ ...(input as RemoveShoppingExtraInput), householdId });
}

export async function reorderShoppingLinesBound(
  householdId: string,
  input: ReorderShoppingLinesInput,
): Promise<LiveMutationResult> {
  if (containsClientHousehold(input)) return forgedHouseholdResult();
  return reorderShoppingLines({ ...(input as ReorderShoppingLinesInput), householdId });
}

export async function chooseRecipeForDayBound(
  householdId: string,
  recipeId: string,
  dayKey: string,
): Promise<
  | { ok: true; weekItem: ChosenWeekItem; state: LiveWeekLoad }
  | { ok: false; fieldErrors: LiveFieldErrors }
> {
  return chooseRecipeForDayCore(recipeId, dayKey, { householdId });
}
