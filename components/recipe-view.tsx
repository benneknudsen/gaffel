// Recipe reading view (/opskrift/[id]): the client island that owns the
// recipe's local state and the render logic ported from
// design/reference/opskrift.html lines 55-378. Cook mode (?kok=1, issue #04)
// renders CookView after hydration, once the persisted setup/week and the
// allergen-filtered draft are loaded.
// The five states (idle/generating/ready/failed/noai) render the prototype's
// markup verbatim, including the ghost skeleton that keeps ready's height.
// Swap-adjusted totals are owned by paintPrice, exactly as in the prototype:
// React renders the base total and paintPrice writes only the three price
// nodes (#recTotal, #dockTotal, #recPer) after a swap or a re-render.

"use client";

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  CATS,
  CUISINES,
  DIFFS,
  PROTEINS,
  STORES,
  type Dish,
  type Recipe,
} from '@/lib/gaffel-data';
import {
  dayRecipe,
  fmt,
  loadActiveWeek,
  loadSetup,
  ownRecipes,
  recipeById,
  round2,
  type Setup,
  type WeekState,
} from '@/lib/gaffel-state';
import {
  allergenNoticeText,
  foundationIngredients,
  fmtQty,
  householdSize,
  ingredientStatus,
  ingredientSwaps,
  recipeDraft,
  recipePortionPrice,
  recipeTotalPrice,
  scaleQty,
  synthesizeDraft,
  weekContextStats,
  type DraftIngredient,
  type RecipeDraft,
} from '@/lib/gaffel-recipe';
import { IngredientSwapDialog } from '@/components/ui/ingredient-swap';
import { CookView } from '@/components/cook-view';

type RecipeViewState = 'idle' | 'generating' | 'ready' | 'failed' | 'noai';

const VALID_STATES: RecipeViewState[] = ['idle', 'generating', 'ready', 'failed', 'noai'];
const DAY_FULL: Record<string, string> = {
  man: 'mandag',
  tir: 'tirsdag',
  ons: 'onsdag',
  tor: 'torsdag',
  fre: 'fredag',
  lor: 'lørdag',
  son: 'søndag',
};
const LOAD_LINES = ['Læser aviser', 'Finder tilbud', 'Sætter retter', 'Regner kurven'];
const WRITE_STEPS = ['Læser din kurv', 'Tjekker ugens tilbud', 'Skriver trinene'];

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const ESC_MAP: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function esc(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ESC_MAP[c] || c);
}

function pad(n: number): string {
  return ('0' + n).slice(-2);
}

function resolveStateFor(forced: string, setup: Setup, draft: RecipeDraft | null): RecipeViewState {
  if (VALID_STATES.includes(forced as RecipeViewState)) return forced as RecipeViewState;
  if (setup.ai === 'Kør uden AI') return 'noai';
  return draft ? 'ready' : 'idle';
}

function draftFor(rec: Recipe | null, setup: Setup, own: Recipe[]): RecipeDraft | null {
  if (!rec) return null;
  return (
    recipeDraft(rec.id, { allergens: setup.allergens }) ||
    synthesizeDraft(rec.id, { allergens: setup.allergens, own })
  );
}

/* The day's picked recipe wins over the route id when a day is given. */
function recFor(dish: Dish | null, routeId: string, state: WeekState, ownList: Recipe[]): Recipe | null {
  return dish
    ? dayRecipe(state, dish, ownList) || recipeById(dish.def, ownList)
    : recipeById(routeId, ownList);
}

/* ───────── Loader: ported from G.loader (gaffel.js lines 1067-1173) ───────── */

interface LoaderHandle {
  el: HTMLDivElement;
  done: (cb: () => void) => LoaderHandle;
  hurry: () => void;
  cancel: () => void;
}

