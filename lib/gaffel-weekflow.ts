// Week-start flow helpers ported from design/reference/ugestart.html's inline
// script (lines 141-448) on top of the prototype's gaffel.js. Pure functions
// return data/texts; the client island draws and owns all DOM and timers.
// The simulated flyer reading is marked as demo in the UI (#20); real offers
// (#25) come from the household's own entries/imports, never from a fetched
// flyer, and demo matches below are never presented as real offers.

import { FLYERS, WEEKS, WEEK_NOS, type Recipe } from './gaffel-data';
import { fmt, isNew, saveOf, total, type Balance, type PlanMode, type WeekState } from './gaffel-state';
import {
  isoWeekAndYear,
  isoWeekRange,
  statusOf,
  type Offer,
  type OfferStatusReference,
} from './tilbud/model';

export interface FlyerStatusView {
  bold: string | null;
  rest: string;
}

/* Flyer status per shop, as in ugestart.html flyerStatus(): live shops lead
   with a bold "Eksempel · Live nu" (simulated, marked as demo per #20),
   waiting shops say when their flyer comes. */
export function flyerStatus(
  offers: WeekState['offers'],
  sel: string[],
  k: string,
): FlyerStatusView {
  const o = offers[k] || { live: false, day: '', count: 0 };
  const on = sel.indexOf(k) !== -1;
  if (o.live) return { bold: 'Eksempel · Live nu', rest: ' · simuleret, eks. ' + o.count + ' tilbud' };
  if (o.day) return { bold: null, rest: on ? 'venter til ' + o.day : 'kommer ' + o.day };
  return { bold: null, rest: 'ingen avis denne uge' };
}

/* Demo matches (simulated) per live shop: offers that fit the household (7 + 4 = 11).
   Explicitly demo only (#25): week start no longer uses these numbers as real
   offers — real offers are the household's own validated entries/imports.
   Kept exported so the demo marking stays visible and testable (#20). */
export const MATCH: Record<string, number> = { lidl: 7, rema: 4 };

/* Shown savings text for a recipe whose amount comes from the prototype's
   demo flyer matching (offerMatches), never from the household's own
   Offer.itemKey — that real matching belongs to #26. The amount is
   therefore marked as an example everywhere it is shown (#48): null when
   there is nothing to save, otherwise "Eksempel · spar … kr". */
export function savingLabel(
  state: WeekState,
  r: Recipe | null | undefined,
): string | null {
  const save = saveOf(state, r);
  return save === 0 ? null : 'Eksempel · spar ' + fmt(save) + ' kr';
}

/* Provenance gate for model processing (#25). Importing or entering an offer
   does not by itself grant model use: the `provenance` field on the offer is
   the enforcing field, and only an explicit "user-entered" or
   "user-imported" passes. Everything else — unknown or unapproved
   third-party provenance, a missing field, or no offer at all — is blocked.
   The `source` field ("manual"/"json") alone never overrides this: a
   "json" offer with unknown provenance stays blocked. There is no AI in the
   v1 loop; this function documents and enforces the boundary. */
export function provenanceBlocksModel(offer: Pick<Offer, 'provenance'> | { provenance?: unknown } | null | undefined): boolean {
  return offer?.provenance !== 'user-entered' && offer?.provenance !== 'user-imported';
}

/* ───────── Household selection (#25 round 3) ─────────
   Pure resolution shared by /tilbud and /uge/start: with exactly one
   household that household is used; with none there is nothing to select;
   with several, only an explicit ?husstand=<id> that the server lookup
   confirms (and that is one of the listed households) selects one —
   anything else yields 'choose', and the pages then show a chooser and
   never read or write another household's data. The lookup is injected
   (pages pass getHousehold from lib/db) so this module stays client-safe:
   it never imports the database layer. */
export type HouseholdSelection<T extends { id: string }> =
  | { kind: 'selected'; household: T }
  | { kind: 'choose'; households: readonly T[] }
  | { kind: 'none' };

/* Normalize a ?husstand= value: repeated params take the first, the rest
   is trimmed, and empty means missing. Shared by the resolver below and
   by the pages, which need the same rule to tell a missing selection
   from an invalid one. */
export function requestedHouseholdId(
  requestedId: string | string[] | null | undefined,
): string {
  return (Array.isArray(requestedId) ? (requestedId[0] ?? '') : (requestedId ?? '')).trim();
}

