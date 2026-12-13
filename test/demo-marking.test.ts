import { describe, expect, it } from 'vitest';
import { RECIPES, type Recipe } from '../lib/gaffel-data';
import { fmt, saveOf, seedWeek, type WeekState } from '../lib/gaffel-state';
import {
  MATCH,
  flyerStatus,
  readSummaryFor,
  savingLabel,
  sigFor,
  summariesFor,
  validateStep,
  validateZip,
} from '../lib/gaffel-weekflow';

const liveOffers: WeekState['offers'] = {
  lidl: { live: true, day: '', count: 42 },
  rema: { live: true, day: '', count: 17 },
};

describe('flyerStatus demo marking (#20)', () => {
  it('marks a live shop as example/simulated, never as actually read', () => {
    const f = flyerStatus(liveOffers, ['lidl'], 'lidl');
    expect(f.bold).toContain('Eksempel');
    expect(f.bold).toBe('Eksempel · Live nu');
    expect(f.rest).toContain('simuleret');
    expect(f.rest).toBe(' · simuleret, eks. 42 tilbud');
    expect(f.rest).not.toContain(' · læst ');
  });

  it('leaves waiting and no-flyer statuses unchanged', () => {
    const offers: WeekState['offers'] = {
      spar: { live: false, day: 'onsdag', count: 0 },
      netto: { live: false, day: '', count: 0 },
    };
    expect(flyerStatus(offers, ['spar'], 'spar')).toEqual({ bold: null, rest: 'venter til onsdag' });
    expect(flyerStatus(offers, [], 'spar')).toEqual({ bold: null, rest: 'kommer onsdag' });
    expect(flyerStatus(offers, ['netto'], 'netto')).toEqual({ bold: null, rest: 'ingen avis denne uge' });
  });
});

describe('readSummaryFor demo marking (#20)', () => {
  it('says simulated, not read, with waiting suffix preserved', () => {
    const text = readSummaryFor(['lidl', 'rema'], ['lidl', 'rema', 'spar'], 59, 11);
    expect(text).toContain('simuleret');
    expect(text).not.toContain(' butikker læst');
    expect(text).not.toContain(' butik læst');
    expect(text).toBe('2 butikker simuleret · 1 venter · 59 tilbud · 11 varer matcher din husstand');
  });

  it('uses the singular form when one shop was simulated', () => {
    const text = readSummaryFor(['lidl'], ['lidl'], 42, 7);
    expect(text).toContain('simuleret');
    expect(text).not.toContain(' butik læst');
    expect(text).toBe('1 butik simuleret · 42 tilbud · 7 varer matcher din husstand');
  });

  it('keeps the demo match numbers unchanged', () => {
    expect(MATCH).toEqual({ lidl: 7, rema: 4 });
  });
});

describe('summariesFor sum2 demo marking (#20)', () => {
  it('marks step 03 summary offers as simulated', () => {
    const state = { week: 46, offers: liveOffers } as unknown as WeekState;
    const sel = ['lidl'];
    const sums = summariesFor(state, ['man', 'tir', 'ons'], sel, '8600', sigFor(46, sel), 0);
    expect(sums[2]).toContain('simuleret');
    expect(sums[2]).not.toContain('læst');
    expect(sums[2]).toBe('42 tilbud simuleret');
  });
});

describe('savingLabel demo marking (#48, criterion 5)', () => {
  it('returns null when there is nothing to save', () => {
    const state = seedWeek(45);
    expect(savingLabel(state, null)).toBeNull();
    expect(savingLabel(state, undefined)).toBeNull();
    expect(savingLabel(state, { offers: [] } as unknown as Recipe)).toBeNull();
  });

  it('otherwise marks the amount as an example, with the amount in comma-decimal format', () => {
    const state = seedWeek(45);
    const r = RECIPES.find((recipe) => saveOf(state, recipe) > 0);
    expect(r).toBeDefined();
    const label = savingLabel(state, r);
    expect(label).toContain('Eksempel');
    expect(label).toContain(fmt(saveOf(state, r)));
    expect(label).toContain(',');
    expect(label).toBe('Eksempel · spar ' + fmt(saveOf(state, r)) + ' kr');
  });
});

describe('zip validation (#23: any four-digit postal code, no longer 8600-only)', () => {
  it('accepts 2000 and 8600, rejects codes without exactly four digits', () => {
    expect(validateZip('8600')).toBe('');
    expect(validateZip('2000')).toBe('');
    expect(validateZip('860')).toContain('fire cifre');
  });

  it('validateStep step 1 accepts 2000 and surfaces the four-digit message for bad codes', () => {
    const base = { weekStatus: 'new', days: ['man', 'tir', 'ons'], liveCount: 1, readSig: '', sig: '' };
    const ok = validateStep(1, { ...base, zip: '2000' });
    expect(ok.ok).toBe(true);
    expect(ok.zipError).toBe('');

    const bad = validateStep(1, { ...base, zip: '860' });
    expect(bad.ok).toBe(false);
    expect(bad.zipError).toContain('fire cifre');
    expect(bad.focus).toBe('zip');
  });
});
