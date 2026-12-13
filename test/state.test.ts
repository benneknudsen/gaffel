import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECKED0, DISHES, type Recipe } from '../lib/gaffel-data';
import {
  altsFor,
  balanceOf,
  chooseRecipe,
  dayRecipe,
  fresh,
  lockWeek,
  saving,
  seedWeek,
  setDayRecipe,
  setup0,
  startWeek,
  total,
  weekRecipes,
} from '../lib/gaffel-state';

describe('seedWeek', () => {
  it('seeds week 45 as a draft with two Nanna locks and the checked basket', () => {
    const s = seedWeek(45);
    expect(s.weekStatus).toBe('draft');
    expect(s.lock).toEqual({ 1: 'Nanna', 2: 'Nanna' });
    expect(s.checked).toEqual(CHECKED0);
    expect(s.checked).toHaveLength(9);
    expect(s.news).toBe('pending');
  });

  it('seeds other weeks as new with the fresh defaults', () => {
    const s = seedWeek(46);
    expect(s.weekStatus).toBe('new');
    expect(s.days).toEqual(fresh(46).days);
    expect(s.days).toEqual(['man', 'tir', 'tor', 'fre']);
  });
});

describe('lockWeek', () => {
  it('returns null for a new week', () => {
    expect(lockWeek(seedWeek(46))).toBeNull();
  });

  it('locks a draft week, keeping existing locks and locking the rest to dig', () => {
    const locked = lockWeek(seedWeek(45));
    expect(locked?.weekStatus).toBe('locked');
    expect(locked?.lock).toEqual({ 1: 'Nanna', 2: 'Nanna', 3: 'dig', 4: 'dig' });
    for (const d of DISHES) expect(locked?.lock[d.id]).toBeTruthy();
  });

  it('locks every dish after startWeek turns a new week into a draft', () => {
    const started = startWeek(seedWeek(46), {}, setup0()).state;
    expect(started.weekStatus).toBe('draft');
    const locked = lockWeek(started);
    expect(locked?.weekStatus).toBe('locked');
    for (const d of DISHES) expect(locked?.lock[d.id]).toBe('dig');
  });
});

describe('startWeek', () => {
  it('moves a new week to draft and clears lock and kept', () => {
    const dirty = { ...fresh(46), lock: { 1: 'dig' }, kept: { 1: true } };
    const { state } = startWeek(dirty, { days: ['ons'] }, setup0());
    expect(state.weekStatus).toBe('draft');
    expect(state.lock).toEqual({});
    expect(state.kept).toEqual({});
    expect(state.days).toEqual(['ons']);
  });

  it('chooses rema as the store when only rema is chosen, lidl when rema is absent', () => {
    const remaOnly = startWeek(fresh(46), { stores: ['rema'] }, setup0()).state;
    expect(remaOnly.store).toBe('rema');

    const noRema = startWeek(fresh(46), { stores: ['lidl'] }, setup0()).state;
    expect(noRema.store).toBe('lidl');
  });

  it('remembers the chosen stores in the next setup when asked', () => {
    const { state, setup } = startWeek(fresh(46), { stores: ['rema'], remember: true }, setup0());
    expect(setup.weekStores).toEqual(['rema']);
    expect(state.stores).toEqual(['rema']);
  });
});

describe('prices for seed week 45', () => {
  it('totals 198,35 kr at lidl and 234,80 kr at rema, saving the difference', () => {
    const s = seedWeek(45);
    expect(total(s, 'lidl')).toBe(198.35);
    expect(total(s, 'rema')).toBe(234.8);
    expect(saving(s)).toBe(36.45);
    expect(saving(s)).toBeCloseTo(total(s, 'rema') - total(s, 'lidl'), 2);
  });
});

