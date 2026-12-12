import { describe, expect, it } from 'vitest';
import { DEPTS, ITEMS, PANTRY } from '../lib/gaffel-data';
import { bonPaint, chipFor, exampleLines, groupsFor, parseTotal } from '../lib/gaffel-shopping';

describe('exampleLines', () => {
  it('builds the prototype example receipt: 14 lines, 9 plan and 5 misc', () => {
    const lines = exampleLines();
    expect(lines).toHaveLength(14);
    expect(lines.filter((l) => l.to === 'plan')).toHaveLength(9);
    expect(lines.filter((l) => l.to === 'misc')).toHaveLength(5);
  });

  it('has exactly three discounted lines: bryst, bacon and Opvasketabs', () => {
    const lines = exampleLines();
    const discounted = lines.filter((l) => l.disc !== null);
    expect(discounted).toHaveLength(3);
    expect(discounted.map((l) => l.name)).toEqual(['Kyllingebryst', 'Bacon i tern', 'Opvasketabs']);

    const byName = new Map(lines.map((l) => [l.name, l]));
    expect(byName.get('Kyllingebryst')?.disc).toEqual({ list: 34.95, label: 'Lidl Plus', amount: 5.0 });
    expect(byName.get('Bacon i tern')?.disc).toEqual({ list: 13.95, label: 'Avisrabat', amount: 2.0 });
    expect(byName.get('Opvasketabs')?.disc).toEqual({ list: 24.95, label: 'Lidl Plus', amount: 5.0 });
  });
});

describe('bonPaint', () => {
  it('reconciles the example receipt to the measured 247,00 kr', () => {
    const bon = bonPaint(exampleLines());
    expect(bon.plan).toBe(176.45);
    expect(bon.misc).toBe(70.55);
    expect(bon.sum).toBe(247.0);
    expect(bon.pct).toBe(71);
    expect(bon.miscPct).toBe(29);
    expect(bon.gross).toBe(259.0);
    expect(bon.disc).toBe(12.0);
    expect(bon.discN).toBe(3);
    expect(bon.summary).toBe('Varer 259,00 kr − rabatter 12,00 kr (3 linjer) = 247,00 kr');
    expect(bon.ariaLabel).toBe('Madplan 176,45 kr, diverse 70,55 kr');
  });

  it('moves the Kaffe line to plan without changing sum, gross or discounts', () => {
    const lines = exampleLines().map((l) => (l.name === 'Kaffe, formalet' ? { ...l, to: 'plan' as const } : l));
    const bon = bonPaint(lines);
    expect(bon.plan).toBe(211.4);
    expect(bon.misc).toBe(35.6);
    expect(bon.sum).toBe(247.0);
    expect(bon.gross).toBe(259.0);
    expect(bon.disc).toBe(12.0);
    expect(bon.discN).toBe(3);
  });
});

describe('chipFor', () => {
  it('validates an exact match and reports deviations in clay', () => {
    expect(chipFor(247, 247)).toEqual({ tone: 'sage', text: 'Sum valideret · 247,00 kr' });
    expect(chipFor(250, 247)).toEqual({ tone: 'clay', text: 'Afvigelse 3,00 kr' });
    expect(chipFor(247.5, 247)).toEqual({ tone: 'clay', text: 'Afvigelse 0,50 kr' });
  });
});

describe('parseTotal', () => {
  it('parses Danish totals and yields NaN for garbage', () => {
    expect(parseTotal('247,00')).toBe(247);
    expect(parseTotal('1.234,56')).toBe(1234.56);
    expect(Number.isNaN(parseTotal('abc'))).toBe(true);
  });
});

describe('groupsFor', () => {
  it('groups lidl and rema by department with the pantry last', () => {
    for (const store of ['lidl', 'rema'] as const) {
      const groups = groupsFor(store, ITEMS, DEPTS, PANTRY);
      expect(groups.map((g) => g.title)).toEqual(['Grønt', 'Kød & Fjerkræ', 'Mejeri', 'Har hjemme']);
    }
    const pantry = groupsFor('lidl', ITEMS, DEPTS, PANTRY).at(-1);
    expect(pantry?.items).toEqual([]);
    expect(pantry?.pantryNames).toHaveLength(6);
    expect(pantry?.pantryNames).toEqual(PANTRY);
  });

  it('groups kombi by store and puts a rema-cheaper item in the REMA group', () => {
    const synthetic = { ...ITEMS[0], rema: ITEMS[0].lidl - 1 };
    const groups = groupsFor('kombi', [synthetic], DEPTS, PANTRY);
    expect(groups.map((g) => g.title)).toEqual(['Lidl Silkeborg', 'REMA 1000', 'Har hjemme']);

    const remaGroup = groups.find((g) => g.key === 'rema');
    const lidlGroup = groups.find((g) => g.key === 'lidl');
    expect(remaGroup?.items.map((it) => it.id)).toEqual([synthetic.id]);
    expect(lidlGroup?.items.map((it) => it.id)).not.toContain(synthetic.id);
  });
});
