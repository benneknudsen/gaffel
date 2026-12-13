// Week state, prices and plan logic ported from design/reference/assets/gaffel.js.
// Pure functions take the week state explicitly; storage helpers are the only browser-bound part.

import {
  CATS,
  CHECKED0,
  CUISINES,
  DISHES,
  FLYERS,
  ITEMS,
  METHOD,
  NEWS,
  OWN_KEY,
  PROTEINS,
  RECIPES,
  SEASON_ALL,
  STATUS,
  STORES,
  WEEKS,
  WEEK_NOS,
  round2,
  type Dish,
  type Item,
  type Recipe,
  type StoreKey,
} from './gaffel-data';

export { round2 };

export type WeekStatus = 'new' | 'draft' | 'locked';

/* A shopper-added basket line (the prototype's custom items). */
export interface ShopExtra {
  id: string;
  name: string;
  qty: string;
  dept: string;
  at?: string;
  use: number[];
  tag: string;
  custom: true;
  lidl?: number;
  rema?: number;
}

export interface WeekState {
  week: number;
  weekStatus: WeekStatus;
  days: string[];
  stores: string[];
  offers: Record<string, { live: boolean; day: string; count: number }>;
  store: StoreKey;
  pick: Record<number, number>;
  recipe: Record<string, string>;
  lock: Record<number, string>;
  kept: Record<number, boolean>;
  checked: string[];
  extra: ShopExtra[];
  news: string;
}

export interface Setup {
  adults: number;
  kids: number;
  kidName: string;
  filters: string[];
  zip: string;
  shops: string[];
  ai: string;
  weekStores: string[] | null;
  protein: string;
  avoid: string[];
  allergens: string[];
}

export interface BalanceBreak {
  text: string;
  note: string;
}

export interface BalanceNote {
  text: string;
  href?: string;
  label?: string;
}

export interface Balance {
  ok: boolean;
  koed: number;
  fisk: number;
  veg: number;
  sup: number;
  text: string;
  breaks: BalanceBreak[];
  notes: BalanceNote[];
  note: string;
}

export type PlanMode = 'foreslaa' | 'overrask' | 'avis';

/* ───────── Formatting ───────── */

