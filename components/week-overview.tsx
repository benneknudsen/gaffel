// Week overview island: owns the week state and every interaction on /.
// First render is the deterministic started seed week (45) so server and first
// client render match; persisted state hydrates on mount and is only written
// back after a user action. Price numbers use the prototype's ported count-up
// (560 ms overshoot ease with a timer fail-safe) instead of @number-flow/react,
// which is not installed in this wave.

"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  CATS,
  DAYS,
  DISHES,
  FLYERS,
  PROTEINS,
  STORES,
  WEEKS,
  round2,
  type Dish,
  type Recipe,
  type StoreKey,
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
  intFmt,
  isNew,
  loadActiveWeek,
  loadSetup,
  lockedCount,
  opt,
  ownRecipes,
  planStats,
  priceAttrs,
  priceOf,
  quickStart as quickStartWeek,
  recipeById,
  save,
  saving,
  savingLabel,
  savingNote,
  setStore as setStoreState,
  status as dishStatus,
  toggleLock,
  total,
  weekRecipes,
  type Balance,
  type PlanMode,
  type Setup,
  type WeekState,
} from '@/lib/gaffel-state';
import { savingLabel as demoSavingLabel } from '@/lib/gaffel-weekflow';
import { DishArt, EmptyPlateSvg } from '@/components/gaffel-art';
import { StoreSeg } from '@/components/ui/store-seg';
import { RecipeFormDialog } from '@/components/ui/recipe-form';

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function shortName(n: string): string {
  return n.split(' med ')[0];
}

function ArrowIcon() {
  return (
    <svg className="od-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 12h15M13 6l6 6-6 6" />
    </svg>
  );
}

/* Ported setNum/scramble from gaffel.js: count up with overshoot, always land on a timer. */
function AnimatedNumber({
  value,
  format = fmt,
  attrs,
  scrambleOnMount = false,
}: {
  value: number;
  format?: (n: number) => string;
  attrs?: Record<string, string>;
  scrambleOnMount?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const initialText = useRef(format(value));
  const prevRef = useRef(value);
  const rafRef = useRef(0);
  const timerRef = useRef(0);

  function stop() {
    window.cancelAnimationFrame(rafRef.current);
    window.clearTimeout(timerRef.current);
  }

  useEffect(() => {
    return () => {
      window.cancelAnimationFrame(rafRef.current);
      window.clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!scrambleOnMount) return;
    const el = ref.current;
    if (!el) return;
    const target = format(value);
    if (reducedMotion()) {
      el.textContent = target;
      return;
    }
    const startDelay = window.setTimeout(() => {
      stop();
      const pool = '0123456789#%&/';
      const dur = 800;
      const t0 = performance.now();
      const finish = () => {
        stop();
        el.textContent = target;
      };
      timerRef.current = window.setTimeout(finish, dur + 80);
      const step = (now: number) => {
        const lockedN = Math.floor(Math.min(1, (now - t0) / dur) * target.length);
        if (lockedN >= target.length) {
          finish();
          return;
        }
        let out = '';
        for (let i = 0; i < target.length; i++) {
          out += i < lockedN || target[i] === ',' || target[i] === ' ' ? target[i] : pool[Math.floor(Math.random() * pool.length)];
        }
        el.textContent = out;
        rafRef.current = window.requestAnimationFrame(step);
      };
      rafRef.current = window.requestAnimationFrame(step);
    }, 520);
    return () => window.clearTimeout(startDelay);
    // Mount only: the scramble plays once, later changes count up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const from = prevRef.current;
    const to = value;
    stop();
    prevRef.current = to;
    const finish = () => {
      window.cancelAnimationFrame(rafRef.current);
      window.clearTimeout(timerRef.current);
      el.textContent = format(to);
    };
    if (reducedMotion() || from === to) {
      finish();
      return;
    }
    const dur = 560;
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const t0 = performance.now();
    timerRef.current = window.setTimeout(finish, dur + 40);
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / dur);
      if (t >= 1) {
        finish();
        return;
      }
      const e = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
      el.textContent = format(from + (to - from) * e);
      rafRef.current = window.requestAnimationFrame(step);
    };
    rafRef.current = window.requestAnimationFrame(step);
  }, [value, format]);

  return (
    <span ref={ref} {...attrs}>
      {initialText.current}
    </span>
  );
}