export function resolveHouseholdSelection<T extends { id: string }>(
  households: readonly T[],
  requestedId: string | string[] | null | undefined,
  lookup?: (id: string) => T | null,
): HouseholdSelection<T> {
  if (households.length === 1) return { kind: 'selected', household: households[0] };
  if (households.length === 0) return { kind: 'none' };
  const raw = requestedHouseholdId(requestedId);
  if (!raw) return { kind: 'choose', households };
  const found = lookup ? lookup(raw) : households.find((h) => h.id === raw);
  const household = found ? households.find((h) => h.id === found.id) : undefined;
  return household ? { kind: 'selected', household } : { kind: 'choose', households };
}

/* ───────── The planned week (#25 round 3, fund 1) ─────────
   /uge/start plans weeks 45–47 (the WEEKS demo weeks, Nov 2026), never
   "today": offers are read for the selected week's Monday..Sunday and
   status is measured against that week, so a historical week's offers
   are usable and an offer valid only today cannot make a shop live in a
   planned week it does not cover. WeekState carries only the week
   number; the ISO week-year comes from the WEEKS entry's date (2026 for
   45–47), falling back to the current ISO week-year. */

/* Monday..Sunday of the planned ISO week `week` (year + ISO week). */
export function plannedWeekRange(week: number, year?: number): { from: string; to: string } {
  const weekYear =
    year ?? (WEEKS[week] ? Number(WEEKS[week].today.slice(0, 4)) : isoWeekAndYear(new Date()).year);
  return isoWeekRange(weekYear, week);
}

/* Monday of the first plannable week .. Sunday of the last: the range the
   server page fetches with offers.listValid(), so every week the view can
   switch to (45–47) has its offers available; the view then filters to
   the selected week. */
export function plannedWeeksRange(): { from: string; to: string } {
  return {
    from: plannedWeekRange(WEEK_NOS[0]).from,
    to: plannedWeekRange(WEEK_NOS[WEEK_NOS.length - 1]).to,
  };
}

/* The offers whose validity overlaps a planned week's Monday..Sunday —
   the same overlap listValid(from, to) selects. */
export function offersInWeekRange(
  offers: readonly Offer[],
  range: { from: string; to: string },
): Offer[] {
  return offers.filter((offer) => offer.validFrom <= range.to && offer.validTo >= range.from);
}

/* ───────── Real offers feed the week state (#25 round 2) ─────────
   The seed/persisted week state carries the prototype's demo flyers
   (live shops with invented counts). Those must never reach step 04 or
   plan generation: the week state's offers map is rebuilt from the
   server-read, validated household offers — the same source step 03
   lists — so a shop is only "live" when it holds an offer current for
   the planned week, and with zero such offers no shop is live at all.
   Callers in the week-start view pass the planned week's range as the
   status reference, never today. */

/* Build the WeekState offers map solely from validated real offers:
   per shop, live iff it holds at least one current offer, count = that
   shop's current offers. Demo counts/days from the seed are dropped. */
export function offersFromRealOffers(
  realOffers: readonly Offer[],
  now: OfferStatusReference = new Date(),
): WeekState['offers'] {
  const offers: WeekState['offers'] = {};
  for (const storeKey of Object.keys(FLYERS)) {
    const count = realOffers.filter(
      (offer) => offer.store === storeKey && statusOf(offer, now) === 'current',
    ).length;
    offers[storeKey] = { live: count > 0, day: '', count };
  }
  return offers;
}

/* The same week state with its demo offers replaced by the real ones. */
export function withRealOffers(
  state: WeekState,
  realOffers: readonly Offer[],
  now: OfferStatusReference = new Date(),
): WeekState {
  return { ...state, offers: offersFromRealOffers(realOffers, now) };
}

/* New weeks start from the shops that genuinely hold current offers;
   a started week's persisted shop choice is kept as saved. Callers pass
   a state already rebuilt with withRealOffers(), so demo flyers can
   never preselect a shop. */
export function selForWeek(w: WeekState): string[] {
  if (w.weekStatus === 'new') return w.stores.filter((k) => w.offers[k]?.live);
  return w.stores.slice();
}

/* "Ud fra tilbud" (avis) may only generate from real current offers.
   Planning without offers (foreslaa/overrask, demo-marked in the UI)
   stays allowed; generating "from offers" on demo data never is. */
export function canGenerateFromOffers(mode: PlanMode, currentOfferCount: number): boolean {
  return mode !== 'avis' || currentOfferCount > 0;
}

/* The read signature: re-entering step 03 only re-reads when week or shops changed. */
export function sigFor(week: number, sel: string[]): string {
  return week + '|' + sel.join(',');
}

export function readSummaryFor(live: string[], sel: string[], offers: number, match: number): string {
  const waiting = sel.length - live.length;
  return (
    live.length +
    (live.length === 1 ? ' butik' : ' butikker') +
    ' simuleret' +
    (waiting ? ' · ' + waiting + ' venter' : '') +
    ' · ' +
    offers +
    ' tilbud · ' +
    match +
    ' varer matcher din husstand'
  );
}