export function fmt(n: number): string {
  return n.toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function diff(n: number): string {
  return (n < 0 ? '−' : '+') + fmt(Math.abs(n)) + ' kr';
}

export const intFmt = (n: number): string => String(Math.round(n));

/* ───────── Storage (localStorage when available, memory otherwise) ───────── */

const mem = new Map<string, string>();

/* Household-scoped keys (#48): with a household id every key is
   namespaced `gaffel-<householdId>-...`; without one the legacy keys
   are used exactly as before. Callers that know there is more than one
   household always pass the id (for reads and writes alike), so
   pre-#48 legacy data — which cannot be attributed to any household —
   is never read back by a namespaced household, in any order. */
function storageKey(base: string, householdId?: string | null): string {
  if (!householdId) return base;
  const rest = base.startsWith('gaffel-') ? base.slice('gaffel-'.length) : base;
  return 'gaffel-' + householdId + '-' + rest;
}

function readKey<T>(key: string): T | null {
  let raw: string | null = null;
  try {
    raw = typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    raw = null;
  }
  if (raw == null) raw = mem.get(key) ?? null;
  if (raw == null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeKey(key: string, val: unknown): void {
  const raw = JSON.stringify(val);
  mem.set(key, raw);
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, raw);
  } catch {
    /* in-memory only */
  }
}

function dropKey(key: string): void {
  mem.delete(key);
  try {
    if (typeof window !== 'undefined') window.localStorage.removeItem(key);
  } catch {
    /* nothing stored */
  }
}

/**
 * Raw snapshot of `gaffel-*` keys in localStorage (issue #22 import),
 * following the same scoping rule as storageKey (#48): with a household
 * id, only that household's `gaffel-<householdId>-...` keys are returned,
 * with the namespace stripped back to plain `gaffel-...` names so the
 * import parser sees exactly the key names it already understands —
 * legacy (non-namespaced) keys are never included. Without an id, the
 * legacy keys are returned as before (every non-namespaced `gaffel-*`
 * key); namespaced keys belonging to a household are not included, so
 * there is no cross-reading in either case. Returns an empty object when
 * storage is unavailable or inaccessible (no window, blocked storage) —
 * callers must not guess beyond that.
 */
export function browserSnapshot(householdId?: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    if (typeof window === 'undefined') return out;
    const storage = window.localStorage;
    const nsPrefix = householdId ? 'gaffel-' + householdId + '-' : null;
    /* Namespaced household-scoped shapes (week records, the active-week
       pointer, own recipes and setup — see storageKey/keyOf above): these
       belong to some household and are never legacy data. */
    const namespacedScoped = /^gaffel-.+-(?:uge-(?:\d{4}-)?\d{1,2}-v1|aktiv-uge|egne-reter|setup-v1)$/;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || !key.startsWith('gaffel-')) continue;
      const value = storage.getItem(key);
      if (value == null) continue;
      if (nsPrefix) {
        if (key.startsWith(nsPrefix)) out['gaffel-' + key.slice(nsPrefix.length)] = value;
        continue;
      }
      if (namespacedScoped.test(key)) continue;
      out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

/* ───────── Setup ───────── */

const SETUP_KEY = 'gaffel-setup-v1';
const CUR_KEY = 'gaffel-aktiv-uge';

export function setup0(): Setup {
  return {
    adults: 2,
    kids: 1,
    kidName: 'Sommer',
    filters: ['Mild krydring', 'Børnevenlige stykker'],
    zip: '8600',
    shops: ['Lidl Silkeborg', 'REMA 1000', 'Netto Borgergade'],
    ai: 'Gemini Flash',
    weekStores: null,
    protein: 'ingen præference',
    avoid: [],
    allergens: [],
  };
}

export function loadSetup(): Setup {
  const base = setup0();
  const s = readKey<Partial<Setup>>(SETUP_KEY);
  if (s && typeof s === 'object') {
    (Object.keys(base) as Array<keyof Setup>).forEach((k) => {
      if (s[k] != null) (base as unknown as Record<string, unknown>)[k] = s[k];
    });
  }
  return base;
}

export function saveSetup(patch: Partial<Setup>, current?: Setup): Setup {
  const next: Setup = { ...(current ?? loadSetup()), ...patch };
  writeKey(SETUP_KEY, next);
  return next;
}

export function household(setup: Setup): string {
  let t = setup.adults + (setup.adults === 1 ? ' voksen' : ' voksne');
  if (setup.kids === 1 && setup.kidName) t += ' + ' + setup.kidName;
  else if (setup.kids) t += ' + ' + setup.kids + (setup.kids === 1 ? ' barn' : ' børn');
  return t;
}

export function defaultStores(setup: Setup): string[] {
  if (setup.weekStores && setup.weekStores.length) return setup.weekStores.slice();
  const keys = Object.keys(FLYERS).filter((k) => setup.shops.indexOf(FLYERS[k].name) !== -1);
  return keys.length ? keys : Object.keys(FLYERS);
}

/* ───────── Week state, one record per week ───────── */

function keyOf(week: number, householdId?: string | null): string {
  return storageKey('gaffel-uge-' + week + '-v1', householdId);
}

function offersFor(): WeekState['offers'] {
  const o: WeekState['offers'] = {};
  Object.keys(FLYERS).forEach((k) => {
    o[k] = { live: FLYERS[k].live, day: FLYERS[k].day || '', count: FLYERS[k].count };
  });
  return o;
}

/* A fresh week is empty: nothing picked up from a flyer, nothing locked. */
export function fresh(week: number, setup: Setup = setup0()): WeekState {
  return {
    week,
    weekStatus: 'new',
    days: ['man', 'tir', 'tor', 'fre'],
    stores: defaultStores(setup),
    offers: offersFor(),
    store: 'lidl',
    pick: { 1: 0, 2: 0, 3: 0, 4: 0 },
    recipe: {},
    lock: {},
    kept: {},
    checked: [],
    extra: [],
    news: '',
  };
}

/* Week 45 is the running demo week: draft, two dishes locked by Nanna. */
export function seedWeek(week: number, setup: Setup = setup0()): WeekState {
  const s = fresh(week, setup);
  if (week === 45) {
    s.weekStatus = 'draft';
    s.lock = { 1: 'Nanna', 2: 'Nanna' };
    s.checked = CHECKED0.slice();
    s.news = 'pending';
  }
  return s;
}

export function load(week: number, setup: Setup = setup0(), householdId?: string | null): WeekState {
  const f = fresh(week, setup);
  const saved = readKey<WeekState>(keyOf(week, householdId));
  if (saved && saved.pick && saved.lock && STORES[saved.store] && STATUS[saved.weekStatus]) {
    (Object.keys(f) as Array<keyof WeekState>).forEach((k) => {
      if (saved[k] != null) (f as unknown as Record<string, unknown>)[k] = saved[k];
    });
    f.week = week;
    return f;
  }
  return seedWeek(week, setup);
}

/* The active week as stored, falling back to the seed demo week 45. With a
   household id both the active-week pointer and the week record are that
   household's scoped keys (#48); without one, the legacy keys as before. */
export function loadActiveWeek(setup: Setup = setup0(), householdId?: string | null): WeekState {
  const cur = Number(readKey<number>(storageKey(CUR_KEY, householdId)));
  const week = WEEKS[cur] ? cur : WEEK_NOS[0];
  return load(week, setup, householdId);
}

export function save(state: WeekState, householdId?: string | null): void {
  writeKey(storageKey('gaffel-uge-' + state.week + '-v1', householdId), state);
  writeKey(storageKey(CUR_KEY, householdId), state.week);
}

export function isNew(state: WeekState): boolean {
  return state.weekStatus === 'new';
}

export function weekStatusOf(n: number, current: WeekState, setup: Setup = setup0()): string {
  return n === current.week ? current.weekStatus : load(n, setup).weekStatus;
}

/* ───────── Prices ───────── */

export function dish(id: number): Dish {
  return DISHES[id - 1];
}

export function opt(state: WeekState, d: Dish): Dish['opts'][number] {
  return d.opts[state.pick[d.id] || 0];
}

export function itemById(id: string | null | undefined): Item | null {
  if (!id) return null;
  for (const it of ITEMS) if (it.id === id) return it;
  return null;
}

function newsOn(state: WeekState): boolean {
  return state.news === 'done';
}

function remaOf(state: WeekState, it: Item): number {
  return round2(it.rema - (newsOn(state) && NEWS.drops[it.id] ? NEWS.drops[it.id] : 0));
}

export function itemPrice(state: WeekState, it: Item, store: StoreKey): number {
  if (it.custom) return 0;
  if (store === 'kombi') return Math.min(it.lidl, remaOf(state, it));
  return store === 'rema' ? remaOf(state, it) : it.lidl;
}

export function dishDrop(state: WeekState, d: Dish, store: StoreKey): number {
  if (!newsOn(state) || store === 'lidl') return 0;
  return round2(
    ITEMS.reduce((sum, it) => {
      if (!NEWS.drops[it.id] || it.use.length !== 1 || it.use[0] !== d.id) return sum;
      return sum + (store === 'rema' ? it.rema - remaOf(state, it) : Math.min(it.lidl, it.rema) - Math.min(it.lidl, remaOf(state, it)));
    }, 0),
  );
}

export function priceOf(state: WeekState, d: Dish, store: StoreKey, k?: number, own: Recipe[] = []): number {
  const rid = state.recipe && state.recipe[d.key];
  if (rid) {
    const r = recipeById(rid, own);
    if (r) return round2(r.base[store]);
  }
  const o = d.opts[k == null ? state.pick[d.id] || 0 : k];
  return round2(d.base[store] + (store === 'rema' ? o.d[1] : o.d[0]) - dishDrop(state, d, store));
}

export function total(state: WeekState, store: StoreKey, own: Recipe[] = []): number {
  return round2(DISHES.reduce((s, d) => s + priceOf(state, d, store, undefined, own), 0));
}

/* Saving is always measured against REMA 1000, so it is zero when REMA is the chosen store. */
export function saving(state: WeekState, own: Recipe[] = []): number {
  return state.store === 'rema' ? 0 : round2(total(state, 'rema', own) - total(state, state.store, own));
}

export function savingLabel(state: WeekState): string {
  return state.store === 'rema' ? 'Du handler i REMA 1000' : 'Sparing mod REMA 1000';
}

export function savingNote(state: WeekState): string {
  return state.store === 'rema' ? 'REMA 1000 er valgt' : state.store === 'kombi' ? 'ved at dele kurven' : 'ved at handle i Lidl';
}

export function lockedCount(state: WeekState): number {
  return DISHES.filter((d) => !!state.lock[d.id]).length;
}

export function priceAttrs(state: WeekState, d: Dish, own: Recipe[] = []): Record<string, string> {
  return {
    'data-key': 'd' + d.id,
    'data-price-lidl': String(priceOf(state, d, 'lidl', undefined, own)),
    'data-price-rema': String(priceOf(state, d, 'rema', undefined, own)),
    'data-price-kombi': String(priceOf(state, d, 'kombi', undefined, own)),
  };
}

export function status(state: WeekState, d: Dish): { tone: string; text: string } {
  const who = state.lock[d.id];
  if (who) return { tone: 'sage', text: 'Låst af ' + who };
  if (d.offerFrom && d.offerFrom > WEEKS[state.week].today) return { tone: 'ochre', text: d.offerText || '' };
  return { tone: '', text: 'Åben' };
}

/* ───────── Recipe bank lookups ───────── */

export function ownRecipes(householdId?: string | null): Recipe[] {
  const a = readKey<Recipe[]>(storageKey(OWN_KEY, householdId));
  return Array.isArray(a) ? a.filter((r) => r && r.id && r.custom) : [];
}

export function saveOwn(list: Recipe[], householdId?: string | null): void {
  writeKey(storageKey(OWN_KEY, householdId), list);
}

export function deleteOwn(id: string, householdId?: string | null): Recipe[] {
  const next = ownRecipes(householdId).filter((r) => r.id !== id);
  saveOwn(next, householdId);
  return next;
}

export function allRecipes(own: Recipe[] = []): Recipe[] {
  return RECIPES.concat(own);
}

export function recipeById(id: string | null | undefined, own: Recipe[] = []): Recipe | null {
  if (!id) return null;
  for (const r of own) if (r.id === id) return r;
  for (const r of RECIPES) if (r.id === id) return r;
  return null;
}

export function isVeg(r: Recipe | null | undefined): boolean {
  return !!r && (r.protein === 'ingen' || r.protein === 'bønner' || r.protein === 'æg');
}

export function dayRecipe(state: WeekState, d: Dish, own: Recipe[] = []): Recipe | null {
  return recipeById(state.recipe && state.recipe[d.key], own) || recipeById(d.def, own);
}

export function dayName(state: WeekState, d: Dish, own: Recipe[] = []): string {
  const r = recipeById(state.recipe && state.recipe[d.key], own);
  return r ? r.name : opt(state, d).name;
}

export function weekRecipes(state: WeekState, own: Recipe[] = []): Array<Recipe | null> {
  return DISHES.map((d) => dayRecipe(state, d, own));
}

/* An offer only counts while a flyer the week reads is live. */
export function flyersLive(state: WeekState): boolean {
  return Object.keys(state.offers || {}).some((k) => state.stores.indexOf(k) !== -1 && state.offers[k] && state.offers[k].live);
}

export function offerMatches(state: WeekState, r: Recipe | null | undefined): Item[] {
  if (!r || !r.offers || !r.offers.length || !flyersLive(state)) return [];
  return r.offers
    .map((id) => itemById(id))
    .filter((it): it is Item => !!it && (it.tag === 'AVISTILBUD' || it.tag === 'PRISBOG'));
}

export function saveOf(state: WeekState, r: Recipe | null | undefined): number {
  return round2(offerMatches(state, r).reduce((sum, it) => sum + Math.abs(it.lidl - it.rema), 0));
}

export function kidFriendly(r: Recipe): boolean {
  return r.difficulty !== 'svær' && r.minutes <= 45;
}

/* ───────── Balance ───────── */

export const MAX_PROTEIN = 2;
export const MAX_CAT = 2;
export const MAX_CUISINE = 2;
export const MAX_SUPPE = 1;

export function balanceOf(list: Array<Recipe | null | undefined>): Balance {
  const rows = (list || []).filter(Boolean) as Recipe[];
  const p: Record<string, number> = {};
  const c: Record<string, number> = {};
  const cu: Record<string, number> = {};
  let veg = 0;
  let koed = 0;
  let fisk = 0;
  let sup = 0;
  const methodRun: string[] = [];
  rows.forEach((r) => {
    if (isVeg(r)) veg++;
    else if (r.protein === 'fisk') fisk++;
    else koed++;
    p[r.protein] = (p[r.protein] || 0) + 1;
    c[r.cat] = (c[r.cat] || 0) + 1;
    cu[r.cuisine] = (cu[r.cuisine] || 0) + 1;
    if (r.cat === 'suppe') sup++;
    methodRun.push(METHOD[r.cat] || 'pande');
  });
  const breaks: BalanceBreak[] = [];
  const notes: BalanceNote[] = [];
  if (sup > MAX_SUPPE) breaks.push({ text: sup + ' supper i ugen', note: 'Højst én suppe om ugen holder variationen.' });
  Object.keys(p).forEach((k) => {
    if (p[k] > MAX_PROTEIN) breaks.push({ text: p[k] + ' retter med ' + (PROTEINS[k] || k).toLowerCase(), note: 'Højst to retter med samme protein.' });
  });
  Object.keys(c).forEach((k) => {
    if (c[k] > MAX_CAT) breaks.push({ text: c[k] + ' retter i ' + (CATS[k] || k).toLowerCase(), note: 'Højst to retter fra samme kategori.' });
  });
  Object.keys(cu).forEach((k) => {
    if (cu[k] > MAX_CUISINE)
      breaks.push({ text: cu[k] + ' retter fra ' + (CUISINES[k] || k).toLowerCase(), note: 'Højst to retter fra samme køkken.' });
  });
  if (veg < 1) notes.push({ text: 'Ingen vegetarret endnu' });
  for (let i = 2; i < methodRun.length; i++) {
    if (methodRun[i] === methodRun[i - 1] && methodRun[i] === methodRun[i - 2] && methodRun[i] !== 'kold') {
      breaks.push({
        text: '3 retter i træk på ' + (methodRun[i] === 'ovn' ? 'ovn' : 'gryde'),
        note: 'Varier metode: højst to ovn- eller gryderetter i træk.',
      });
      break;
    }
  }
  const parts: string[] = [];
  if (koed) parts.push(koed + ' kød');
  if (fisk) parts.push(fisk + ' fisk');
  if (veg) parts.push(veg + ' vegetar');
  return {
    ok: breaks.length === 0,
    koed,
    fisk,
    veg,
    sup,
    text: parts.join(' · ') || 'Ingen retter endnu',
    breaks,
    notes,
    note: breaks.length ? breaks[0].note : 'Ugen dækker kød, fisk og grønt.',
  };
}

export function fitScore(state: WeekState, r: Recipe, own: Recipe[] = []): number {
  const cur = balanceOf(weekRecipes(state, own));
  let score = 0;
  if (isVeg(r) && cur.veg < 1) score += 2;
  let used = 0;
  weekRecipes(state, own).forEach((x) => {
    if (x && x.cat === r.cat) used++;
  });
  if (used === 0) score += 1;
  if (r.cat === 'suppe' && cur.sup >= MAX_SUPPE) score -= 2;
  return score;
}

/* Swap list: one suggestion per category, sorted on saveOf desc then name da-DK, at most four. */
export function altsFor(state: WeekState, d: Dish, own: Recipe[] = []): Array<{ recipe: Recipe; delta: number; save: number }> {
  const now = priceOf(state, d, state.store, undefined, own);
  const cur = dayRecipe(state, d, own);
  const pool = allRecipes(own).filter((r) => r.id !== (cur && cur.id));
  pool.sort((a, b) => {
    const sa = saveOf(state, a);
    const sb = saveOf(state, b);
    if (sb !== sa) return sb - sa;
    return a.name.localeCompare(b.name, 'da-DK');
  });
  const out: Recipe[] = [];
  const seen: Record<string, number> = {};
  pool.forEach((r) => {
    if (out.length >= 4 || seen[r.cat]) return;
    seen[r.cat] = 1;
    out.push(r);
  });
  pool.forEach((r) => {
    if (out.length < 4 && out.indexOf(r) === -1) out.push(r);
  });
  return out.slice(0, 4).map((r) => ({ recipe: r, delta: round2(r.base[state.store] - now), save: saveOf(state, r) }));
}

export function chooseRecipe(state: WeekState, d: Dish, id: string, own: Recipe[] = []): WeekState | null {
  const r = recipeById(id, own);
  if (!r) return null;
  const recipe = { ...state.recipe };
  if (id === d.def) delete recipe[d.key];
  else recipe[d.key] = id;
  return { ...state, recipe };
}

export function resetRecipe(state: WeekState, d: Dish): WeekState {
  const recipe = { ...state.recipe };
  delete recipe[d.key];
  return { ...state, recipe };
}

/* One guard for every "put this recipe on that day" call: a locked day is never overwritten. */
export function setDayRecipe(
  state: WeekState,
  d: Dish | null | undefined,
  id: string,
  own: Recipe[] = [],
): { ok: boolean; state?: WeekState; recipe?: Recipe; lockedBy?: string; day?: Dish } {
  if (!d) return { ok: false };
  const who = state.lock[d.id];
  if (who) return { ok: false, lockedBy: who, day: d };
  const r = recipeById(id, own);
  if (!r) return { ok: false };
  const next = chooseRecipe(state, d, id, own);
  return next ? { ok: true, state: next, recipe: r } : { ok: false };
}

export function lockedNote(d: Dish, who: string): string {
  return d.dayFull + ' er låst af ' + who + ' — lås op på ugeoversigten først.';
}

function norm(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .replace(/å/g, 'aa')
    .replace(/[^a-z0-9 ]+/g, ' ');
}

export function searchRecipes(state: WeekState, q: string, chip: string | undefined, setup: Setup, own: Recipe[] = []): Recipe[] {
  let list = allRecipes(own);
  const nq = norm(q).trim();
  if (chip && chip !== 'alle') {
    if (chip === 'under30') list = list.filter((r) => r.minutes < 30);
    else if (chip === 'boernevenlig') list = list.filter(kidFriendly);
    else list = list.filter((r) => r.cat === chip);
  }
  if (nq) {
    const words = nq.split(/\s+/);
    list = list.filter((r) => {
      const hay = norm(r.name + ' ' + r.cat + ' ' + r.protein + ' ' + r.cuisine + ' ' + r.kid);
      return words.every((w) => hay.indexOf(w) !== -1);
    });
  }
  return list.sort((a, b) => {
    const sa = saveOf(state, a);
    const sb = saveOf(state, b);
    if (sb !== sa) return sb - sa;
    const fa = fitScore(state, b, own);
    const fb = fitScore(state, a, own);
    if (fa !== fb) return fa - fb;
    return a.name.localeCompare(b.name, 'da-DK');
  });
}

export function prefBonus(r: Recipe, setup: Setup): number {
  const pref = setup.protein || 'ingen præference';
  if (pref === 'mere vegetar' && isVeg(r)) return 3;
  if (pref === 'mere fisk' && r.protein === 'fisk') return 3;
  if (pref === 'kun kød' && !isVeg(r)) return 1;
  return 0;
}

export function avoided(r: Recipe, setup: Setup): boolean {
  return (setup.avoid || []).some((a) => a === r.cat || a === r.protein);
}

/* Generator: honour the balance rules, weight flyer matches highest, keep the week varied. */
export function buildPlan(state: WeekState, mode: PlanMode, setup: Setup, own: Recipe[] = []): string[] | null {
  let pool = allRecipes(own).filter((r) => !avoided(r, setup));
  if (setup.protein === 'kun kød') pool = pool.filter((r) => !isVeg(r));
  if (mode === 'avis') pool = pool.filter((r) => offerMatches(state, r).length > 0);
  if (pool.length < 4) return null;
  const counts = { p: {} as Record<string, number>, c: {} as Record<string, number>, cu: {} as Record<string, number>, veg: 0, sup: 0 };
  const used: Record<string, number> = {};
  const ids: string[] = [];
  const fits = (r: Recipe): boolean => {
    if (counts.sup + (r.cat === 'suppe' ? 1 : 0) > MAX_SUPPE) return false;
    if ((counts.p[r.protein] || 0) >= MAX_PROTEIN) return false;
    if ((counts.c[r.cat] || 0) >= MAX_CAT) return false;
    if ((counts.cu[r.cuisine] || 0) >= MAX_CUISINE) return false;
    return true;
  };
  const take = (r: Recipe): void => {
    counts.p[r.protein] = (counts.p[r.protein] || 0) + 1;
    counts.c[r.cat] = (counts.c[r.cat] || 0) + 1;
    counts.cu[r.cuisine] = (counts.cu[r.cuisine] || 0) + 1;
    if (r.cat === 'suppe') counts.sup++;
    if (isVeg(r)) counts.veg++;
    used[r.id] = 1;
    ids.push(r.id);
  };
  for (let slot = 0; slot < DISHES.length; slot++) {
    const needVeg = slot === DISHES.length - 1 && counts.veg === 0 && setup.protein !== 'kun kød';
    let cand = pool.filter((r) => !used[r.id] && fits(r) && (!needVeg || isVeg(r)));
    if (!cand.length) cand = pool.filter((r) => !used[r.id] && (!needVeg || isVeg(r)));
    if (!cand.length) break;
    cand.sort((a, b) => {
      const sa = saveOf(state, a) * 10 + prefBonus(a, setup) + (mode === 'overrask' ? Math.random() * 6 : 0);
      const sb = saveOf(state, b) * 10 + prefBonus(b, setup) + (mode === 'overrask' ? Math.random() * 6 : 0);
      if (sb !== sa) return sb - sa;
      return a.name.localeCompare(b.name, 'da-DK');
    });
    take(cand[0]);
  }
  return ids;
}

export function applyPlan(state: WeekState, ids: string[]): WeekState {
  const recipe = { ...state.recipe };
  const kept = { ...state.kept };
  DISHES.forEach((d, i) => {
    if (!ids[i]) return;
    if (ids[i] === d.def) delete recipe[d.key];
    else recipe[d.key] = ids[i];
    kept[d.id] = false;
  });
  return { ...state, recipe, kept, weekStatus: state.weekStatus === 'new' ? 'draft' : state.weekStatus };
}

export function planStats(state: WeekState, ids: string[], own: Recipe[] = []): { offers: number; total: number } {
  let offers = 0;
  (ids || []).forEach((id) => {
    const r = recipeById(id, own);
    if (r && offerMatches(state, r).length) offers++;
  });
  return { offers, total: total(state, state.store, own) };
}

/* ───────── State transitions ───────── */

/* Store switch semantics: no change in a new week, for the same store, or for an unknown store. */
export function setStore(state: WeekState, store: string): WeekState | null {
  if (!STORES[store as StoreKey] || store === state.store || isNew(state)) return null;
  return { ...state, store: store as StoreKey };
}

/* The lock is client-only until #26: it lives solely in the browser-scoped
   WeekState.lock above, so with the whole week state household-scoped it
   can no longer leak between households — but weeks.status /
   week_items.locked_by on the server are not written by toggleLock or
   lockWeek yet, and no server-side guard may rely on this lock. */
export function toggleLock(state: WeekState, id: number): WeekState {
  const lock = { ...state.lock };
  if (lock[id]) delete lock[id];
  else lock[id] = 'dig';
  const weekStatus: WeekStatus = !lock[id] && state.weekStatus === 'locked' ? 'draft' : state.weekStatus;
  return { ...state, lock, weekStatus };
}

export function lockWeek(state: WeekState): WeekState | null {
  if (isNew(state)) return null;
  const lock = { ...state.lock };
  DISHES.forEach((d) => {
    if (!lock[d.id]) lock[d.id] = 'dig';
  });
  return { ...state, lock, weekStatus: 'locked' };
}

export function startWeek(
  state: WeekState,
  o: { days?: string[]; stores?: string[]; remember?: boolean },
  setup: Setup,
): { state: WeekState; setup: Setup } {
  let nextSetup = setup;
  const draft: WeekState = { ...state };
  if (o.days && o.days.length) draft.days = o.days.slice();
  if (o.stores && o.stores.length) draft.stores = o.stores.slice();
  if (draft.weekStatus === 'new') {
    draft.weekStatus = 'draft';
    draft.lock = {};
    draft.kept = {};
  }
  if (draft.stores.indexOf('lidl') === -1 && draft.stores.indexOf('rema') !== -1) draft.store = 'rema';
  else if (draft.stores.indexOf('rema') === -1) draft.store = 'lidl';
  if (o.remember) nextSetup = saveSetup({ weekStores: draft.stores.slice() }, setup);
  return { state: draft, setup: nextSetup };
}

export function quickStart(
  state: WeekState,
  setup: Setup,
): { state: WeekState; setup: Setup; stores: string[] } | null {
  if (!isNew(state)) return null;
  let prev = WEEKS[state.week - 1] ? load(state.week - 1, setup).stores : defaultStores(setup);
  if (prev.indexOf('lidl') === -1 && prev.indexOf('rema') === -1) prev = Object.keys(FLYERS);
  const started = startWeek(state, { stores: prev }, setup);
  return { ...started, stores: prev };
}

export function resetWeeks(householdId?: string | null): void {
  WEEK_NOS.forEach((n) => dropKey(keyOf(n, householdId)));
  dropKey(storageKey(CUR_KEY, householdId));
  dropKey(storageKey(OWN_KEY, householdId));
  dropKey(storageKey(SETUP_KEY, householdId));
}

export { SEASON_ALL };
