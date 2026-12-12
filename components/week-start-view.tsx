// Week start island (/uge/start): owns the four-step flow ported 1:1 from
// design/reference/ugestart.html (inline script lines 141-448). First render
// is the deterministic seed week (46, new) handed in by the server component;
// persisted state hydrates on mount and opens on the first unstarted week.
// Step 03's flyer reading is a simulated status list — no network calls;
// the simulated/demo reading is marked as such in the UI (#20).

"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  CATS,
  DAYS,
  DISHES,
  FLYERS,
  STATUS,
  STORES,
  WEEKS,
  WEEK_NOS,
  round2,
  type Dish,
  type Recipe,
} from '@/lib/gaffel-data';
import {
  altsFor,
  applyPlan,
  balanceOf,
  buildPlan,
  chooseRecipe,
  dayName,
  dayRecipe,
  diff,
  fmt,
  household,
  isNew,
  load,
  loadActiveWeek,
  loadSetup,
  lockWeek,
  ownRecipes,
  planStats,
  priceAttrs,
  priceOf,
  recipeById,
  save,
  saveOf,
  saving,
  startWeek,
  total,
  weekRecipes,
  type PlanMode,
  type Setup,
  type WeekState,
} from '@/lib/gaffel-state';
import {
  MATCH,
  balanceHtmlFor,
  dayNoteVisible,
  flyerStatus,
  genToastFor,
  readSummaryFor,
  sigFor,
  summariesFor,
  validateStep,
  validateZip,
} from '@/lib/gaffel-weekflow';
import { RecipeFormDialog } from '@/components/ui/recipe-form';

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

function shortName(n: string): string {
  return n.split(' med ')[0];
}

/* New weeks start from the live shops (both live flyers); a started week's
   persisted shop choice is kept as saved. */
function selForWeek(w: WeekState): string[] {
  if (w.weekStatus === 'new') return w.stores.filter((k) => w.offers[k] && w.offers[k].live);
  return w.stores.slice();
}

/* ───────── Loader: ported from G.loader (gaffel.js lines 1067-1173), same
   port as components/recipe-view.tsx. ───────── */

interface LoaderHandle {
  el: HTMLDivElement;
  done: (cb: () => void) => LoaderHandle;
  hurry: () => void;
  cancel: () => void;
}

const LOAD_LINES = ['Læser aviser', 'Finder tilbud', 'Sætter retter', 'Regner kurven'];

