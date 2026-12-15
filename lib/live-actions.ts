// Client-safe contracts for the durable live-week server actions (#26).
// The household is never part of these inputs: every server page binds the
// action to the household it selected server-side before handing the action
// to a client island.

import type { AllergenConfirmationInput, LiveMutationResult } from './live-plan-store';
import type {
  ReceiptMutationResult,
  SaveReceiptInput,
} from './manual-receipt';

export interface SavePlanSettingsInput {
  year: number;
  week: number;
  days: string[];
  stores?: string[];
  store?: string;
  remember?: boolean;
}

export interface ChoosePlanRecipeInput {
  year: number;
  week: number;
  recipeId: string;
  dayKey: string;
}

export interface RemovePlanDishInput {
  year: number;
  week: number;
  dayKey: string;
}

export interface LockPlanWeekInput {
  year: number;
  week: number;
  allergenConfirmation?: AllergenConfirmationInput;
}

export interface RefreshShoppingListInput {
  year: number;
  week: number;
  allergenConfirmation?: AllergenConfirmationInput;
}

export interface SetShoppingLineCheckedInput {
  year: number;
  week: number;
  identity: string;
  checked: boolean;
}

export interface AddShoppingExtraInput {
  year: number;
  week: number;
  id?: string;
  name: string;
  qty?: string;
  dept?: string;
  at?: string;
}

export interface UpdateShoppingExtraInput {
  year: number;
  week: number;
  id: string;
  patch: Partial<{
    name: string;
    qty: string;
    dept: string;
    at: string;
    checked: boolean;
  }>;
}

export interface RemoveShoppingExtraInput {
  year: number;
  week: number;
  id: string;
}

export interface ReorderShoppingLinesInput {
  year: number;
  week: number;
  orderedIdentities: string[];
}

export interface LivePlanActions {
  savePlanSettings(input: SavePlanSettingsInput): Promise<LiveMutationResult>;
  choosePlanRecipe(input: ChoosePlanRecipeInput): Promise<LiveMutationResult>;
  removePlanDish(input: RemovePlanDishInput): Promise<LiveMutationResult>;
  lockPlanWeek(input: LockPlanWeekInput): Promise<LiveMutationResult>;
  refreshShoppingList(input: RefreshShoppingListInput): Promise<LiveMutationResult>;
  setShoppingLineChecked(input: SetShoppingLineCheckedInput): Promise<LiveMutationResult>;
  addShoppingExtra(input: AddShoppingExtraInput): Promise<LiveMutationResult>;
  updateShoppingExtra(input: UpdateShoppingExtraInput): Promise<LiveMutationResult>;
  removeShoppingExtra(input: RemoveShoppingExtraInput): Promise<LiveMutationResult>;
  reorderShoppingLines(input: ReorderShoppingLinesInput): Promise<LiveMutationResult>;
}

export type OverviewActions = Pick<LivePlanActions, 'savePlanSettings'>;
export type WeekStartActions = Pick<
  LivePlanActions,
  'savePlanSettings' | 'choosePlanRecipe' | 'removePlanDish' | 'lockPlanWeek'
>;
export type ShoppingActions = Pick<
  LivePlanActions,
  | 'refreshShoppingList'
  | 'setShoppingLineChecked'
  | 'addShoppingExtra'
  | 'updateShoppingExtra'
  | 'removeShoppingExtra'
  | 'reorderShoppingLines'
> & {
  saveReceipt(input: SaveReceiptInput): Promise<ReceiptMutationResult>;
};
