// Week-start flow helpers ported from design/reference/ugestart.html's inline
// script (lines 141-448) on top of the prototype's gaffel.js. Pure functions
// return data/texts; the client island draws and owns all DOM and timers.
// The simulated flyer reading is marked as demo in the UI (#20); real offers
// (#25) come from the household's own entries/imports, never from a fetched
// flyer, and demo matches below are never presented as real offers.

import { fmt, isNew, total, type Balance, type PlanMode, type WeekState } from './gaffel-state';
import type { Offer } from './tilbud/model';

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

export function genToastFor(mode: PlanMode, planStats: { offers: number; total: number }): string {
  const head = mode === 'overrask' ? 'Ny uge' : mode === 'avis' ? 'Ud fra tilbud' : 'Forslag klar';
  return head + ' · ' + planStats.offers + ' tilbudsmatcher · ' + fmt(planStats.total) + ' kr';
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
    const dayError = ctx.days.length < 3;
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