function runLoader(opts: { label?: string; steps?: string[]; lines?: string[]; ms?: number }): LoaderHandle {
  const RM = reducedMotion();
  const steps = (opts.steps || []).slice(0, 4);
  if (!steps.length) steps.push('Et øjeblik');
  const lines = (opts.lines && opts.lines.length ? opts.lines : LOAD_LINES).slice();
  const ms = Math.max(80, Number(opts.ms) || 700);
  const totalMs = steps.length * ms;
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
  el.style.setProperty('--od-total', totalMs + 'ms');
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

/* ───────── Icons (prototype family: 1.8px rounded line) ───────── */

function IconWrap({ children }: { children: ReactNode }) {
  return (
    <svg
      className="od-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

function CheckIcon() {
  return (
    <IconWrap>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </IconWrap>
  );
}

function SyncIcon() {
  return (
    <IconWrap>
      <path d="M20 12a8 8 0 1 1-2.6-5.9" />
      <path d="M20 4v4h-4" />
    </IconWrap>
  );
}

function ArrowIcon() {
  return (
    <IconWrap>
      <path d="M4 12h15M13 6l6 6-6 6" />
    </IconWrap>
  );
}

interface ReadRow {
  state: 'wait' | 'run' | 'done' | 'skip';
  text: string;
}

interface ToastItem {
  id: number;
  msg: string;
  out: boolean;
}

const STEP_TITLES = ['Ugen', 'Butikker & aviser', 'Læs aviser', 'Forslag'];

export function WeekStartView({
  seedSetup,
  seed46,
  seed,
}: {
  seedSetup: Setup;
  seed46: WeekState;
  seed: WeekState;
}) {
  const router = useRouter();
  const initial = seed || seed46;
  const [weekState, setWeekState] = useState<WeekState>(initial);
  const [setup, setSetup] = useState<Setup>(seedSetup);
  const [own, setOwn] = useState<Recipe[]>([]);
  const [days, setDays] = useState<string[]>(initial.days.slice());
  const [sel, setSel] = useState<string[]>(() => selForWeek(initial));
  const [zip, setZip] = useState('8600');
  const [remember, setRemember] = useState(true);
  const [cur, setCur] = useState(0);
  const [max, setMax] = useState(0);
  const [readSig, setReadSig] = useState('');
  const [rows, setRows] = useState<Record<string, ReadRow[]>>({});
  const [readSumText, setReadSumText] = useState('Simulerer avislæsning …');
  const [dayError, setDayError] = useState(false);
  const [shopError, setShopError] = useState(false);
  const [zipError, setZipError] = useState('');
  const [swapping, setSwapping] = useState<number | null>(null);
  const [dialogDay, setDialogDay] = useState<{ dishId: number; dayKey: string } | null>(null);
  const [doneVisible, setDoneVisible] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const timersRef = useRef<number[]>([]);
  const pendingFocusRef = useRef<string | null>(null);
  const focusStepRef = useRef(false);
  const toastIdRef = useRef(0);
  const dialogDishRef = useRef<number | null>(null);
  const loaderRef = useRef<LoaderHandle | null>(null);

  const weekIdx = WEEK_NOS.indexOf(weekState.week);
  const weekInfo = WEEKS[weekState.week] || WEEKS[46];
  const lockedWeek = weekState.weekStatus === 'locked';
  const sig = sigFor(weekState.week, sel);
  const liveSel = sel.filter((k) => weekState.offers[k] && weekState.offers[k].live);
  const sums = summariesFor(weekState, days, sel, zip, readSig, max);
  const kidLabel = setup.kidName || 'Sommer';

  function toast(msg: string) {
    const id = ++toastIdRef.current;
    setToasts((t) => [...t, { id, msg, out: false }]);
    window.setTimeout(() => setToasts((t) => t.map((x) => (x.id === id ? { ...x, out: true } : x))), 3600);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600 + 240);
  }

  function commit(next: WeekState) {
    setWeekState(next);
    save(next);
  }

  function stopRead() {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  }

  /* Hydrate persisted setup/week once; a started active week hands over to the
     first unstarted week (prototype lines 151-155), persisted with save(). */
  useEffect(() => {
    const loadedSetup = loadSetup();
    setSetup(loadedSetup);
    setOwn(ownRecipes());
    setZip(loadedSetup.zip || '8600');
    const active = loadActiveWeek(loadedSetup);
    let target = active;
    if (active.weekStatus !== 'new') {
      const open = WEEK_NOS.map((n) => load(n, loadedSetup)).find((w) => w.weekStatus === 'new');
      if (open) {
        target = open;
        save(target);
      }
    }
    setWeekState(target);
    setDays(target.days.slice());
    setSel(selForWeek(target));
    // Mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Body attribute drives the [data-when] CSS, same mechanism as the prototype. */
  useEffect(() => {
    document.body.dataset.weekStatus = weekState.weekStatus;
    return () => {
      delete document.body.dataset.weekStatus;
    };
  }, [weekState.weekStatus]);

  /* Field errors clear as soon as the choice behind them is valid again
     (prototype: dayErr hides at three evenings, shopErr with a live shop). */
  useEffect(() => {
    if (days.length >= 3) setDayError(false);
  }, [days]);

  useEffect(() => {
    if (sel.some((k) => weekState.offers[k] && weekState.offers[k].live)) setShopError(false);
  }, [sel, weekState]);

  /* Intro ready class for the phead masks/fades. */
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

  /* Deferred focus: pending selector (swap/pick/week buttons) or the first
     focusable control of the step that show() opened with focus. */
  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (pending) {
      const el = document.querySelector(pending);
      if (el instanceof HTMLElement) {
        el.focus();
        pendingFocusRef.current = null;
        return;
      }
    }
    if (focusStepRef.current) {
      focusStepRef.current = false;
      const body = document.querySelector('.step[data-step="' + cur + '"] .step__body');
      const f = body ? body.querySelector('input, button:not([disabled])') : null;
      if (f instanceof HTMLElement) f.focus();
    }
  });

  useEffect(() => {
    return () => {
      stopRead();
      if (loaderRef.current) loaderRef.current.cancel();
    };
    // Unmount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ───────── Step 03: reading the flyers, a status list not a spinner ───────── */

  function setRow(k: string, i: number, state: ReadRow['state'], text: string) {
    setRows((prev) => ({
      ...prev,
      [k]: (prev[k] || []).map((s, j) => (j === i ? { state, text } : s)),
    }));
  }

  function startRead() {
    stopRead();
    setReadSig('');
    setReadSumText('Simulerer avislæsning …');
    const q: Array<[number, () => void]> = [];
    const initialRows: Record<string, ReadRow[]> = {};
    Object.keys(FLYERS).forEach((k) => {
      const o = weekState.offers[k] || { live: false, day: '', count: 0 };
      const n = o.count;
      if (sel.indexOf(k) === -1) {
        initialRows[k] = [{ state: 'skip', text: 'ikke valgt' }];
        return;
      }
      if (!o.live) {
        initialRows[k] = [
          { state: 'skip', text: 'springer over (' + (o.day ? 'avis kommer ' + o.day : 'ingen avis') + ')' },
        ];
        return;
      }
      initialRows[k] = [
        { state: 'wait', text: 'hentes' },
        { state: 'wait', text: n + ' tilbud' },
        { state: 'wait', text: 'datoer' },
      ];
      q.push([280, () => setRow(k, 0, 'run', 'simulerer avislæsning (demo) …')]);
      q.push([
        320,
        () => {
          setRow(k, 0, 'done', 'simuleret hentet (demo)');
          setRow(k, 1, 'run', '0 af ' + n + ' tilbud …');
        },
      ]);
      [1, 2, 3].forEach((j) => {
        q.push([240, () => setRow(k, 1, 'run', Math.round((n * j) / 4) + ' af ' + n + ' tilbud …')]);
      });
      q.push([
        300,
        () => {
          setRow(k, 1, 'done', n + ' tilbud (demo)');
          setRow(k, 2, 'run', 'tjekker datoer (demo) …');
        },
      ]);
      q.push([360, () => setRow(k, 2, 'done', 'datoer tjekket (demo)')]);
    });
    const finalSig = sig;
    const offersTotal = liveSel.reduce((a, k) => a + (weekState.offers[k] ? weekState.offers[k].count : 0), 0);
    const matchTotal = liveSel.reduce((a, k) => a + (MATCH[k] || 0), 0);
    q.push([
      200,
      () => {
        setReadSig(finalSig);
        setReadSumText(readSummaryFor(liveSel, sel, offersTotal, matchTotal));
      },
    ]);
    setRows(initialRows);
    if (reducedMotion()) {
      q.forEach((s) => s[1]());
      return;
    }
    let idx = 0;
    const next = () => {
      if (idx >= q.length) return;
      const entry = q[idx];
      idx++;
      const t = window.setTimeout(() => {
        entry[1]();
        next();
      }, entry[0]);
      timersRef.current.push(t);
    };
    next();
  }

  /* ───────── Step flow: show/go with validation, as in the prototype ───────── */

  function showStep(i: number, focus: boolean) {
    const entering = i !== cur;
    setCur(i);
    setMax((m) => Math.max(m, i));
    if (i !== 2) stopRead();
    if (i === 2 && readSig !== sig && (entering || timersRef.current.length === 0)) startRead();
    if (i === 3 && entering) {
      /* the week becomes a draft here; nothing is locked yet */
      const started = startWeek(weekState, { days, stores: sel, remember }, setup);
      commit(started.state);
      setSetup(started.setup);
    }
    if (focus) focusStepRef.current = true;
  }

  function go(i: number) {
    if (i > cur) {
      for (let k = cur; k < i; k++) {
        const res = validateStep(k, {
          weekStatus: weekState.weekStatus,
          days,
          zip,
          liveCount: liveSel.length,
          readSig,
          sig,
        });
        if (!res.ok) {
          if (k === 0) setDayError(res.dayError);
          if (k === 1) {
            setZipError(res.zipError);
            setShopError(res.shopError);
          }
          if (res.focus === 'daychip') {
            const c = document.querySelector('.daychip');
            if (c instanceof HTMLElement) c.focus();
          }
          if (res.focus === 'zip') document.getElementById('zip')?.focus();
          if (k !== cur) showStep(k, false);
          return;
        }
      }
    }
    showStep(i, true);
  }

  /* ───────── Step 01: week picker and evenings ───────── */

  function changeWeek(delta: number) {
    const idx = weekIdx + delta;
    if (idx < 0 || idx >= WEEK_NOS.length) return;
    const n = WEEK_NOS[idx];
    const loaded = load(n, setup);
    save(loaded);
    stopRead();
    setReadSig('');
    setSwapping(null);
    setMax(0);
    setCur(0);
    setDoneVisible(false);
    setWeekState(loaded);
    setDays(loaded.days.slice());
    setSel(selForWeek(loaded));
    setDayError(false);
    setShopError(false);
    setZipError('');
    setRows({});
    setReadSumText('Simulerer avislæsning …');
    setDialogDay(null);
    pendingFocusRef.current =
      idx === 0 ? '#wkNext' : idx === WEEK_NOS.length - 1 ? '#wkPrev' : delta < 0 ? '#wkPrev' : '#wkNext';
    toast('Viser uge ' + n + ' · ' + STATUS[loaded.weekStatus]);
  }

  function toggleDay(key: string) {
    setDays((prev) => {
      const has = prev.indexOf(key) !== -1;
      const next = has ? prev.filter((d) => d !== key) : [...prev, key];
      return DAYS.map((d) => d[0]).filter((d) => next.indexOf(d) !== -1);
    });
  }

  /* ───────── Step 02: shops, flyers, postcode ───────── */

  function toggleStore(k: string, checked: boolean) {
    setSel((prev) => Object.keys(FLYERS).filter((x) => (x === k ? checked : prev.indexOf(x) !== -1)));
    setMax((m) => Math.min(m, 1));
    stopRead();
    setReadSig('');
  }

  function handleZipChange(v: string) {
    setZip(v);
    if (zipError && !validateZip(v)) setZipError('');
  }

  /* ───────── Step 04: suggestions, swaps, regenerate, lock ───────── */

  function cancelSwap(id: number) {
    setSwapping(null);
    pendingFocusRef.current = '[data-act="swap"][data-id="' + id + '"]';
  }

  function handleKeep(d: Dish) {
    commit({ ...weekState, kept: { ...weekState.kept, [d.id]: !weekState.kept[d.id] } });
    pendingFocusRef.current = '[data-act="keep"][data-id="' + d.id + '"]';
  }

  function handleSwap(d: Dish) {
    setSwapping(d.id);
    pendingFocusRef.current = '[data-act="pick"][data-id="' + d.id + '"]';
  }

  function handlePick(d: Dish, recipeId: string) {
    const rec = recipeById(recipeId, own);
    if (!rec) return;
    const before = priceOf(weekState, d, weekState.store, undefined, own);
    const next = chooseRecipe(weekState, d, recipeId, own);
    if (!next) return;
    const dl = round2(priceOf(next, d, next.store, undefined, own) - before);
    setSwapping(null);
    commit({ ...next, kept: { ...next.kept, [d.id]: false } });
    pendingFocusRef.current = '[data-act="swap"][data-id="' + d.id + '"]';
    toast(d.dayFull + ' er skiftet til “' + shortName(rec.name) + '” · ' + diff(dl));
  }

  function handleOwn(d: Dish) {
    dialogDishRef.current = d.id;
    setSwapping(null);
    setDialogDay({ dishId: d.id, dayKey: d.key });
  }

  function handleOwnSave(rec: Recipe) {
    if (!dialogDay) return;
    const d = DISHES.find((x) => x.id === dialogDay.dishId);
    if (!d) return;
    setOwn((prev) => (prev.some((r) => r.id === rec.id) ? prev.map((r) => (r.id === rec.id ? rec : r)) : [...prev, rec]));
    commit({ ...weekState, recipe: { ...weekState.recipe, [d.key]: rec.id } });
    toast(d.dayFull + ' er nu “' + shortName(rec.name) + '” · ' + fmt(rec.base[weekState.store]) + ' kr');
  }

  function gen(mode: PlanMode) {
    const ids = buildPlan(weekState, mode, setup, own);
    if (!ids || ids.length < 4) {
      toast(mode === 'avis' ? 'Der er ikke fire tilbudsretter nok i banken i denne uge' : 'Der er ikke nok retter i banken til et forslag');
      return;
    }
    setSwapping(null);
    const next = applyPlan(weekState, ids);
    commit(next);
    const st = planStats(next, ids, own);
    toast(genToastFor(mode, st));
  }

  function handleLock() {
    const next = lockWeek(weekState);
    if (!next) return;
    commit(next);
    setDoneVisible(true);
    const L = runLoader({
      label: 'Uge ' + next.week + ' · start',
      steps: ['Låser ugen', 'Regner kurven'],
      lines: ['Låser ugen', 'Regner kurven'],
      ms: reducedMotion() ? 150 : 450,
    });
    loaderRef.current = L;
    L.done(() => {
      router.push('/indkoeb');
    });
  }

  /* ───────── Render pieces ───────── */

  function renderBalance(): ReactNode {
    const b = balanceHtmlFor(balanceOf(weekRecipes(weekState, own)));
    if (b.tone === 'ochre') {
      return (
        <p className="balance" data-tone="ochre">
          <span className="balance__text">{b.text}</span>
          <span className="balance__note">{b.note}</span>
        </p>
      );
    }
    if (b.tone === 'muted') {
      return (
        <p className="balance" data-tone="muted">
          {b.notes.map((n) => (
            <span key={n.text}>
              <span className="balance__text">{n.text}</span>
              {n.href ? (
                <>
                  <span className="balance__sep" aria-hidden="true">
                    ·
                  </span>
                  <a className="balance__act" href={n.href}>
                    {n.label}
                  </a>
                </>
              ) : null}
            </span>
          ))}
        </p>
      );
    }
    return (
      <p className="balance" data-tone="sage">
        <span className="balance__text">{b.text}</span>
      </p>
    );
  }

  function renderSugg(d: Dish): ReactNode {
    const who = weekState.lock[d.id];
    const kept = !!weekState.kept[d.id];
    const v = priceOf(weekState, d, weekState.store, undefined, own);
    const rec = dayRecipe(weekState, d, own);
    let main: ReactNode;
    if (swapping === d.id) {
      const name = dayName(weekState, d, own);
      const alts = altsFor(weekState, d, own);
      main = (
        <div className="alts" role="group" aria-label={'Alternativer til ' + d.dayFull.toLowerCase()}>
          {alts.map((a) => {
            const tone = a.delta > 0 ? 'ochre' : a.delta < 0 ? 'sage' : '';
            const word = a.delta > 0 ? 'dyrere' : a.delta < 0 ? 'billigere' : 'samme pris';
            return (
              <button
                key={a.recipe.id}
                type="button"
                className="alt"
                data-act="pick"
                data-id={d.id}
                data-recipe={a.recipe.id}
                onClick={() => handlePick(d, a.recipe.id)}
              >
                <span className="alt__name">{a.recipe.name}</span>
                <span className="alt__meta">
                  <span className="label muted">
                    {CATS[a.recipe.cat]} · {a.recipe.minutes} min
                  </span>
                  {saveOf(weekState, a.recipe) ? (
                    <span className="chip" data-tone="ochre">
                      Avistilbud
                    </span>
                  ) : null}
                  <span className="chip" data-tone={tone || undefined}>
                    {diff(a.delta)} · {word}
                  </span>
                </span>
              </button>
            );
          })}
          <button type="button" className="alt alt--keep" data-act="own" data-id={d.id} onClick={() => handleOwn(d)}>
            <span className="alt__name">Skriv din egen ret</span>
            <ArrowIcon />
          </button>
          <button type="button" className="alt alt--keep" data-act="cancel" data-id={d.id} onClick={() => cancelSwap(d.id)}>
            <span className="alt__name">Behold {shortName(name).toLowerCase()}</span>
            <ArrowIcon />
          </button>
        </div>
      );
    } else {
      const name = dayName(weekState, d, own);
      const openable = !!rec && !isNew(weekState);
      main = (
        <>
          {openable && rec ? (
            <h3 className="sugg__name">
              <a
                href={'/opskrift/' + rec.id + '?dag=' + d.key}
                aria-label={'Åbn opskriften til ' + d.dayFull.toLowerCase() + ': ' + shortName(name)}
              >
                {name}
              </a>
            </h3>
          ) : (
            <h3 className="sugg__name">{name}</h3>
          )}
          <p className="sugg__note">
            <span className="label">Til {kidLabel}</span> {rec ? rec.kid : ''}
          </p>
          <p className="mononote">
            {(rec ? CATS[rec.cat] || '' : '') + ' · ' + (rec ? rec.minutes : '') + ' min'}
            {rec && saveOf(weekState, rec) ? ' · Avistilbud spar ' + fmt(saveOf(weekState, rec)) + ' kr' : ''}
          </p>
          {who ? (
            <span className="chip" data-tone="sage">
              Låst af {who}
            </span>
          ) : (
            <div className="sugg__acts">
              <button
                type="button"
                className={'btn btn--small ' + (kept ? 'btn--ink' : 'btn--line')}
                data-act="keep"
                data-id={d.id}
                aria-pressed={kept}
                onClick={() => handleKeep(d)}
              >
                {kept ? (
                  <>
                    <CheckIcon />Beholdt
                  </>
                ) : (
                  'Behold'
                )}
              </button>
              <button type="button" className="btn btn--line btn--small" data-act="swap" data-id={d.id} onClick={() => handleSwap(d)}>
                Skift
              </button>
            </div>
          )}
        </>
      );
    }
    return (
      <li className="sugg" key={d.id}>
        <span className="label">{d.day}</span>
        <div className="sugg__main">{main}</div>
        <p className="sugg__price">
          <span {...priceAttrs(weekState, d, own)}>{fmt(v)}</span> kr
        </p>
      </li>
    );
  }

  const vsRema = weekState.store !== 'rema' && weekState.stores.indexOf('rema') !== -1;
  const dialogDayInfo = dialogDay ? DAYS.find((x) => x[0] === dialogDay.dayKey) : undefined;

  const stepBodies: ReactNode[] = [
    /* 01 · Ugen */
    <>
      <div className="weekpick" role="group" aria-label="Vælg uge">
        <button
          type="button"
          className="roundbtn"
          id="wkPrev"
          aria-label="Forrige uge"
          disabled={weekIdx === 0}
          onClick={() => changeWeek(-1)}
        >
          <IconWrap>
            <path d="M15 6l-6 6 6 6" />
          </IconWrap>
        </button>
        <div className="od-field" aria-live="polite">
          <span className="weekpick__no" data-bind="week">
            Uge {weekState.week}
          </span>
          <span className="label muted">
            <span data-bind="week-full">{weekInfo.range} 2026</span> ·{' '}
            <span data-bind="week-status">{STATUS[weekState.weekStatus]}</span>
          </span>
        </div>
        <button
          type="button"
          className="roundbtn"
          id="wkNext"
          aria-label="Næste uge"
          disabled={weekIdx === WEEK_NOS.length - 1}
          onClick={() => changeWeek(1)}
        >
          <IconWrap>
            <path d="M9 6l6 6-6 6" />
          </IconWrap>
        </button>
      </div>
      <p className="err" id="lockedMsg" hidden={!lockedWeek}>
        Denne uge er allerede låst. Vælg en anden uge, eller lås en ret op i ugeoverblikket for at rette den.
      </p>
      <div className="group">
        <p className="label" id="daysLabel">
          Hvilke aftener (vælg 3–7)
        </p>
        <div className="daychips" id="days" role="group" aria-labelledby="daysLabel">
          {DAYS.map((d) => (
            <button
              key={d[0]}
              type="button"
              className="daychip"
              data-day={d[0]}
              aria-pressed={days.indexOf(d[0]) !== -1}
              onClick={() => toggleDay(d[0])}
            >
              {d[1]}
            </button>
          ))}
        </div>
        <p className="err" id="dayErr" hidden={!dayError}>
          Vælg mindst tre aftener, så der er en uge at planlægge.
        </p>
      </div>
      <div className="group">
        <p className="label">Husstand</p>
        <div className="od-row" style={{ justifyContent: 'space-between', ...(cssVars({ '--od-gap': '16px' }) as CSSProperties) }}>
          <p style={{ fontWeight: 500 }} data-bind="house">
            {household(setup)}
          </p>
          <a className="link" href="/setup" aria-label="Ret husstand i Setup">
            ret
          </a>
        </div>
      </div>
      <div className="step__nav" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn--ink" data-next="1" id="next0" disabled={lockedWeek} onClick={() => go(1)}>
          Næste: butikker
        </button>
      </div>
    </>,
    /* 02 · Butikker & aviser */
    <>
      <fieldset className="opts">
        <legend className="label">Kig i disse butikker</legend>
        <div className="opts" id="flyers">
          {Object.keys(FLYERS).map((k) => {
            const fs = flyerStatus(weekState.offers, sel, k);
            return (
              <label className="opt" key={k}>
                <input
                  type="checkbox"
                  name="wstore"
                  value={k}
                  checked={sel.indexOf(k) !== -1}
                  onChange={(e) => toggleStore(k, e.target.checked)}
                />
                <span className="opt__mark">
                  <svg className="od-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                </span>
                <span className="opt__text">
                  <span>{FLYERS[k].name}</span>
                  <small>
                    Avis uge {weekState.week} ·{' '}
                    <span data-flyer={k}>
                      {fs.bold ? (
                        <>
                          <b>{fs.bold}</b>
                          {fs.rest}
                        </>
                      ) : (
                        fs.rest
                      )}
                    </span>
                  </small>
                </span>
              </label>
            );
          })}
        </div>
        <p className="err" id="shopErr" hidden={!shopError}>
          Vælg mindst én butik, hvis avis er live — ellers er der ingen tilbud at læse.
        </p>
      </fieldset>
      <div className="tfield">
        <label className="label" htmlFor="zip">
          Postnummer (påkrævet)
        </label>
        <input
          id="zip"
          type="text"
          inputMode="numeric"
          maxLength={4}
          value={zip}
          autoComplete="postal-code"
          aria-describedby="zipErr"
          aria-invalid={zipError ? true : undefined}
          onChange={(e) => handleZipChange(e.target.value)}
          onBlur={() => setZipError(validateZip(zip))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              go(2);
            }
          }}
        />
        <p className="err" id="zipErr" hidden={!zipError}>
          {zipError}
        </p>
      </div>
      <label className="opt">
        <input type="checkbox" id="remember" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        <span className="opt__mark">
          <svg className="od-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <span className="opt__text">
          <span>Husk disse butikker til næste uge</span>
        </span>
      </label>
      <p className="mononote">gaffel bruger kun de tilbudsaviser, du selv henter ind — ikke din historik.</p>
      <p className="mononote">Demo: avisstatus og tilbudstal er simulerede — gaffel henter ingen aviser endnu.</p>
      <div className="step__nav">
        <button type="button" className="btn btn--line" data-next="0" onClick={() => go(0)}>
          Tilbage
        </button>
        <button type="button" className="btn btn--ink" data-next="2" onClick={() => go(2)}>
          Læs aviser
        </button>
      </div>
    </>,
    /* 03 · Læs aviser */
    <>
      <ul className="reads" id="reads">
        {Object.keys(FLYERS).map((k) => {
          const list = rows[k];
          if (!list) return null;
          return (
            <li className="read" key={k}>
              <span className="read__name">{FLYERS[k].name}</span>
              <span className="read__steps">
                {list.map((s, i) => (
                  <span className="read__s" data-state={s.state} key={i}>
                    {s.state === 'done' ? <CheckIcon /> : s.state === 'run' ? <SyncIcon /> : null}
                    {(s.state === 'skip' ? '— ' : '') + s.text}
                  </span>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="estimate" id="readSum" role="status" aria-live="polite">
        {readSumText}
      </p>
      <div className="step__nav">
        <button type="button" className="btn btn--line" data-next="1" onClick={() => go(1)}>
          Tilbage
        </button>
        <button type="button" className="btn btn--ink" data-next="3" id="toSugg" disabled={readSig !== sig} onClick={() => go(3)}>
          Foreslå ugens retter
        </button>
      </div>
    </>,
    /* 04 · Forslag */
    <>
      <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
        Fire forslag ud fra eksempeltilbud (demo). De er kladder: behold dem, eller skift til et alternativ.
      </p>
      <p className="mononote" id="dayNote" hidden={!dayNoteVisible(days)}>
        Prototypen har retter til man, tir, tor og fre. Dit valg af aftener er gemt, men forslagene følger de fire.
      </p>
      <div className="genrow">
        <button type="button" className="btn btn--ink btn--small" id="suggSuggest" onClick={() => gen('foreslaa')}>
          Foreslå igen
        </button>
        <button type="button" className="btn btn--line btn--small" id="suggRandom" onClick={() => gen('overrask')}>
          Overrask mig
        </button>
        <button type="button" className="btn btn--line btn--small" id="suggOffers" onClick={() => gen('avis')}>
          Ud fra avisen
        </button>
        <a className="btn btn--line btn--small" href="/opskrifter">
          Søg i retter
        </a>
      </div>
      <div id="suggBalance" className="balance__slot" aria-live="polite">
        {renderBalance()}
      </div>
      <ul
        id="suggs"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && swapping !== null) cancelSwap(swapping);
        }}
      >
        {DISHES.map((d) => renderSugg(d))}
      </ul>
      <p className="estimate" id="estimate">
        Estimeret kurv:{' '}
        <span className="num">
          <span data-bind="total">{fmt(total(weekState, weekState.store, own))}</span> kr
        </span>{' '}
        · eksempelpriser (demo) hos {STORES[weekState.store].name}
        {vsRema ? (
          <>
            {' '}
            ·{' '}
            <span className="num">
              <span data-bind="saving">{fmt(saving(weekState, own))}</span> kr
            </span>{' '}
            billigere end REMA
          </>
        ) : null}
      </p>
      <div className="step__nav">
        <button type="button" className="btn btn--line" data-next="2" onClick={() => go(2)}>
          Tilbage
        </button>
        <button type="button" className="btn btn--terra" id="lockBtn" onClick={handleLock}>
          Lås ugen og lav indkøbsliste
        </button>
      </div>
    </>,
  ];

  return (
    <>
      <div id="flow" hidden={doneVisible}>
        <div className="progress" aria-live="polite">
          <p className="label">
            Trin <span id="stepNo">{cur + 1}</span> af 4
          </p>
          <div
            className="bar"
            id="stepBar"
            style={cssVars({ '--tone': 'var(--terra)', '--p': (cur + 1) / 4 })}
            role="presentation"
          >
            <i></i>
          </div>
        </div>

        <div className="steps steps--week" id="steps" data-cur={cur}>
          {STEP_TITLES.map((title, k) => {
            const active = k === cur;
            return (
              <section key={k} className={'step' + (active ? ' is-active' : '')} data-step={k} aria-labelledby={'st' + k}>
                <h2 style={{ margin: 0 }}>
                  <button
                    type="button"
                    className="step__head"
                    data-goto={k}
                    disabled={k > max}
                    aria-current={active ? 'step' : undefined}
                    onClick={() => go(k)}
                  >
                    <span className="label">{'0' + (k + 1)}</span>
                    <span className="step__title" id={'st' + k}>
                      {title}
                    </span>
                    <span className="step__sum">{sums[k]}</span>
                  </button>
                </h2>
                <div className="step__body" inert={!active}>
                  {stepBodies[k]}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      <section className="done field-dark field-inset on-dark" id="done" aria-labelledby="doneTitle" hidden={!doneVisible}>
        <p className="label">Ugen er låst</p>
        <h2 className="h2" id="doneTitle" tabIndex={-1}>
          <span data-bind="week">Uge {weekState.week}</span> er klar.
        </h2>
        <dl>
          <div>
            <dt className="label">Aftener</dt>
            <dd id="dDays">
              {DAYS.filter((d) => weekState.days.indexOf(d[0]) !== -1)
                .map((d) => d[1])
                .join(' · ')}
            </dd>
          </div>
          <div>
            <dt className="label">Butikker</dt>
            <dd id="dShops">{weekState.stores.map((k) => (FLYERS[k] ? FLYERS[k].name : k)).join(', ')}</dd>
          </div>
          <div>
            <dt className="label">Kurv</dt>
            <dd>
              <span className="num">
                <span data-bind="total">{fmt(total(weekState, weekState.store, own))}</span> kr
              </span>{' '}
              hos <span data-bind="store-full">{STORES[weekState.store].full}</span>
            </dd>
          </div>
        </dl>
        <div className="od-cluster" style={cssVars({ '--od-gap': '16px' })}>
          <a className="btn btn--chalk" href="/indkoeb">
            Åbn indkøbslisten
          </a>
          <a className="btn btn--line" href="/">
            Se ugeoverblikket
          </a>
        </div>
      </section>
      <p className="wrap" style={{ paddingBottom: 'var(--s7)' }}>
        <a className="link" href="/setup?done=1">
          Ret opsætning
        </a>
      </p>

      <RecipeFormDialog
        open={dialogDay !== null}
        dayLabel={dialogDayInfo ? dialogDayInfo[1] : undefined}
        finalFocus={dialogDishRef.current !== null ? '[data-act="swap"][data-id="' + dialogDishRef.current + '"]' : undefined}
        onOpenChange={(next) => {
          if (!next) setDialogDay(null);
        }}
        onSave={handleOwnSave}
      />

      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <p key={t.id} className={'toast' + (t.out ? ' is-out' : '')}>
            {t.msg}
          </p>
        ))}
      </div>
    </>
  );
}
