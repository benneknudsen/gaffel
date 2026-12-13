// One-time backfill from the weeks.offers JSON blob to the offers table
// (issue #25 offers-table migration). Called by migrate() exactly once,
// guarded by the 'backfill-offers-v1' marker in _migrations (written in the
// same transaction as the backfill itself, so migrate() stays idempotent).
// Callable directly too, but a re-run is a no-op once the marker exists
// (#25 round 4, fund 6): it returns skippedBecause: 'already-applied'
// without touching anything, so a direct re-run after a user deleted an
// offer through /tilbud can never resurrect it. A successful run writes
// the marker itself (INSERT OR IGNORE), so the guard holds however the
// backfill first ran. Within a run that does execute, a re-run-style
// protection also applies to rows that already existed before it: only
// identities created within the run itself are merged, updated or
// tombstoned; a post (or tombstone) for a pre-existing identity is counted
// in `skipped` and logged, so a user's price correction made through
// /tilbud survives. The weeks.offers column is only read here, never
// written; it is dead data after the backfill. The whole run — reads,
// upserts and the marker write — executes in ONE sqlite.transaction
// opened by backfillOffersFromWeeks itself (#25 round 9, fund 2), so a
// direct call is atomic exactly like the migrate() path, and identities
// the household deleted through /tilbud (offers_tombstones, fund 1) are
// never resurrected by a replay: the shared guard snapshots the
// tombstones at run start and skips such posts (logged in `skipped`).
//
// Semantics — the old read model, week by week in ascending order
// (year, week_number), applied per week in this order:
//   1. the week's tombstones (`removedIdentities`) delete their identities
//      from the table at that point (a later week may re-add them);
//   2. posts that failed validation only on their price are preserved as
//      rows with price_ore = NULL and their original JSON in raw_json;
//   3. the week's valid posts upsert.
// Writes go through withHousehold().offers.upsert — the common merge in
// lib/db/scope.ts — never a backfill-private SQL upsert, so the two import
// paths produce identical rows: a priceless re-import keeps the known
// price_ore (COALESCE), imported_at of the same identity is preserved, an
// existing user-entered source/provenance is never restamped, and raw_json
// merges key-wise (new keys on top of old, none lost). Within one run a
// later week's post therefore merges into an earlier week's post of the
// same identity exactly as a re-import would.
//
// Reporting: `inserted` counts net-new identities present after the run
// that were absent before it; `updated` counts upserts applied to rows
// created earlier in this same run; `skipped` counts posts that could not
// be preserved at all (logged with household, week and identity), malformed
// tombstones (also logged), and posts/tombstones targeting identities that
// already existed before the run. Nothing is dropped silently.

import { getDb } from './client';
import { withHousehold } from './scope';
import {
  createOffersReplayGuard,
  newOfferFromOffer,
  parseStoredOffers,
  validateTombstone,
} from '../tilbud/import';
import type { NewOffer } from './schema';

/** The _migrations marker recording that this backfill has been applied
    (written by migrate() in the same transaction, and by a successful
    direct run itself — see the header). */
export const BACKFILL_OFFERS_MARKER = 'backfill-offers-v1';

export interface BackfillOffersResult {
  /** Net-new offer rows after this run (present after, absent before). */
  inserted: number;
  /** Upserts applied to rows created earlier in this same run. */
  updated: number;
  households: number;
  /**
   * Posts that could not be preserved, malformed tombstones, and
   * posts/tombstones for identities that already existed before the run
   * (logged with household, week and identity).
   */
  skipped: number;
  /**
   * Set only on the no-op re-run path: the 'backfill-offers-v1' marker
   * already existed, so nothing was read or written (fund 6).
   */
  skippedBecause?: 'already-applied';
}

export function backfillOffersFromWeeks(): BackfillOffersResult {
  /* Fund 2 (#25 round 9): the transaction lives HERE, inside the exported
     function, so a direct call is atomic too — not only the migrate()
     path. A failure mid-run rolls back every upsert AND the marker write
     at the end of the run, so no half-backfilled data is ever left behind
     as "pre-existing" for the next run to skip. When migrate() already
     holds a transaction, better-sqlite3 turns this into a savepoint. */
  const sqlite = getDb().$client;
  return sqlite.transaction(() => runBackfillOffersFromWeeks())();
}