describe('recipe alternatives', () => {
  it('offers at most four alternatives, none being the current recipe', () => {
    const s = seedWeek(45);
    const d = DISHES[0];
    const current = dayRecipe(s, d);
    const alts = altsFor(s, d);
    expect(alts.length).toBeLessThanOrEqual(4);
    expect(alts.length).toBeGreaterThan(0);
    for (const alt of alts) expect(alt.recipe.id).not.toBe(current?.id);
  });

  it('chooseRecipe sets the override and deletes it when back at the dish default', () => {
    const s = seedWeek(45);
    const d = DISHES[0];
    const alt = altsFor(s, d)[0];
    const chosen = chooseRecipe(s, d, alt.recipe.id);
    expect(chosen?.recipe[d.key]).toBe(alt.recipe.id);

    const reset = chosen ? chooseRecipe(chosen, d, d.def) : null;
    expect(reset?.recipe[d.key]).toBeUndefined();
    expect(Object.keys(reset?.recipe ?? {})).not.toContain(d.key);
  });

  it('refuses to overwrite a locked day', () => {
    const s = seedWeek(45);
    const d = DISHES[0];
    const alt = altsFor(s, d)[0];
    const result = setDayRecipe(s, d, alt.recipe.id);
    expect(result.ok).toBe(false);
    expect(result.lockedBy).toBe('Nanna');
  });
});

/* Household-scoped browser storage (#48 round 4, criteria 1-4): always
   namespaced with a household id, legacy keys only without one, and no
   owner marker. A fresh module instance per test (vi.resetModules) so
   the in-memory fallback starts empty, plus a Map-backed fake
   localStorage the assertions can inspect. */
