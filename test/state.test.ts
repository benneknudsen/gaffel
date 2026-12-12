import { describe, expect, it } from 'vitest';
import { CHECKED0, DISHES } from '../lib/gaffel-data';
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