export interface BalanceViewData {
  tone: 'ochre' | 'muted' | 'sage';
  text: string;
  note: string;
  notes: Balance['notes'];
}

/* Ported from balanceHtml in gaffel.js (lines 353-368): breaks are ochre
   warnings, notes are muted, otherwise the week reads sage. */
export function balanceHtmlFor(bal: Balance): BalanceViewData {
  if (!bal.ok) return { tone: 'ochre', text: bal.text, note: bal.note, notes: bal.notes };
  if (bal.notes && bal.notes.length) {
    return { tone: 'muted', text: bal.notes[0].text, note: '', notes: bal.notes };
  }
  return { tone: 'sage', text: bal.text, note: '', notes: bal.notes };
}

export function dayNoteVisible(days: string[]): boolean {
  return days.join(',') !== 'man,tir,tor,fre';
}

/* Toast for a generated plan. The stats' offer count comes from the
   prototype's demo flyer matching and is never presented as real offers:
   - "avis" with real current offers counts only those real offers;
   - every other generation (incl. "avis" without real offers, which the
     UI blocks before this point) says "demo" and carries no offer count. */
export function genToastFor(
  mode: PlanMode,
  planStats: { offers: number; total: number },
  opts: { currentOfferCount?: number } = {},
): string {
  const currentOfferCount = opts.currentOfferCount ?? 0;
  if (mode === 'avis' && currentOfferCount > 0) {
    return 'Ud fra tilbud · ' + currentOfferCount + ' aktuelle tilbud · ' + fmt(planStats.total) + ' kr';
  }
  const head = mode === 'overrask' ? 'Ny uge' : mode === 'avis' ? 'Ud fra tilbud' : 'Forslag klar';
  return head + ' · demo · ' + fmt(planStats.total) + ' kr';
}

/* A Danish postal code is exactly four digits (#23: no 8600-only restriction). */
export function isValidPostnummer(input: string): boolean {
  return /^\d{4}$/.test((input ?? '').trim());
}

export function validateZip(zip: string): string {
  if (!isValidPostnummer(zip)) return 'Et dansk postnummer har fire cifre, fx 8600.';
  return '';
}

export interface WeekflowCtx {
  weekStatus: string;
  days: string[];
  zip: string;
  liveCount: number;
  readSig: string;
  sig: string;
}

export interface ValidationResult {
  ok: boolean;
  dayError: boolean;
  shopError: boolean;
  zipError: string;
  focus: 'daychip' | 'zip' | null;
}

const okResult: ValidationResult = { ok: true, dayError: false, shopError: false, zipError: '', focus: null };

/* Ported from validate(i) in ugestart.html (lines 338-352): the island applies
   the error texts and moves focus to the hinted field. */
export function validateStep(step: number, ctx: WeekflowCtx): ValidationResult {
  if (step === 0) {
    if (ctx.weekStatus === 'locked') {
      return { ok: false, dayError: false, shopError: false, zipError: '', focus: null };
    }
    const dayError = ctx.days.length < 1;
    return {
      ok: !dayError,
      dayError,
      shopError: false,
      zipError: '',
      focus: dayError ? 'daychip' : null,
    };
  }
  if (step === 1) {
    /* Planning without offers is allowed (#25): no live shop is required to
       continue — the household may simply have no current offers. Only the
       postal code is still required. */
    const zipError = validateZip(ctx.zip);
    return {
      ok: !zipError,
      dayError: false,
      shopError: false,
      zipError,
      focus: zipError ? 'zip' : null,
    };
  }
  if (step === 2) {
    return { ...okResult, ok: ctx.readSig === ctx.sig && ctx.sig !== '' };
  }
  return { ...okResult };
}

/* Step summaries sum0-sum3, ported from summaries() in ugestart.html (lines 331-337). */
export function summariesFor(
  state: WeekState,
  days: string[],
  sel: string[],
  zip: string,
  readSig: string,
  max: number,
): [string, string, string, string] {
  const live = sel.filter((k) => state.offers[k] && state.offers[k].live);
  const sum0 = 'Uge ' + state.week + ' · ' + days.length + (days.length === 1 ? ' aften' : ' aftener');
  const sum1 = sel.length + (sel.length === 1 ? ' butik' : ' butikker') + ' · ' + (zip.trim() || '—');
  const sum2 =
    readSig === sigFor(state.week, sel)
      ? live.reduce((a, k) => a + state.offers[k].count, 0) + ' tilbud simuleret'
      : '';
  const sum3 = max >= 3 && !isNew(state) ? fmt(total(state, state.store)) + ' kr' : '';
  return [sum0, sum1, sum2, sum3];
}