describe('household-scoped browser storage (#48)', () => {
  let backing: Map<string, string>;
  let mod: typeof import('../lib/gaffel-state');

  beforeEach(async () => {
    vi.resetModules();
    backing = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        get length() {
          return backing.size;
        },
        key: (i: number) => [...backing.keys()][i] ?? null,
        getItem: (k: string) => backing.get(k) ?? null,
        setItem: (k: string, v: string) => {
          backing.set(k, String(v));
        },
        removeItem: (k: string) => {
          backing.delete(k);
        },
      },
    };
    mod = await import('../lib/gaffel-state');
  });

  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('criterion 1: save with a household id writes only namespaced keys, with no marker; the other household sees a fresh week', () => {
    const setup = mod.setup0();
    const saved = {
      ...mod.seedWeek(45, setup),
      days: ['ons', 'tor'],
      lock: { 3: 'dig' },
      checked: ['kartofler'],
    };
    mod.save(saved, 'A');
    expect(backing.get('gaffel-A-uge-45-v1')).toBe(JSON.stringify(saved));
    expect(JSON.parse(backing.get('gaffel-A-aktiv-uge')!)).toBe(45);
    expect(backing.has('gaffel-uge-45-v1')).toBe(false);
    expect(backing.has('gaffel-aktiv-uge')).toBe(false);
    expect(backing.has('gaffel-husstand-ejer')).toBe(false);

    expect(mod.loadActiveWeek(setup, 'A')).toEqual(saved);
    const forB = mod.loadActiveWeek(setup, 'B');
    expect(forB).toEqual(mod.seedWeek(45, setup));
    expect(forB.days).toEqual(['man', 'tir', 'tor', 'fre']);
    expect(forB.lock).toEqual({ 1: 'Nanna', 2: 'Nanna' });
    expect(forB.checked).toEqual(CHECKED0);
    expect(forB).not.toEqual(saved);
  });

  it("criterion 2: pre-#48 legacy data is never read by a namespaced household, in any order", () => {
    const setup = mod.setup0();
    const legacy = {
      ...mod.seedWeek(45, setup),
      days: ['ons', 'tor'],
      lock: { 3: 'dig' },
      checked: ['kartofler'],
    };
    backing.set('gaffel-uge-45-v1', JSON.stringify(legacy));
    backing.set('gaffel-aktiv-uge', JSON.stringify(45));
    const legacyBefore = backing.get('gaffel-uge-45-v1');

    /* Before household B saves anything, its active week is the fresh
       seed week 45 — not the legacy record or the legacy pointer. */
    expect(mod.loadActiveWeek(setup, 'B')).toEqual(mod.seedWeek(45, setup));

    const week46 = { ...mod.seedWeek(46, setup), days: ['tir'] };
    mod.save(week46, 'B');

    /* After B's first save, B still cannot read the legacy week 45, and
       its active week is the week it saved. */
    expect(mod.load(45, setup, 'B')).toEqual(mod.seedWeek(45, setup));
    expect(mod.loadActiveWeek(setup, 'B')).toEqual(week46);
    expect(backing.get('gaffel-uge-45-v1')).toBe(legacyBefore);
    expect(JSON.parse(backing.get('gaffel-aktiv-uge')!)).toBe(45);
    expect(backing.get('gaffel-B-uge-46-v1')).toBe(JSON.stringify(week46));
    expect(JSON.parse(backing.get('gaffel-B-aktiv-uge')!)).toBe(46);
    expect(backing.has('gaffel-husstand-ejer')).toBe(false);
  });

  it('criterion 3: own recipes are namespaced with a household id; without an id the legacy key is used', () => {
    const r = { id: 'e-48', name: 'Egen ret 48', custom: true } as unknown as Recipe;
    const rB = { id: 'e-48-b', name: 'Anden egen ret', custom: true } as unknown as Recipe;

    mod.saveOwn([r], 'A');
    expect(backing.get('gaffel-A-egne-reter')).toBe(JSON.stringify([r]));
    expect(backing.has('gaffel-egne-reter')).toBe(false);
    expect(mod.ownRecipes('B')).toEqual([]);
    expect(mod.ownRecipes('A')).toEqual([r]);
    expect(mod.ownRecipes()).toEqual([]);
    expect(mod.ownRecipes(null)).toEqual([]);

    mod.saveOwn([rB], 'B');
    expect(backing.get('gaffel-B-egne-reter')).toBe(JSON.stringify([rB]));
    expect(mod.ownRecipes('B')).toEqual([rB]);
    expect(mod.ownRecipes('A')).toEqual([r]);
    expect(mod.ownRecipes()).toEqual([]);
  });

  it('criterion 4: without a household id, save and saveOwn use the legacy keys exactly as before', () => {
    const setup = mod.setup0();
    const saved = {
      ...mod.seedWeek(45, setup),
      days: ['ons'],
      lock: { 2: 'dig' },
    };
    mod.save(saved, null);
    expect(backing.get('gaffel-uge-45-v1')).toBe(JSON.stringify(saved));
    expect(JSON.parse(backing.get('gaffel-aktiv-uge')!)).toBe(45);
    expect(mod.loadActiveWeek(setup, null)).toEqual(saved);
    expect(mod.loadActiveWeek(setup)).toEqual(saved);

    const r = { id: 'e-48-legacy', name: 'Egen ret legacy', custom: true } as unknown as Recipe;
    mod.saveOwn([r]);
    expect(backing.get('gaffel-egne-reter')).toBe(JSON.stringify([r]));
    expect(mod.ownRecipes()).toEqual([r]);
    expect(mod.ownRecipes(null)).toEqual([r]);
    expect(backing.has('gaffel-husstand-ejer')).toBe(false);
  });
});

describe('balanceOf', () => {
  it('counts the seed week recipes without NaN or undefined', () => {
    const balance = balanceOf(weekRecipes(seedWeek(45)));
    expect(balance.text).toBe('4 kød');
    expect(balance.text.length).toBeGreaterThan(0);
    expect(balance.text).not.toContain('NaN');
    expect(balance.text).not.toContain('undefined');
    expect(typeof balance.ok).toBe('boolean');
    expect(balance.koed + balance.fisk + balance.veg).toBe(4);
  });
});