function BalanceView({ bal }: { bal: Balance }) {
  if (!bal.ok) {
    return (
      <p className="balance" data-tone="ochre">
        <span className="balance__text">{bal.text}</span>
        <span className="balance__note">{bal.note}</span>
      </p>
    );
  }
  if (bal.notes.length) {
    return (
      <p className="balance" data-tone="muted">
        {bal.notes.map((n) => (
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
      <span className="balance__text">{bal.text}</span>
    </p>
  );
}

interface ToastItem {
  id: number;
  msg: string;
  out: boolean;
}

export function WeekOverview({ initialState, initialSetup }: { initialState: WeekState; initialSetup: Setup }) {
  const [state, setState] = useState<WeekState>(initialState);
  const [setup, setSetup] = useState<Setup>(initialSetup);
  const [own, setOwn] = useState<Recipe[]>([]);
  const [swapping, setSwapping] = useState<number | null>(null);
  const [popId, setPopId] = useState<number | null>(null);
  const [recalc, setRecalc] = useState(false);
  const [dialogDay, setDialogDay] = useState<{ dishId: number; dayKey: string } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const titleRef = useRef<HTMLHeadingElement>(null);
  const pendingFocusRef = useRef<string | null>(null);
  const recalcTimerRef = useRef(0);
  const popTimerRef = useRef(0);
  const toastIdRef = useRef(0);
  const ioRef = useRef<IntersectionObserver | null>(null);
  const ioInitRef = useRef(false);
  const firstDishesRef = useRef(true);
  const dialogDishRef = useRef<number | null>(null);

  const empty = isNew(state);
  const weekInfo = WEEKS[state.week] || WEEKS[45];
  const tLidl = total(state, 'lidl', own);
  const tRema = total(state, 'rema', own);
  const tKombi = total(state, 'kombi', own);
  const tCurr = total(state, state.store, own);
  const sav = saving(state, own);
  const locked = lockedCount(state);
  const bal = balanceOf(weekRecipes(state, own));

  function toast(msg: string) {
    const id = ++toastIdRef.current;
    setToasts((t) => [...t, { id, msg, out: false }]);
    window.setTimeout(() => setToasts((t) => t.map((x) => (x.id === id ? { ...x, out: true } : x))), 3600);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600 + 240);
  }

  function commit(next: WeekState) {
    setState(next);
    save(next);
  }

  function markPop(id: number) {
    setPopId(id);
    window.clearTimeout(popTimerRef.current);
    popTimerRef.current = window.setTimeout(() => setPopId(null), 520);
  }

  /* Hydrate persisted state once; nothing is written back from this effect. */
  useEffect(() => {
    const loadedSetup = loadSetup();
    setSetup(loadedSetup);
    setOwn(ownRecipes());
    setState(loadActiveWeek(loadedSetup));
  }, []);

  /* Body attributes drive the [data-when] CSS, same mechanism as the prototype. */
  useEffect(() => {
    document.body.dataset.weekStatus = state.weekStatus;
    document.body.dataset.store = state.store;
    document.body.classList.toggle('is-recalc', recalc);
  }, [state.weekStatus, state.store, recalc]);

  /* Intro: js class, is-ready at first paint, fill split, parallax. */
  useEffect(() => {
    document.documentElement.classList.add('js');
    let done = false;
    const ready = () => {
      if (done) return;
      done = true;
      document.documentElement.classList.add('is-ready');
    };
    const raf = window.requestAnimationFrame(() => window.requestAnimationFrame(ready));
    const readyTimer = window.setTimeout(ready, 120);
    window.addEventListener('load', ready);
    const safety = window.setTimeout(() => {
      const vh = window.innerHeight;
      document.querySelectorAll('.reveal:not(.is-in), .mask-io:not(.is-in), .donut:not(.is-in)').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.top < vh && r.bottom > 0) el.classList.add('is-in');
      });
    }, 1200);

    const title = titleRef.current;
    let fillWords: HTMLElement[] = [];
    if (title && !title.dataset.split) {
      title.dataset.split = '1';
      const text = (title.textContent || '').trim();
      title.setAttribute('aria-label', text);
      const words = text.split(/\s+/);
      title.textContent = '';
      words.forEach((w, i) => {
        if (i > 0) title.appendChild(document.createTextNode(' '));
        const s = document.createElement('span');
        s.className = 'w';
        s.setAttribute('aria-hidden', 'true');
        s.textContent = w;
        title.appendChild(s);
      });
      title.classList.add('fill-text');
      fillWords = Array.from(title.querySelectorAll<HTMLElement>('.w'));
      if (reducedMotion()) fillWords.forEach((s) => s.classList.add('on'));
    }

    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        ticking = false;
        const vh = window.innerHeight;
        if (fillWords.length && title) {
          const r = title.getBoundingClientRect();
          const p = Math.max(0, Math.min(1, (vh * 0.92 - r.top) / (vh * 0.5)));
          const n = Math.round(p * fillWords.length);
          fillWords.forEach((w, i) => w.classList.toggle('on', i < n));
        }
        const y = Math.min(window.scrollY, 800);
        document.querySelectorAll('[data-parallax]').forEach((el) => {
          (el as HTMLElement).style.setProperty('--py', (-y * 0.05).toFixed(1) + 'px');
        });
      });
    };
    if (!reducedMotion()) {
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(readyTimer);
      window.clearTimeout(safety);
      window.removeEventListener('load', ready);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  /* First render only: dish rows join the reveal choreography, like the prototype. */
  useEffect(() => {
    if (!firstDishesRef.current) return;
    firstDishesRef.current = false;
    document.querySelectorAll('[data-dish]').forEach((el) => el.classList.add('reveal'));
  }, []);

  /* Reveal observer: re-observes anything not yet in after each render. */
  useEffect(() => {
    if (!ioInitRef.current) {
      ioInitRef.current = true;
      if ('IntersectionObserver' in window && !reducedMotion()) {
        ioRef.current = new IntersectionObserver(
          (entries) => {
            entries.forEach((en) => {
              if (en.isIntersecting) {
                en.target.classList.add('is-in');
                ioRef.current?.unobserve(en.target);
              }
            });
          },
          { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
        );
      }
    }
    document.querySelectorAll('.reveal:not(.is-in), .mask-io:not(.is-in), .donut:not(.is-in)').forEach((el) => {
      if (ioRef.current) ioRef.current.observe(el);
      else el.classList.add('is-in');
    });
  });

  useEffect(() => {
    const sel = pendingFocusRef.current;
    if (!sel) return;
    const el = document.querySelector(sel);
    if (el instanceof HTMLElement) {
      el.focus();
      pendingFocusRef.current = null;
    }
  }, [state, swapping, dialogDay]);

  useEffect(() => {
    return () => {
      window.clearTimeout(recalcTimerRef.current);
      window.clearTimeout(popTimerRef.current);
    };
  }, []);

  function handleStoreChange(nextStore: StoreKey) {
    const next = setStoreState(state, nextStore);
    if (!next) return;
    window.clearTimeout(recalcTimerRef.current);
    setRecalc(true);
    recalcTimerRef.current = window.setTimeout(
      () => {
        setRecalc(false);
        commit(next);
        toast('Priser genberegnet for ' + STORES[nextStore].full + ' · ' + fmt(total(next, nextStore, own)) + ' kr');
      },
      reducedMotion() ? 0 : 260,
    );
  }

  function handleLock(d: Dish) {
    commit(toggleLock(state, d.id));
  }

  function handleSwap(d: Dish) {
    setSwapping(d.id);
    pendingFocusRef.current = '[data-act="pick"][data-id="' + d.id + '"]';
  }

  function cancelSwap(id: number) {
    setSwapping(null);
    pendingFocusRef.current = '[data-act="swap"][data-id="' + id + '"]';
  }

  function handlePick(d: Dish, recipeId: string) {
    const rec = recipeById(recipeId, own);
    if (!rec) return;
    const before = priceOf(state, d, state.store, undefined, own);
    const next = chooseRecipe(state, d, recipeId, own);
    if (!next) return;
    const dl = round2(priceOf(next, d, next.store, undefined, own) - before);
    setSwapping(null);
    markPop(d.id);
    commit(next);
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
    const next: WeekState = { ...state, recipe: { ...state.recipe, [d.key]: rec.id } };
    markPop(d.id);
    commit(next);
    toast(d.dayFull + ' er nu “' + shortName(rec.name) + '” · ' + fmt(rec.base[state.store]) + ' kr');
  }

  function runPlan(mode: PlanMode) {
    if (empty) {
      window.location.href = '/uge/start';
      return;
    }
    const ids = buildPlan(state, mode, setup, own);
    if (!ids || ids.length < 4) {
      toast(mode === 'avis' ? 'Der er ikke fire tilbudsretter nok i banken i denne uge' : 'Der er ikke nok retter i banken til et forslag');
      return;
    }
    const next = applyPlan(state, ids);
    commit(next);
    const st = planStats(next, ids, own);
    const head = mode === 'overrask' ? 'Ny uge' : mode === 'avis' ? 'Ud fra avisen' : 'Forslag klar';
    toast(head + ' · ' + st.offers + ' tilbudsmatcher · ' + fmt(st.total) + ' kr');
  }

  function handleQuickStart() {
    const started = quickStartWeek(state, setup);
    if (!started) return;
    setSetup(started.setup);
    commit(started.state);
    pendingFocusRef.current = '.hero__cta[data-when="started"] .btn';
    toast(
      'Uge ' + state.week + ' er startet med ' + started.stores.map((k) => (FLYERS[k] ? FLYERS[k].short : k)).join(', ') + ' — retterne er forslag',
    );
  }

  function renderDish(d: Dish, i: number): ReactNode {
    const st = dishStatus(state, d);
    const isLocked = !!state.lock[d.id];
    const rec = dayRecipe(state, d, own);
    const name = dayName(state, d, own);
    const price = priceOf(state, d, state.store, undefined, own);
    let body: ReactNode;
    let actions: ReactNode;
    if (swapping === d.id) {
      const alts = altsFor(state, d, own);
      body = (
        <div className="alts" role="group" aria-label={'Alternativer til ' + d.dayFull.toLowerCase()}>
          {alts.map((a) => {
            const tone = a.delta > 0 ? 'ochre' : a.delta < 0 ? 'sage' : '';
            const word = a.delta > 0 ? 'dyrere' : a.delta < 0 ? 'billigere' : 'samme pris';
            const altSaving = demoSavingLabel(state, a.recipe);
            return (
              <button key={a.recipe.id} type="button" className="alt" data-act="pick" data-id={d.id} data-recipe={a.recipe.id} onClick={() => handlePick(d, a.recipe.id)}>
                <span className="alt__name">{a.recipe.name}</span>
                <span className="alt__meta">
                  <span className="label muted">
                    {CATS[a.recipe.cat]} · {a.recipe.minutes} min
                  </span>
                  {altSaving ? (
                    <span className="chip" data-tone="ochre">
                      {altSaving}
                    </span>
                  ) : null}
                  <span className="chip" data-tone={tone}>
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
      actions = <p className="label muted">Nuværende pris</p>;
    } else {
      const dishHref = rec ? '/opskrift/' + rec.id + '?dag=' + d.key : '#retter';
      const recSaving = demoSavingLabel(state, rec);
      body = (
        <>
          <h3 className="dish__name">{name}</h3>
          <p className="dish__note">
            <span className="label">Til Sommer</span>
            {rec ? rec.kid : opt(state, d).kid}
          </p>
          {rec && state.recipe[d.key] ? (
            <p className="mononote">
              {CATS[rec.cat]} · {rec.minutes} min · {PROTEINS[rec.protein]}
              {recSaving ? (
                <>
                  {' · '}
                  <span className="chip" data-tone="ochre">
                    {recSaving}
                  </span>
                </>
              ) : null}
            </p>
          ) : null}
        </>
      );
      actions = (
        <>
          <div className="dish__actions">
            <a className="btn btn--ink btn--small" href={dishHref} aria-label={'Se ret til ' + d.dayFull.toLowerCase()}>
              Se ret <ArrowIcon />
            </a>
            <button type="button" className="btn btn--line btn--small" data-act="lock" data-id={d.id} aria-pressed={isLocked} onClick={() => handleLock(d)}>
              {isLocked ? 'Lås op' : 'Lås ret'}
            </button>
            <button type="button" className="btn btn--line btn--small" data-act="swap" data-id={d.id} disabled={isLocked} onClick={() => handleSwap(d)}>
              Skift ret
            </button>
          </div>
          {isLocked ? (
            <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
              Lås op for at skifte ret
            </p>
          ) : null}
        </>
      );
    }
    return (
      <article
        key={d.id}
        className={'dish' + (popId === d.id ? ' is-pop' : '')}
        data-dish={d.id}
        style={cssVars({ '--accent': 'var(--' + d.accent + ')', '--i': i })}
        aria-label={d.dayFull}
      >
        <span className="dish__cap" aria-hidden="true">
          {d.cap}
        </span>
        <div className="dish__body">
          <div className="dish__meta">
            <span className="rule" aria-hidden="true"></span>
            <span className="label">
              0{d.id} · {d.dayFull}
            </span>
            <span className="chip" data-tone={st.tone || undefined}>
              {st.text}
            </span>
          </div>
          {body}
        </div>
        <div className="dish__art">
          <DishArt name={name} />
        </div>
        <div className="dish__side">
          <p className="price">
            <AnimatedNumber value={price} attrs={priceAttrs(state, d, own)} /> <small>KR</small>
          </p>
          {actions}
        </div>
      </article>
    );
  }

  const weekRows = DISHES.map((d) => {
    const rec = dayRecipe(state, d, own);
    const recName = shortName(dayName(state, d, own));
    const href = rec ? '/opskrift/' + rec.id + '?dag=' + d.key : '#retter';
    const openLabel = 'Åbn opskriften til ' + d.dayFull.toLowerCase();
    return (
      <li className="week__row" key={d.id}>
        <span className="label">{d.day}</span>
        <span className="od-field">
          <a className="week__name od-truncate" href={href} aria-label={openLabel + ': ' + recName}>
            {recName}
          </a>
          <span className="week__state label">{dishStatus(state, d).text}</span>
        </span>
        <span className="num">
          <AnimatedNumber value={priceOf(state, d, state.store, undefined, own)} attrs={priceAttrs(state, d, own)} /> kr
        </span>
        <a className="week__open link" href={href} aria-label={openLabel}>
          Åbn opskrift
        </a>
      </li>
    );
  });

  const dialogDayInfo = dialogDay ? DAYS.find((x) => x[0] === dialogDay.dayKey) : undefined;

  return (
    <>
      <section className="hero field-inset on-dark intro" aria-labelledby="heroTitle">
        <p className="vignette label" aria-hidden="true">
          <span data-bind="week">Uge {state.week}</span> · <span data-bind="week-range">{weekInfo.range}</span> · Silkeborg
        </p>
        <div className="hero__top">
          <p className="label fade" style={cssVars({ '--i': 0 })}>
            Ugeoverblik · 4 aftener
          </p>
          <p className="label fade" style={cssVars({ '--i': 0 })}>
            8600 Silkeborg · 3 butikker
          </p>
        </div>
        <p className="wordmark mask" style={cssVars({ '--i': 1 })}>
          <span className="wave" data-wave aria-label="gaffel.">
            {'gaffel.'.split('').map((ch, i) => (
              <span key={i} aria-hidden="true" style={cssVars({ '--i': i })}>
                {ch}
              </span>
            ))}
          </span>
        </p>

        <div className="hero__grid">
          <div>
            <h1 className="hero__title" id="heroTitle">
              <span className="mask" style={cssVars({ '--i': 3 })} data-when="new">
                <span>
                  <span data-bind="week">Uge {state.week}</span>
                </span>
              </span>
              <span className="mask" style={cssVars({ '--i': 4 })} data-when="new">
                <span>venter på</span>
              </span>
              <span className="mask" style={cssVars({ '--i': 5 })} data-when="new">
                <span>sine aviser.</span>
              </span>
              <span className="mask" style={cssVars({ '--i': 3 })} data-when="started">
                <span>Fire aftener,</span>
              </span>
              <span className="mask" style={cssVars({ '--i': 4 })} data-when="started">
                <span>én kurv,</span>
              </span>
              <span className="mask" style={cssVars({ '--i': 5 })} data-when="started">
                <span>
                  <span className="uline">
                    <span className="num">
                      <AnimatedNumber value={tCurr} attrs={{ 'data-bind': 'total', 'data-scramble': 'true' }} scrambleOnMount /> kr.
                    </span>
                    <svg viewBox="0 0 300 12" preserveAspectRatio="none" aria-hidden="true">
                      <path pathLength="1" d="M2 8C60 2 120 11 180 6S270 3 298 7" />
                    </svg>
                  </span>
                </span>
              </span>
            </h1>
            <p className="hero__lead fade" style={cssVars({ '--i': 7 })} data-when="started">
              Ugens madplan for <span data-bind="house">{household(setup)}</span> — prissat hos <span data-bind="store-full">{STORES[state.store].full}</span> og klar til at blive låst.
            </p>
            <p className="hero__lead fade" style={cssVars({ '--i': 7 })} data-when="new">
              Vælg ugens butikker, hent tilbudsaviserne ind, og få fire forslag til aftensmaden.
            </p>
            <div className="hero__cta fade" style={cssVars({ '--i': 8 })} data-when="new">
              <a className="btn btn--ink" href="/uge/start">
                Start ugen
              </a>
              <button type="button" className="link" id="quickStart" onClick={handleQuickStart}>
                Kør med sidste uges butikker <ArrowIcon />
              </button>
            </div>
            <div className="hero__cta fade" style={cssVars({ '--i': 8 })} data-when="started">
              <a className="btn btn--ink" href="#retter">
                Se ugens retter
              </a>
              <a className="link" href="/indkoeb">
                Åbn indkøbslisten <ArrowIcon />
              </a>
            </div>
          </div>

          <div className="fade" style={cssVars({ '--i': 6 })}>
            <aside className="week" data-parallax aria-label="Ugekort">
              <div className="week__head">
                <p className="label" data-bind="week">
                  Uge {state.week}
                </p>
                <p className="label muted" data-bind="week-full">
                  {weekInfo.range} 2026
                </p>
              </div>
              {empty ? (
                <ul id="weekRows">
                  {DISHES.map((d) => (
                    <li className="week__slot label" key={d.id}>
                      {d.day} · mangler
                    </li>
                  ))}
                </ul>
              ) : (
                <ul id="weekRows">{weekRows}</ul>
              )}
              <div className="week__foot" data-when="new">
                <p className="label muted">Ugen er ikke startet · 0 af 4 retter</p>
              </div>
              <div className="week__foot" data-when="started">
                <div className="od-row" style={{ justifyContent: 'space-between' }}>
                  <p className="label">
                    <AnimatedNumber value={locked} format={intFmt} attrs={{ 'data-bind': 'locked' }} /> af 4 retter låst
                  </p>
                  <p className="num">
                    <AnimatedNumber value={tCurr} attrs={{ 'data-bind': 'total' }} /> kr
                  </p>
                </div>
                <div className="bar" id="weekBar" role="presentation" style={cssVars({ '--p': empty ? 0 : locked / 4 })}>
                  <i></i>
                </div>
                <div id="balance" className="balance__slot" aria-live="polite">
                  <BalanceView bal={bal} />
                </div>
              </div>
            </aside>
          </div>
        </div>
      </section>

      <section className="wrap" aria-label="Ugens nøgletal">
        <div className="stats">
          <div className="stat reveal" style={cssVars({ '--i': 0 })}>
            <p className="label muted">Ugens kurv</p>
            <p className="stat__num">
              <AnimatedNumber value={empty ? 0 : tCurr} format={empty ? () => '—' : fmt} attrs={{ 'data-bind': 'total' }} /> <small>KR</small>
            </p>
            <div className="bar" id="barTotal" role="presentation" style={cssVars({ '--tone': 'var(--terra)', '--p': empty ? 0 : Math.min(1, tCurr / tRema || 0) })}>
              <i></i>
            </div>
            <p className="muted" style={{ fontSize: 'var(--fs-small)' }} data-when="started">
              hos <span data-bind="store-full">{STORES[state.store].full}</span>
            </p>
            <p className="muted" style={{ fontSize: 'var(--fs-small)' }} data-when="new">
              Ugen er ikke startet
            </p>
          </div>
          <div className="stat reveal" style={cssVars({ '--i': 1 })}>
            <p className="label muted" data-bind="saving-label">
              {empty ? 'Sparing mod REMA 1000' : savingLabel(state)}
            </p>
            <p className="stat__num">
              <AnimatedNumber value={empty ? 0 : sav} format={empty ? () => '—' : fmt} attrs={{ 'data-bind': 'saving' }} /> <small>KR</small>
            </p>
            <div className="bar" id="barSave" role="presentation" style={cssVars({ '--tone': 'var(--ochre)', '--p': empty ? 0 : Math.max(0, Math.min(1, sav / tRema || 0)) })}>
              <i></i>
            </div>
            <p className="muted" style={{ fontSize: 'var(--fs-small)' }} data-when="started" data-bind="saving-note">
              {savingNote(state)}
            </p>
            <p className="muted" style={{ fontSize: 'var(--fs-small)' }} data-when="new">
              Ugen er ikke startet
            </p>
          </div>
          <div className="stat reveal" style={cssVars({ '--i': 2 })}>
            <p className="label muted">Retter låst</p>
            <p className="stat__num">
              <AnimatedNumber value={empty ? 0 : locked} format={empty ? () => '—' : intFmt} attrs={{ 'data-bind': 'locked' }} /> / 4
            </p>
            <div className="bar" id="barLock" role="presentation" style={cssVars({ '--p': empty ? 0 : locked / 4 })}>
              <i></i>
            </div>
            <p className="muted" style={{ fontSize: 'var(--fs-small)' }} data-when="started">
              Ugen låses, når alle fire er sat
            </p>
            <p className="muted" style={{ fontSize: 'var(--fs-small)' }} data-when="new">
              Ugen er ikke startet
            </p>
          </div>
          <div className="stat stat--donut reveal" style={cssVars({ '--i': 3 })}>
            <p className="label muted">Seneste bon</p>
            <svg className="donut" viewBox="0 0 40 40" width="72" height="72" role="img" aria-label="71 procent af seneste bon gik til madplanen">
              <circle className="track" cx="20" cy="20" r="15.915" />
              <circle className="val" cx="20" cy="20" r="15.915" pathLength="100" />
            </svg>
            <div className="od-stat">
              <p className="stat__num">
                71 <small>%</small>
              </p>
              <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
                gik til madplanen · 176,45 af 247,00 kr
              </p>
            </div>
          </div>
        </div>

        <div className="duel label">
          <p data-when="new">
            <span>Butiksduel</span>
            <span>Ingen priser endnu</span>
          </p>
          <p data-when="started">
            <span>Butiksduel</span>
            <span className="od-nowrap">
              Lidl <AnimatedNumber value={tLidl} attrs={{ 'data-bind': 'total-lidl' }} /> kr
            </span>
            <span className="od-nowrap">
              REMA 1000 <AnimatedNumber value={tRema} attrs={{ 'data-bind': 'total-rema' }} /> kr
            </span>
            <span className="od-nowrap">
              Kombi <AnimatedNumber value={tKombi} attrs={{ 'data-bind': 'total-kombi' }} /> kr
            </span>
          </p>
          <StoreSeg value={state.store} disabled={empty} onChange={handleStoreChange} />
        </div>
      </section>

      <section className="wrap section" id="retter" aria-labelledby="retterTitle">
        <div className="dishes__head">
          <h2 className="h2" id="retterTitle" data-fill ref={titleRef}>
            Mandag til fredag, fire gange aftensmad
          </h2>
          <p className="label muted">Priser pr. aften · 2 voksne + Sommer</p>
        </div>
        <div className="genrow" data-when="started">
          <button type="button" className="btn btn--ink btn--small" id="genSuggest" onClick={() => runPlan('foreslaa')}>
            Foreslå ugens retter
          </button>
          <button type="button" className="btn btn--line btn--small" id="genRandom" onClick={() => runPlan('overrask')}>
            Overrask mig
          </button>
          <button type="button" className="btn btn--line btn--small" id="genOffers" onClick={() => runPlan('avis')}>
            Ud fra avisen
          </button>
          <p className="mononote" id="genNote"></p>
        </div>
        <div
          id="dishes"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && swapping !== null) cancelSwap(swapping);
          }}
        >
          {empty ? (
            <div className="dishes__empty">
              <div className="dishes__empty-copy">
                <p>Ingen retter valgt endnu — start ugen for at hente tilbud.</p>
                <p className="sr">På tallerkenen ligger kartofler, porre, flødekarton, pasta, tomat og friske krydderurter klar til ugens madplan.</p>
                <a className="btn btn--ink" href="/uge/start">
                  Start ugen
                </a>
              </div>
              <div className="dishes__plate" id="emptyPlate">
                <EmptyPlateSvg />
              </div>
            </div>
          ) : (
            DISHES.map((d, i) => renderDish(d, i))
          )}
        </div>
      </section>

      <section className="teaser field-dark field-inset on-dark" aria-labelledby="cpTitle">
        <div>
          <p className="label reveal">
            Copilot · kender <span data-bind="week-lc">uge {state.week}</span>
          </p>
          <h2 className="h2 mask mask-io" id="cpTitle" style={{ marginTop: 16 }}>
            <span>Spørg ugen, før du handler.</span>
          </h2>
        </div>
        <div className="prompts reveal">
          <a className="prompt" href="/copilot#q=0">
            <span>Gør fredag billigere</span>
            <ArrowIcon />
          </a>
          <a className="prompt" href="/copilot#q=1">
            <span>Hvad skal Sommer have tirsdag?</span>
            <ArrowIcon />
          </a>
          <a className="prompt" href="/copilot#q=2">
            <span>Hvor sparer vi mest?</span>
            <ArrowIcon />
          </a>
        </div>
      </section>

      <div className="marquee" aria-label="Ugen i tal">
        <div className="marquee__track" aria-hidden="true" data-when="started">
          <span>
            <span data-bind="week">Uge {state.week}</span> <i>·</i>{' '}
            <b className="num">
              <AnimatedNumber value={tCurr} attrs={{ 'data-bind': 'total' }} /> kr
            </b>{' '}
            <i>·</i> 4 retter <i>·</i>{' '}
            <b className="num">
              <AnimatedNumber value={sav} attrs={{ 'data-bind': 'saving' }} /> kr
            </b>{' '}
            sparing <i>·</i>
          </span>
          <span>
            <span data-bind="week">Uge {state.week}</span> <i>·</i>{' '}
            <b className="num">
              <AnimatedNumber value={tCurr} attrs={{ 'data-bind': 'total' }} /> kr
            </b>{' '}
            <i>·</i> 4 retter <i>·</i>{' '}
            <b className="num">
              <AnimatedNumber value={sav} attrs={{ 'data-bind': 'saving' }} /> kr
            </b>{' '}
            sparing <i>·</i>
          </span>
        </div>
        <div className="marquee__track" aria-hidden="true" data-when="new">
          <span>
            <span data-bind="week">Uge {state.week}</span> <i>·</i> ikke startet <i>·</i> vælg butikker <i>·</i> læs aviser <i>·</i> lås ugen <i>·</i>
          </span>
          <span>
            <span data-bind="week">Uge {state.week}</span> <i>·</i> ikke startet <i>·</i> vælg butikker <i>·</i> læs aviser <i>·</i> lås ugen <i>·</i>
          </span>
        </div>
      </div>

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
