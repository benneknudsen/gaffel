// The ONLY public entry point to the server-side database (issue #21).
// #22 (browser-data import) and #23 (/setup) must import from here — never
// from lib/db/client, lib/db/scope, etc. directly. See lib/db/README.md.

export { getDb } from './client';
export { migrate } from './migrate';
export { backfillOffersFromWeeks } from './offers-backfill';
export type { BackfillOffersResult } from './offers-backfill';
export { withHousehold, assertOwnership, OwnershipError } from './scope';
export {
  createHousehold,
  ensureHousehold,
  getHousehold,
  listHouseholds,
} from './households';
export type {
  Household,
  SetupRecord,
  WeekRecord,
  WeekItemRecord,
  OwnRecipeRecord,
  OfferRecord,
  OfferTombstoneRecord,
  ReceiptRecord,
  NewHousehold,
  NewSetup,
  UpdateSetup,
  NewWeek,
  UpdateWeek,
  NewWeekItem,
  UpdateWeekItem,
  NewOwnRecipe,
  UpdateOwnRecipe,
  NewOffer,
  UpdateOffer,
  NewReceipt,
  UpdateReceipt,
} from './schema';
export type { MigrationResult } from './migrate';
