import { describe, expect, it } from 'vitest';
import {
  MATCH,
  flyerStatus,
  readSummaryFor,
  sigFor,
  summariesFor,
  validateStep,
  validateZip,
} from '../lib/gaffel-weekflow';
import type { WeekState } from '../lib/gaffel-state';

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

describe('zip validation unchanged (#20)', () => {
  it('still says the prototype only covers 8600', () => {
    expect(validateZip('8600')).toBe('');
    expect(validateZip('2000')).toContain('Prototypen dækker kun 8600');
    expect(validateZip('860')).toContain('fire cifre');
  });

  it('validateStep step 1 surfaces the unchanged zip message', () => {
    const bad = validateStep(1, {
      weekStatus: 'new',
      days: ['man', 'tir', 'ons'],
      zip: '2000',
      liveCount: 1,
      readSig: '',
      sig: '',
    });
    expect(bad.ok).toBe(false);
    expect(bad.zipError).toContain('Prototypen dækker kun 8600');
    expect(bad.focus).toBe('zip');

    const ok = validateStep(1, {
      weekStatus: 'new',
      days: ['man', 'tir', 'ons'],
      zip: '8600',
      liveCount: 1,
      readSig: '',
      sig: '',
    });
    expect(ok.ok).toBe(true);
    expect(ok.zipError).toBe('');
  });
});