function runBackfillOffersFromWeeks(): BackfillOffersResult {
  const sqlite = getDb().$client;

  /* Fund 6: a re-run after the marker exists is a no-op, however the first
     run happened (migrate() or a direct call) — in particular it cannot
     resurrect an offer the household deleted through /tilbud since. */
  const marker = sqlite
    .prepare('SELECT version FROM _migrations WHERE version = ?')
    .get(BACKFILL_OFFERS_MARKER);
  if (marker) {
    return {
      inserted: 0,
      updated: 0,
      skipped: 0,
      households: 0,
      skippedBecause: 'already-applied',
    };
  }
  const rows = sqlite
    .prepare(
      'SELECT household_id, year, week_number, offers FROM weeks ' +
        "WHERE offers IS NOT NULL AND offers <> '{}' ORDER BY year, week_number, household_id",
    )
    .all() as Array<{ household_id: string; year: number; week_number: number; offers: string }>;

  const scopes = new Map<string, ReturnType<typeof withHousehold>>();
  const scopeFor = (householdId: string) => {
    let scope = scopes.get(householdId);
    if (!scope) {
      scope = withHousehold(householdId);
      scopes.set(householdId, scope);
    }
    return scope;
  };

  /* The shared replay guard (#25 round 5, fund 2): the same createOffers-
     ReplayGuard the /import browser-state commit uses, so the pre-existing
     protection cannot diverge between the two paths. It snapshots each
     household's identities before that household's first write here. */
  const replay = createOffersReplayGuard(scopeFor);

  const households = new Set<string>();
  let updated = 0;
  let skipped = 0;
  const warnSkip = (message: string): void => {
    skipped++;
    console.warn(message);
  };

  const writeRow = (householdId: string, weekLabel: string, mapped: NewOffer): void => {
    /* Common merge via the guard: only identities this run created are
       written; pre-existing ones are counted and logged. */
    const outcome = replay.upsert(householdId, mapped);
    if (outcome.status === 'skipped-pre-existing') {
      warnSkip(
        `[offers-backfill] skipped offer for pre-existing identity household=${householdId} ` +
          `week=${weekLabel} identity=${outcome.identity}`,
      );
      return;
    }
    if (outcome.status === 'skipped-tombstoned') {
      /* Fund 1 (#25 round 9): the household deleted this identity through
         /tilbud; a backfill replay must not resurrect it. */
      warnSkip(
        `[offers-backfill] skipped offer for user-deleted (tombstoned) identity household=${householdId} ` +
          `week=${weekLabel} identity=${outcome.identity}`,
      );
      return;
    }
    if (outcome.status === 'updated') updated++;
  };

  for (const row of rows) {
    households.add(row.household_id);
    const weekLabel = `${row.year}-W${row.week_number}`;
    /* parseStoredOffers validates item by item and hands back tombstones,
       preserved NULL-price rows and unusable items separately, so the week
       order above can be respected (never blocking the valid rest). */
    const parsed = parseStoredOffers(row.offers);

    // 1. Tombstones delete their identities at this point in week order —
    //    but only rows created in this run; a malformed tombstone (or one
    //    for a pre-existing row) is counted in `skipped` and logged.
    /* Malformed tombstones arrive from parseStoredOffers already counted
       in `parsed.skipped` (#25 round 5, fund 3); log each with household,
       week and raw value here without counting it a second time. */
    for (const tombstone of parsed.invalidTombstones) {
      console.warn(
        `[offers-backfill] skipped malformed tombstone household=${row.household_id} ` +
          `week=${weekLabel} identity=${tombstone.identity} raw=${tombstone.rawJson ?? ''} ` +
          `errors=${tombstone.errors.join('; ')}`,
      );
    }
    for (const identity of parsed.removedIdentities) {
      const checked = validateTombstone(identity);
      if (!checked.ok) {
        warnSkip(
          `[offers-backfill] skipped malformed tombstone household=${row.household_id} ` +
            `week=${weekLabel} identity=${identity} raw=${JSON.stringify(identity)}`,
        );
        continue;
      }
      const outcome = replay.removeByIdentity(row.household_id, checked.identity);
      if (outcome.status === 'skipped-pre-existing') {
        warnSkip(
          `[offers-backfill] skipped tombstone for pre-existing identity household=${row.household_id} ` +
            `week=${weekLabel} identity=${identity}`,
        );
      }
    }

    // 2. Price-invalid posts preserved as NULL-price rows (valid posts of
    //    the same week, applied next, still merge over them).
    for (const preserved of parsed.preservedInvalid) {
      writeRow(row.household_id, weekLabel, preserved);
    }

    // 3. Valid posts, merged into run-created rows of earlier weeks.
    for (const offer of parsed.offers) {
      writeRow(row.household_id, weekLabel, newOfferFromOffer(offer));
    }

    // Unusable posts: counted and logged with identity, never silent.
    skipped += parsed.skipped;
    for (const item of parsed.invalidItems) {
      if (item.preservedRow !== null) continue;
      console.warn(
        `[offers-backfill] skipped unusable offer household=${row.household_id} ` +
          `week=${weekLabel} identity=${item.identity} errors=${item.errors.join('; ')} ` +
          `raw=${item.rawJson ?? ''}`,
      );
    }
  }

  const inserted = replay.netInserted();

  /* Record the run (fund 6) so any later re-run — migrate() or direct —
     is the already-applied no-op above. INSERT OR IGNORE because
     migrate() records the same marker in its surrounding transaction. */
  sqlite
    .prepare('INSERT OR IGNORE INTO _migrations (version, applied_at) VALUES (?, ?)')
    .run(BACKFILL_OFFERS_MARKER, new Date().toISOString());

  return { inserted, updated, households: households.size, skipped };
}