function runLoader(opts: { label?: string; steps?: string[]; lines?: string[]; ms?: number }): LoaderHandle {
  const RM = reducedMotion();
  const steps = (opts.steps || []).slice(0, 4);
  if (!steps.length) steps.push('Et øjeblik');
  const lines = (opts.lines && opts.lines.length ? opts.lines : LOAD_LINES).slice();
  const ms = Math.max(80, Number(opts.ms) || 700);
  const total = steps.length * ms;
  const timers: number[] = [];
  let finished = false;
  let stepsDone = false;
  let workDone = false;
  let callback: (() => void) | null = null;
  let removed = false;

  const MARK = ['g', 'a', 'f', 'f', 'e', 'l'];
  const markHtml = (): string =>
    MARK.map((ch, i) => `<span class="od-load__ch" style="--i:${i}">${ch}</span>`).join('') +
    `<span class="od-load__ch od-load__ch--dot" style="--i:${MARK.length}">.</span>`;

  const el = document.createElement('div');
  el.className = 'od-load';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-busy', 'true');
  el.style.setProperty('--od-total', total + 'ms');
  el.innerHTML =
    (opts.label ? `<p class="od-load__label label">${esc(opts.label)}</p>` : '') +
    '<div class="od-load__inner">' +
    `<div class="od-load__mark" aria-hidden="true">${markHtml()}</div>` +
    '<h2 class="od-load__line serif" tabindex="-1" aria-live="polite"><span></span></h2>' +
    '<div class="od-load__bar"><span></span></div>' +
    '<div class="od-load__slow" hidden><p>Det tager lidt længere tid end normalt.</p>' +
    '<button type="button" class="od-load__btn">Fortsæt alligevel</button></div>' +
    '</div>';

  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  document.body.appendChild(el);

  const lineWrap = el.querySelector('.od-load__line span');
  const lineText = el.querySelector('.od-load__line') as HTMLElement | null;
  const bar = el.querySelector('.od-load__bar > span') as HTMLElement | null;
  const slow = el.querySelector('.od-load__slow') as HTMLElement | null;
  const btn = el.querySelector('.od-load__btn') as HTMLElement | null;

  function setLine(txt: string, instant?: boolean) {
    if (!lineWrap) return;
    if (instant || RM) {
      lineWrap.textContent = txt;
      lineWrap.classList.remove('is-out');
      return;
    }
    lineWrap.classList.add('is-out');
    timers.push(
      window.setTimeout(() => {
        lineWrap.textContent = txt;
        lineWrap.classList.remove('is-out');
      }, 90),
    );
  }
  setLine(lines[0] || steps[0], true);

  steps.forEach((label, i) => {
    if (i > 0) {
      timers.push(
        window.setTimeout(() => {
          setLine(lines[i] || steps[i]);
        }, i * ms),
      );
    }
    timers.push(
      window.setTimeout(() => {
        if (i === steps.length - 1) {
          stepsDone = true;
          tryFinish();
        }
      }, (i + 1) * ms),
    );
  });

  function startBar() {
    if (bar) bar.style.transform = 'scaleX(1)';
  }
  if (RM) startBar();
  else {
    window.requestAnimationFrame(() => window.requestAnimationFrame(startBar));
    timers.push(window.setTimeout(startBar, 80));
  }

  if (slow) timers.push(window.setTimeout(() => { slow.hidden = false; }, 6000));
  const failsafe = window.setTimeout(() => { finishNow(); }, 10000);
  timers.push(failsafe);

  function finishNow() {
    if (finished) return;
    finished = true;
    timers.forEach((t) => window.clearTimeout(t));
    const cb = callback;
    callback = null;
    if (cb) {
      try {
        cb();
      } catch (err) {
        window.setTimeout(() => { throw err; }, 0);
      }
    }
    remove();
  }
  function remove() {
    if (removed) return;
    removed = true;
    document.body.style.overflow = prevOverflow;
    el.classList.add('is-out');
    window.setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, RM ? 0 : 240);
  }
  function tryFinish() {
    if (finished || !stepsDone || !workDone) return;
    finishNow();
  }
  function hurry() {
    stepsDone = true;
    finishNow();
  }
  function cancel() {
    if (finished) return;
    finished = true;
    timers.forEach((t) => window.clearTimeout(t));
    callback = null;
    remove();
  }

  if (btn) btn.addEventListener('click', hurry);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
    }
  });
  function guardEscape(e: KeyboardEvent) {
    if (removed) {
      document.removeEventListener('keydown', guardEscape);
      return;
    }
    if (e.key !== 'Escape') return;
    e.stopPropagation();
  }
  document.addEventListener('keydown', guardEscape);

  if (lineText) {
    try {
      lineText.focus({ preventScroll: true });
    } catch {
      lineText.focus();
    }
  }

  const handle: LoaderHandle = {
    el,
    done: (cb) => {
      callback = cb;
      workDone = true;
      tryFinish();
      return handle;
    },
    hurry,
    cancel,
  };
  return handle;
}

/* ───────── Small pieces ───────── */

function Bar({ w, h }: { w: number; h?: number }) {
  return <span className="skel" style={{ width: `${w}%`, ...(h ? { height: `${h}px` } : {}) }} />;
}

function IngIcon({ name }: { name: 'check' | 'dot' | 'missing' }) {
  return (
    <svg
      className="od-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name === 'check' ? (
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      ) : name === 'dot' ? (
        <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
      ) : (
        <circle cx="12" cy="12" r="7" strokeDasharray="3 3" />
      )}
    </svg>
  );
}

interface SwapEntry {
  label: string;
  delta: number;
}

interface ToastItem {
  id: number;
  msg: string;
  out: boolean;
}

export function RecipeView({
  routeId,
  dayParam,
  forcedState,
  dish,
  dayMatch,
  initialState,
  initialSetup,
  initialWrittenAt,
  cookMode,
}: {
  routeId: string;
  dayParam: string;
  forcedState: string;
  dish: Dish | null;
  dayMatch: boolean;
  initialState: WeekState;
  initialSetup: Setup;
  initialWrittenAt: string;
  cookMode: boolean;
}) {
  const [weekState, setWeekState] = useState<WeekState>(initialState);
  const [setup, setSetup] = useState<Setup>(initialSetup);
  const [own, setOwn] = useState<Recipe[]>([]);
  const [portions, setPortions] = useState<number>(() => householdSize(initialSetup));
  const [swaps, setSwaps] = useState<Record<number, SwapEntry>>({});
  const [listOnly, setListOnly] = useState(false);
  const [writtenAt, setWrittenAt] = useState<Date>(() => new Date(initialWrittenAt));
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [swapTarget, setSwapTarget] = useState<{ index: number; ing: DraftIngredient } | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [viewState, setViewState] = useState<RecipeViewState>(() => {
    const seedRec = recFor(dish, routeId, initialState, []);
    return resolveStateFor(
      forcedState,
      initialSetup,
      draftFor(seedRec, initialSetup, []),
    );
  });

  const totalRef = useRef<HTMLSpanElement>(null);
  const dockRef = useRef<HTMLSpanElement>(null);
  const perRef = useRef<HTMLParagraphElement>(null);
  const loaderRef = useRef<LoaderHandle | null>(null);
  const bootedRef = useRef(false);
  const toastIdRef = useRef(0);
  const pendingActRef = useRef<string | null>(null);
  const prevStoreRef = useRef<string>(initialState.store);
  const firstRecRef = useRef<Recipe | null>(null);

  /* Derived recipe/draft, mirroring reload(): the day's picked recipe wins
     over the route id when a day is given. */
  const rec: Recipe | null = recFor(dish, routeId, weekState, own);
  if (firstRecRef.current === null && rec !== null) firstRecRef.current = rec;
  const empty = !dayMatch || !rec;
  const draft: RecipeDraft | null = draftFor(rec, setup, own);
  const stats = weekContextStats(weekState, setup);
  const store = weekState.store;
  const baseServings = draft?.servings || rec?.servings || 4;
  const ghost = viewState === 'generating';

  function deltaOf(map: Record<number, SwapEntry>): number {
    return round2(Object.keys(map).reduce((s, k) => s + (Number(map[Number(k)].delta) || 0), 0));
  }
  function portionPrice(): number {
    return rec ? recipePortionPrice(rec, store) : 0;
  }
  function totalFor(map: Record<number, SwapEntry>): number {
    return rec ? recipeTotalPrice(rec, portions, deltaOf(map), store) : 0;
  }

  /* Only the three price nodes change on a swap (paintPrice in the prototype). */
  function paintPrice(map: Record<number, SwapEntry> = swaps) {
    if (!rec) return;
    const t = fmt(recipeTotalPrice(rec, portions, deltaOf(map), store));
    if (totalRef.current) totalRef.current.textContent = t;
    if (dockRef.current) dockRef.current.textContent = t;
    if (perRef.current) {
      perRef.current.textContent = fmt(recipePortionPrice(rec, store)) + ' kr pr. portion · grundpris';
    }
  }

  function toast(msg: string) {
    const id = ++toastIdRef.current;
    setToasts((t) => [...t, { id, msg, out: false }]);
    window.setTimeout(() => setToasts((t) => t.map((x) => (x.id === id ? { ...x, out: true } : x))), 3600);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600 + 240);
  }

  /* Hydrate persisted setup/week/recipe bank once (the prototype reads them
     synchronously at boot); the first render stays the deterministic seed. */
  useEffect(() => {
    const loadedSetup = loadSetup();
    const loadedOwn = ownRecipes();
    const loadedWeek = loadActiveWeek(loadedSetup);
    setSetup(loadedSetup);
    setOwn(loadedOwn);
    setWeekState(loadedWeek);
    setPortions(householdSize(loadedSetup));
    if (!VALID_STATES.includes(forcedState as RecipeViewState)) {
      const loadedRec = recFor(dish, routeId, loadedWeek, loadedOwn);
      setViewState(resolveStateFor(forcedState, loadedSetup, draftFor(loadedRec, loadedSetup, loadedOwn)));
    }
    setHydrated(true);
    // Mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Intro ready class for the empty state's fade rows (same flags as /). */
  useEffect(() => {
    document.documentElement.classList.add('js');
    let done = false;
    const ready = () => {
      if (done) return;
      done = true;
      document.documentElement.classList.add('is-ready');
    };
    const raf = window.requestAnimationFrame(() => window.requestAnimationFrame(ready));
    const timer = window.setTimeout(ready, 120);
    window.addEventListener('load', ready);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.removeEventListener('load', ready);
    };
  }, []);

  /* Generating boot: the simulated write runs once and lands in ready. */
  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    if (forcedState !== 'generating' || !firstRecRef.current) return;
    const L = runLoader({
      label: 'Opskriften skrives',
      steps: WRITE_STEPS,
      lines: WRITE_STEPS,
      ms: 700,
    });
    loaderRef.current = L;
    L.done(() => {
      setWrittenAt(new Date());
      setViewState('ready');
    });
  }, [forcedState]);

  useEffect(() => {
    return () => {
      if (loaderRef.current) loaderRef.current.cancel();
    };
  }, []);

  /* Body dock class, same mechanism as the prototype's render toggle. */
  useEffect(() => {
    document.body.classList.toggle('has-dock', viewState === 'ready' && !empty);
    return () => {
      document.body.classList.remove('has-dock');
    };
  }, [viewState, empty]);

  /* Store reaction (G.on in the prototype): a store change clears the swaps. */
  useEffect(() => {
    if (prevStoreRef.current !== store) {
      prevStoreRef.current = store;
      setSwaps({});
    }
  }, [store]);

  /* paintPrice owns the swap-adjusted total after every relevant render. */
  useEffect(() => {
    paintPrice();
    // paintPrice reads the current derived values; re-run when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swaps, portions, store, viewState, rec && rec.id, weekState.week]);

  /* Stepper focus follows the pressed button (prototype page click handler). */
  useEffect(() => {
    const act = pendingActRef.current;
    if (!act) return;
    pendingActRef.current = null;
    const el = document.querySelector(`[data-act="${act}"]`);
    if (el && !(el as HTMLButtonElement).disabled) {
      (el as HTMLElement).focus();
    } else {
      const other = document.querySelector(`[data-act="${act === 'more' ? 'less' : 'more'}"]`);
      if (other) (other as HTMLElement).focus();
    }
  }, [portions]);

  function writeRecipe(again?: boolean) {
    if (!rec) return;
    const label = dish ? dish.dayFull + ' · uge ' + weekState.week : 'uge ' + weekState.week;
    const L = runLoader({
      label,
      steps: WRITE_STEPS,
      lines: WRITE_STEPS,
      ms: 620,
    });
    loaderRef.current = L;
    L.done(() => {
      setWrittenAt(new Date());
      setSwaps({});
      setViewState('ready');
      if (again) toast('Ny version skrevet · ' + fmt(totalFor({})) + ' kr');
    });
  }

  function handlePortion(act: 'less' | 'more') {
    setPortions(Math.max(1, Math.min(8, portions + (act === 'more' ? 1 : -1))));
    pendingActRef.current = act;
  }

  function openSwap(i: number, ing: DraftIngredient) {
    if (!ing.key) return;
    setSwapTarget({ index: i, ing });
  }

  function applySwap(label: string, delta: number) {
    if (!swapTarget) return;
    const next = { ...swaps, [swapTarget.index]: { label, delta } };
    setSwaps(next);
    paintPrice(next);
  }

  /* ───────── copy helpers ───────── */
  const kidName = setup.kidName || 'barnet';
  function stamp(): string {
    const d = writtenAt;
    const mon = d.toLocaleDateString('da-DK', { month: 'short' }).replace('.', '');
    return d.getDate() + '. ' + mon + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  const provText =
    'Skrevet ' + stamp() + ' · ud fra din kurv' + (stats.offerCount ? ' og ' + stats.offerCount + ' tilbud' : '');
  const cookHref =
    '/opskrift/' +
    routeId +
    '?' +
    (dish ? 'dag=' + dish.key + '&kok=1' : dayParam ? 'dag=' + dayParam + '&kok=1' : 'kok=1');
  /* The prototype's viewUrl(): same path, dag preserved when a dish is
     found, kok removed. */
  const viewUrl =
    '/opskrift/' + routeId + (dish ? '?dag=' + dish.key : dayParam ? '?dag=' + dayParam : '');

  function showsTimes(): boolean {
    if (!(viewState === 'ready' || viewState === 'generating')) return false;
    if (!draft || !draft.steps) return false;
    return draft.steps.some((s) => Number(s.timerSec) > 0);
  }

  /* ───────── markup (prototype functions, word for word) ───────── */
  function heroHtml() {
    if (!rec) return null;
    const metaLine = [
      CATS[rec.cat],
      rec.minutes + ' min',
      PROTEINS[rec.protein],
      CUISINES[rec.cuisine],
      DIFFS[rec.difficulty],
    ]
      .filter((s): s is string => Boolean(s))
      .join(' · ');
    return (
      <header className="rec__head">
        <a className="link rec__back" href="/">
          <span aria-hidden="true">←</span> Ugeoverblik
        </a>
        <p className="rec__when">{(dish ? dish.dayFull + ' · ' : '') + 'uge ' + weekState.week}</p>
        <h1 className="rec__title">{rec.name}</h1>
        <p className="rec__meta label">{metaLine}</p>
        {viewState !== 'ready' && viewState !== 'generating' && rec.kid ? (
          <p className="rec__kidline">
            <span className="label">Til {kidName}</span>
            {rec.kid}
          </p>
        ) : null}
      </header>
    );
  }

  /* The provenance line exists in both states so the skeleton keeps ready's height. */
  function provHtml(isGhost: boolean) {
    return (
      <div className="rec__prov" aria-hidden={isGhost || undefined}>
        <p className={isGhost ? 'skeltext' : undefined}>{provText}</p>
        {isGhost ? (
          <span className="skel rec__regenghost" />
        ) : (
          <button type="button" className="link rec__regen" onClick={() => writeRecipe(true)}>
            Regenerér
          </button>
        )}
      </div>
    );
  }

  function portionsHtml(isGhost: boolean) {
    const line =
      'Skrevet til ' + baseServings + ' personer' + (portions !== baseServings ? ' · vises til ' + portions : '');
    return (
      <section className="rec__block" aria-labelledby="portLbl">
        <div className="rec__portions">
          <p className="label" id="portLbl">
            Portioner
          </p>
          {isGhost ? (
            <span className="skel" style={{ width: '120px', height: '44px' }} aria-hidden="true" />
          ) : (
            <div className="stepper" role="group" aria-label="Antal portioner">
              <button type="button" data-act="less" aria-label="Færre portioner" disabled={portions <= 1} onClick={() => handlePortion('less')}>
                −
              </button>
              <output id="portionNo" aria-live="polite">
                {portions}
              </output>
              <button type="button" data-act="more" aria-label="Flere portioner" disabled={portions >= 8} onClick={() => handlePortion('more')}>
                +
              </button>
            </div>
          )}
        </div>
        <p className={'mononote' + (isGhost ? ' skeltext' : '')}>{line}</p>
      </section>
    );
  }

  function ingListHtml(list: DraftIngredient[], isGhost: boolean, noSwap: boolean) {
    return (
      <ul className="ings" aria-label="Ingredienser">
        {list.map((ing, i) => {
          const st = ingredientStatus(ing, weekState);
          const label = swaps[i] ? swaps[i].label : ing.n;
          const q = scaleQty(ing.q, ing.u, portions, baseServings);
          const action = noSwap ? null : ing.key && !isGhost ? (
            <button type="button" className="ing__swap" onClick={() => openSwap(i, ing)}>
              Byt
            </button>
          ) : (
            <span className="ing__swap" aria-hidden="true" style={{ visibility: 'hidden', display: 'block' }} />
          );
          return (
            <li className="ing" data-i={i} key={i}>
              <span className="ing__q">{isGhost ? <Bar w={58} /> : fmtQty(q, ing.u)}</span>
              <span className="ing__n">{isGhost ? <Bar w={62} /> : label}</span>
              <span className="ing__state" data-state={st.code}>
                {isGhost ? (
                  <Bar w={74} />
                ) : (
                  <>
                    <IngIcon name={st.icon} />
                    {st.label}
                  </>
                )}
              </span>
              {action}
            </li>
          );
        })}
      </ul>
    );
  }

  function ingBlock(list: DraftIngredient[], isGhost: boolean) {
    return (
      <section className="rec__block" aria-labelledby="ingLbl">
        <div className="rec__blockhead">
          <p className="label" id="ingLbl">
            Ingredienser
          </p>
          <p className="mononote">{isGhost ? <Bar w={30} /> : portions + (portions === 1 ? ' person' : ' personer')}</p>
        </div>
        {ingListHtml(list, isGhost, false)}
      </section>
    );
  }

  function noticeHtml(isGhost: boolean) {
    if (!draft || !draft.removed || !draft.removed.length) return null;
    if (isGhost) {
      return (
        <div className="rec__notice" aria-hidden="true">
          <p className="label">
            <Bar w={24} />
          </p>
          <p>
            <Bar w={84} />
          </p>
        </div>
      );
    }
    return (
      <div className="rec__notice" data-tone="terra">
        <p className="label">Allergener</p>
        <p>{allergenNoticeText(draft.removed)}</p>
      </div>
    );
  }

  function kidBoxHtml(isGhost: boolean) {
    if (!rec || !rec.kid) return null;
    return (
      <div className="rec__kid">
        <p className="label">Til barnet</p>
        <p className={isGhost ? 'skeltext' : undefined}>{rec.kid}</p>
      </div>
    );
  }

  function actsHtml() {
    if (viewState === 'ready') {
      return (
        <div className="rec__acts">
          <a className="btn btn--terra" data-act="start" href={cookHref}>
            Start madlavning
          </a>
          <button type="button" className="btn btn--line" onClick={() => writeRecipe(true)}>
            Skriv en ny version
          </button>
        </div>
      );
    }
    if (viewState === 'idle') {
      return (
        <div className="rec__acts">
          <button type="button" className="btn btn--terra" onClick={() => writeRecipe()}>
            Skriv opskriften
          </button>
          <a className="btn btn--line" href="/uge/start">
            Retten er forkert — vælg en anden
          </a>
        </div>
      );
    }
    if (viewState === 'failed') {
      return (
        <div className="rec__acts">
          <button
            type="button"
            className="btn btn--terra"
            onClick={() => {
              setListOnly(false);
              writeRecipe();
            }}
          >
            Prøv igen
          </button>
          {listOnly ? null : (
            <button type="button" className="btn btn--line" onClick={() => setListOnly(true)}>
              Vis kun varelisten
            </button>
          )}
        </div>
      );
    }
    return null;
  }

  function ghostActs() {
    return (
      <div className="rec__acts" aria-hidden="true">
        <button type="button" className="btn btn--terra" data-act="start" disabled>
          <Bar w={34} />
        </button>
        <button type="button" className="btn btn--line" disabled>
          <Bar w={46} />
        </button>
      </div>
    );
  }

  function notesHtml(isGhost: boolean) {
    const rows = [
      (rec ? rec.minutes : 0) + ' min i alt' + (draft && draft.steps ? ' · ' + draft.steps.length + ' trin' : ''),
    ];
    if (showsTimes()) rows.push('Tiderne er vejledende');
    if (isGhost || viewState === 'ready') rows.push('Priser hos ' + (STORES[store].full || STORES[store].name));
    return (
      <div className="rec__notes">
        {rows.map((r, i) => (
          <p key={i} className={isGhost ? 'skeltext' : undefined}>
            {r}
          </p>
        ))}
      </div>
    );
  }

  function sideHtml(isGhost: boolean) {
    return (
      <aside className="rec__side" aria-label="Pris og handlinger">
        <div className="rec__price">
          <p className="label">
            {viewState === 'idle' ? 'Grundpris' : 'I alt'} · {portions}
            {portions === 1 ? ' person' : ' personer'}
          </p>
          <p className="price">
            {isGhost ? (
              <span className="skel" style={{ width: '70%', height: '1em' }} />
            ) : (
              <>
                <span className="num" id="recTotal" ref={totalRef}>
                  {fmt(totalFor({}))}
                </span>{' '}
                <small>KR</small>
              </>
            )}
          </p>
          <p className={'rec__perportion' + (isGhost ? ' skeltext' : '')} id="recPer" ref={perRef}>
            {fmt(portionPrice())} kr pr. portion · grundpris
          </p>
        </div>
        {isGhost ? ghostActs() : actsHtml()}
        {notesHtml(isGhost)}
      </aside>
    );
  }

  function dockHtml() {
    return (
      <div className="rec__dock">
        <p className="num">
          <span id="dockTotal" ref={dockRef}>
            {fmt(totalFor({}))}
          </span>{' '}
          kr
        </p>
        <a className="btn btn--terra" data-act="start" href={cookHref}>
          Start madlavning
        </a>
      </div>
    );
  }

  function emptyHtml() {
    const key = DAY_FULL[dayParam] || (dayParam && DAY_FULL[dayParam.slice(0, 3)]);
    const title = key ? 'Der er ingen ret på ' + key + ' endnu.' : 'Der er ingen ret på denne dag endnu.';
    return (
      <section className="phead intro" aria-labelledby="emptyT">
        <p className="label fade" style={cssVars({ '--i': 0 })}>
          Opskrift
        </p>
        <h1 className="phead__title" id="emptyT">
          {title}
        </h1>
        <p className="phead__lead fade" style={cssVars({ '--i': 2 })}>
          Vælg en ret til aftenen i ugestart, så skriver gaffel opskriften første gang, du åbner den.
        </p>
        <div className="od-cluster fade" style={cssVars({ '--i': 3, '--od-gap': '16px' })}>
          <a className="btn btn--ink" href="/uge/start">
            Vælg en ret
          </a>
          <a className="btn btn--line" href="/">
            Se ugen
          </a>
        </div>
      </section>
    );
  }

  let left: React.ReactNode = null;
  if (!empty && rec) {
    if (viewState === 'idle') {
      left = (
        <section className="rec__block">
          <p className="rec__lead">
            Opskriften er ikke skrevet endnu. Din Copilot skriver den ud fra det, du har hjemme, det der står på
            listen, og ugens tilbud.
          </p>
          <p className="rec__ctx">{stats.summary}</p>
        </section>
      );
    } else if (viewState === 'noai') {
      left = (
        <>
          <section className="rec__block">
            <p className="rec__lead">Din opsætning kører uden AI. Varelisten og priserne virker stadig.</p>
          </section>
          {ingBlock(foundationIngredients(rec), false)}
        </>
      );
    } else if (viewState === 'failed') {
      left = listOnly ? (
        <section className="rec__block">
          <div className="rec__blockhead">
            <p className="label">Vareliste</p>
            <p className="mononote">uden trin</p>
          </div>
          {ingListHtml(foundationIngredients(rec), false, true)}
        </section>
      ) : (
        <div className="rec__fail">
          <h2>Kunne ikke skrive opskriften lige nu.</h2>
          <p className="muted">Din kurv og dine priser er intakte. Prøv igen om et øjeblik.</p>
        </div>
      );
    } else {
      left = (
        <>
          {portionsHtml(ghost)}
          {draft ? ingBlock(draft.ingredients, ghost) : null}
          {noticeHtml(ghost)}
          {kidBoxHtml(ghost)}
        </>
      );
    }
  }

  return (
    <div id="page" className={empty ? undefined : 'rec'}>
      {empty ? (
        emptyHtml()
      ) : (
        <>
          {heroHtml()}
          {(viewState === 'ready' || ghost) && provHtml(ghost)}
          <div className={'rec__grid' + (ghost ? ' is-ghost' : '')} aria-busy={viewState === 'generating' ? true : undefined}>
            <div className="rec__left">{left}</div>
            {sideHtml(ghost)}
          </div>
          {viewState === 'ready' && dockHtml()}
        </>
      )}
      <IngredientSwapDialog
        open={swapTarget !== null}
        ingName={swapTarget ? swapTarget.ing.n : ''}
        alts={swapTarget ? ingredientSwaps(swapTarget.ing.key) : []}
        store={store}
        portions={portions}
        baseServings={baseServings}
        finalFocus={swapTarget ? `.ing[data-i="${swapTarget.index}"] .ing__swap` : undefined}
        onOpenChange={(next) => {
          if (!next) setSwapTarget(null);
        }}
        onApply={applySwap}
      />
      {cookMode && hydrated && rec && draft && draft.steps.length > 0 ? (
        <CookView
          rec={rec}
          draft={draft}
          kidName={kidName}
          minutes={rec.minutes}
          provenance={provText}
          viewUrl={viewUrl}
          weekState={weekState}
        />
      ) : null}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <p key={t.id} className={'toast' + (t.out ? ' is-out' : '')}>
            {t.msg}
          </p>
        ))}
      </div>
    </div>
  );
}
