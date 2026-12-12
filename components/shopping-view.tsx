// Shopping island (/indkoeb): owns the basket and receipt state, ported 1:1
// from design/reference/shopping.html (lines 112-318). First render is the
// deterministic seed week (45) handed in by the server component; persisted
// state hydrates on mount. The receipt scan is simulated client-side only —
// an uploaded file is previewed, never read or sent anywhere.

"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DEPTS, ITEMS, PANTRY, STORES, round2, type Item } from '@/lib/gaffel-data';
import {
  fmt,
  itemPrice,
  loadActiveWeek,
  loadSetup,
  save,
  type ShopExtra,
  type WeekState,
} from '@/lib/gaffel-state';
import {
  bonPaint,
  chipFor,
  exampleLines,
  groupsFor,
  parseTotal,
  type BonLine,
  type ShopItem,
} from '@/lib/gaffel-shopping';

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

function ArrowIcon() {
  return (
    <svg className="od-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 12h15M13 6l6 6-6 6" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg className="od-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

interface ToastItem {
  id: number;
  msg: string;
  out: boolean;
}

export function ShoppingView({ seed }: { seed: WeekState }) {
  const [state, setState] = useState<WeekState>(seed);
  const [closed, setClosed] = useState<Record<string, boolean>>({ pantry: true });
  const [addValues, setAddValues] = useState<Record<string, string>>({});
  const [addErrors, setAddErrors] = useState<Record<string, boolean>>({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [bonPhase, setBonPhase] = useState<'idle' | 'work'>('idle');
  const [bonLines, setBonLines] = useState<BonLine[]>([]);
  const [bonTotal, setBonTotal] = useState(247);
  const [totalInput, setTotalInput] = useState('247,00');
  const [totalError, setTotalError] = useState(false);
  const [scanChip, setScanChip] = useState<{ tone: string; text: string } | null>(null);
  const [fileLabel, setFileLabel] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewName, setPreviewName] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [scanRun, setScanRun] = useState(0);
  const [showResult, setShowResult] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingFocusRef = useRef<string | null>(null);
  const toastIdRef = useRef(0);
  const scanTimerRef = useRef(0);
  const objUrlRef = useRef<string | null>(null);
  const reducedMotionRef = useRef(false);

  const allItems: ShopItem[] = [...ITEMS, ...state.extra];
  const inBasketItems = allItems.filter((it) => state.checked.indexOf(it.id) !== -1);
  const basketSum = round2(
    inBasketItems.reduce((a, it) => a + (it.custom ? 0 : itemPrice(state, it as Item, state.store)), 0),
  );
  const kombi = state.store === 'kombi';
  const groups = groupsFor(state.store, allItems, DEPTS, PANTRY).filter((g) => g.key !== 'pantry');

  const paint = bonPaint(bonLines);
  const resultChip = chipFor(bonTotal, paint.sum);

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

  /* Hydrate persisted setup/week once; nothing is written back from this effect. */
  useEffect(() => {
    reducedMotionRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const setup = loadSetup();
    setState(loadActiveWeek(setup));
  }, []);

  /* Body attribute drives the [data-when] CSS, same mechanism as the prototype. */
  useEffect(() => {
    document.body.dataset.weekStatus = state.weekStatus;
    return () => {
      delete document.body.dataset.weekStatus;
    };
  }, [state.weekStatus]);

  /* Intro ready class + reveal observer for the basket/receipt panels. */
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

    const els = document.querySelectorAll<HTMLElement>('.reveal:not(.is-in)');
    let io: IntersectionObserver | null = null;
    if ('IntersectionObserver' in window && !reducedMotionRef.current) {
      io = new IntersectionObserver(
        (entries) => {
          entries.forEach((en) => {
            if (en.isIntersecting) {
              en.target.classList.add('is-in');
              io?.unobserve(en.target);
            }
          });
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
      );
      els.forEach((el) => io?.observe(el));
    } else {
      els.forEach((el) => el.classList.add('is-in'));
    }

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.removeEventListener('load', ready);
      io?.disconnect();
    };
  }, []);

  useEffect(() => {
    window.clearTimeout(scanTimerRef.current);
    if (objUrlRef.current) {
      try {
        URL.revokeObjectURL(objUrlRef.current);
      } catch {
        /* already gone */
      }
      objUrlRef.current = null;
    }
    // Unmount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Deferred focus (add-field refocus, first add field after remove, drop after reset). */
  useEffect(() => {
    const sel = pendingFocusRef.current;
    if (!sel) return;
    const el = document.querySelector(sel);
    if (el instanceof HTMLElement) {
      el.focus();
      pendingFocusRef.current = null;
    }
  }, [state, bonPhase]);

  function toggleChecked(id: string, checked: boolean) {
    const has = state.checked.indexOf(id) !== -1;
    if (checked === has) return;
    const nextChecked = checked ? [...state.checked, id] : state.checked.filter((c) => c !== id);
    commit({ ...state, checked: nextChecked });
  }

  function toggleDept(key: string) {
    setClosed((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function addItem(key: string) {
    const input = document.getElementById('add-' + key);
    const name = (addValues[key] || '').trim();
    if (!name) {
      setAddErrors((prev) => ({ ...prev, [key]: true }));
      input?.focus();
      return;
    }
    const item: ShopExtra = {
      id: 'x' + Date.now(),
      name,
      qty: '',
      dept: kombi ? 'groent' : key,
      at: kombi ? key : 'lidl',
      use: [],
      tag: '',
      custom: true,
    };
    commit({ ...state, extra: [...state.extra, item] });
    setAddValues((prev) => ({ ...prev, [key]: '' }));
    setAddErrors((prev) => ({ ...prev, [key]: false }));
    pendingFocusRef.current = '[id="add-' + key + '"]';
    toast(name + ' er tilføjet til listen');
  }

  function removeItem(id: string) {
    commit({
      ...state,
      extra: state.extra.filter((it) => it.id !== id),
      checked: state.checked.filter((c) => c !== id),
    });
    pendingFocusRef.current = '[data-add]';
  }

  function startBon(file: File | null) {
    window.clearTimeout(scanTimerRef.current);
    if (objUrlRef.current) {
      try {
        URL.revokeObjectURL(objUrlRef.current);
      } catch {
        /* already gone */
      }
      objUrlRef.current = null;
    }
    setBonLines(exampleLines().map((l) => ({ ...l, disc: l.disc ? { ...l.disc } : null })));
    setBonTotal(247);
    setTotalInput('247,00');
    setTotalError(false);
    setBonPhase('work');
    setShowResult(false);
    setFileLabel(file ? file.name : 'Eksempel-bon · Lidl Silkeborg');
    let url: string | null = null;
    if (file && /^image\//.test(file.type)) {
      try {
        url = URL.createObjectURL(file);
      } catch {
        url = null;
      }
    }
    objUrlRef.current = url;
    setPreviewUrl(url);
    setPreviewName(file ? file.name : '');
    setScanChip({ tone: '', text: 'Scanner…' });
    setScanRun((n) => n + 1);
    const rm = reducedMotionRef.current;
    setIsScanning(!rm);
    scanTimerRef.current = window.setTimeout(
      () => {
        setIsScanning(false);
        setShowResult(true);
      },
      rm ? 0 : 600,
    );
  }

  function resetBon() {
    window.clearTimeout(scanTimerRef.current);
    if (objUrlRef.current) {
      try {
        URL.revokeObjectURL(objUrlRef.current);
      } catch {
        /* already gone */
      }
      objUrlRef.current = null;
    }
    setPreviewUrl(null);
    setIsScanning(false);
    setShowResult(false);
    setBonPhase('idle');
    pendingFocusRef.current = '.drop';
  }

  function readTotal() {
    const v = parseTotal(totalInput);
    if (!isFinite(v) || v <= 0) {
      setTotalError(true);
      return;
    }
    setTotalError(false);
    const rounded = round2(v);
    setBonTotal(rounded);
    setTotalInput(fmt(rounded));
  }

  function setLineTo(index: number, to: 'plan' | 'misc') {
    setBonLines((prev) => prev.map((l, i) => (i === index ? { ...l, to } : l)));
  }

  function itemRow(it: ShopItem): ReactNode {
    const custom = !!it.custom;
    const uses =
      !custom && it.use && it.use.length ? (
        <span className="label muted">
          Bruges til ret {it.use.map((n) => '0' + n).join(' + ')}
        </span>
      ) : null;
    const tag = it.tag ? (
      <span className="chip" data-tone={it.tag === 'AVISTILBUD' ? 'ochre' : 'blue'}>
        {it.tag === 'AVISTILBUD' ? 'Avistilbud' : 'Prisbog'}
      </span>
    ) : null;
    return (
      <label className="item" key={it.id} style={{ position: 'relative' }}>
        <input
          className="sr"
          type="checkbox"
          data-item={it.id}
          checked={state.checked.indexOf(it.id) !== -1}
          onChange={(e) => toggleChecked(it.id, e.target.checked)}
        />
        <span className="check">
          <svg className="od-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <span className="item__main">
          <span className="item__name">{it.name}</span>
          <span className="item__meta">
            {it.qty ? <span className="label muted">{it.qty}</span> : null}
            {custom ? (
              <span className="label muted">Tilføjet af dig · ingen pris i prisbogen</span>
            ) : (
              uses
            )}
            {tag}
          </span>
        </span>
        <span className="item__price">
          {custom ? (
            <button
              type="button"
              className="label"
              data-remove={it.id}
              style={{ minHeight: 44, textDecoration: 'underline' }}
              aria-label={'Fjern ' + it.name}
              onClick={(e) => {
                e.preventDefault();
                removeItem(it.id);
              }}
            >
              Fjern
            </button>
          ) : (
            fmt(itemPrice(state, it as Item, state.store)) + ' kr'
          )}
        </span>
      </label>
    );
  }

  function groupBlock(g: { key: string; title: string; items: ShopItem[] }): ReactNode {
    const open = !closed[g.key];
    const n = g.items.filter((it) => state.checked.indexOf(it.id) !== -1).length;
    const countText = g.items.length ? n + ' af ' + g.items.length + ' i kurven' : 'Ingen varer endnu';
    const addBody = (
      <>
        {g.items.map(itemRow)}
        <div className="add">
          <label className="label muted" htmlFor={'add-' + g.key} style={{ gridColumn: '1 / -1' }}>
            Tilføj vare til {g.title}
          </label>
          <input
            id={'add-' + g.key}
            data-add={g.key}
            type="text"
            placeholder="fx citroner"
            autoComplete="off"
            aria-describedby={'adderr-' + g.key}
            aria-invalid={addErrors[g.key] || undefined}
            value={addValues[g.key] || ''}
            onChange={(e) => {
              const v = e.target.value;
              setAddValues((prev) => ({ ...prev, [g.key]: v }));
              if (addErrors[g.key]) setAddErrors((prev) => ({ ...prev, [g.key]: false }));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addItem(g.key);
              }
            }}
          />
          <button
            type="button"
            data-addbtn={g.key}
            aria-label={'Tilføj vare til ' + g.title}
            onClick={() => addItem(g.key)}
          >
            <ArrowIcon />
          </button>
          <p className="err" id={'adderr-' + g.key} style={{ gridColumn: '1 / -1' }} hidden={!addErrors[g.key]}>
            Skriv et varenavn, før du tilføjer.
          </p>
        </div>
      </>
    );
    return (
      <section className="dept" key={g.key}>
        <h3 style={{ margin: 0 }}>
          <button
            type="button"
            className="dept__head"
            data-toggle={g.key}
            aria-expanded={open}
            aria-controls={'g-' + g.key}
            onClick={() => toggleDept(g.key)}
          >
            <span className="od-field">
              <span className="dept__name">{g.title}</span>
              <span className="label muted" id={'cnt-' + g.key}>
                {countText}
              </span>
            </span>
            <ChevronIcon />
          </button>
        </h3>
        <div id={'g-' + g.key} hidden={!open}>
          {addBody}
        </div>
      </section>
    );
  }

  const groupsContent: ReactNode = kombi ? (
    <div className="groups groups--split">{groups.map(groupBlock)}</div>
  ) : (
    groups.map(groupBlock)
  );

  const chipNode: ReactNode = showResult ? (
    <span className="chip" data-tone={resultChip.tone}>
      {resultChip.text}
    </span>
  ) : scanChip ? (
    <span className="chip" data-tone={scanChip.tone || undefined}>
      {scanChip.text}
    </span>
  ) : null;

  return (
    <>
      <section className="emptyweek" data-when="new" aria-labelledby="emptyTitle">
        <h2 className="h2" id="emptyTitle">
          Ingen indkøbsliste endnu.
        </h2>
        <p>
          <span data-bind="week">Uge {state.week}</span> er ikke startet. Vælg butikker og hent ugens tilbud ind — så
          bliver listen lavet af de retter, du låser.
        </p>
        <a className="btn btn--ink" href="/uge/start">
          Start ugen
        </a>
      </section>

      <div className="split" data-when="started">
        <section aria-labelledby="listTitle">
          <div className="basket reveal">
            <div className="basket__line">
              <h2 className="label" id="listTitle">
                Indkøbsliste · <span data-bind="store-full">{STORES[state.store].full}</span>
              </h2>
              <p className="label">
                <span id="bCount">{inBasketItems.length}</span> af <span id="bAll">{allItems.length}</span> varer i
                kurven
              </p>
            </div>
            <p className="basket__sum">
              <span id="bSum">{fmt(basketSum)}</span> <small>KR</small>
            </p>
            <div className="bar" id="bBar" role="presentation" style={cssVars({ '--p': allItems.length ? inBasketItems.length / allItems.length : 0 })}>
              <i></i>
            </div>
          </div>
          <div id="groups" className="groups">
            {groupsContent}
            <section className="dept dept--pantry">
              <h3 style={{ margin: 0 }}>
                <button
                  type="button"
                  className="dept__head"
                  data-toggle="pantry"
                  aria-expanded={!closed.pantry}
                  aria-controls="g-pantry"
                  onClick={() => toggleDept('pantry')}
                >
                  <span className="od-field">
                    <span className="dept__name">Har hjemme</span>
                    <span className="label muted">{PANTRY.length} varer · tælles ikke med</span>
                  </span>
                  <ChevronIcon />
                </button>
              </h3>
              <ul id="g-pantry" hidden={!!closed.pantry}>
                {PANTRY.map((n) => (
                  <li
                    key={n}
                    className="item"
                    style={{ cursor: 'default', gridTemplateColumns: 'minmax(0,1fr) auto' }}
                  >
                    <span className="item__name">{n}</span>
                    <span className="label muted">På lager</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </section>

        <section className="receipt reveal" aria-labelledby="bonTitle">
          <div className="od-stack">
            <div className="receipt__meta">
              <p className="label muted">Kvitteringsafstemning</p>
              <a className="link receipt__back" href="/">
                Se ugens retter <ArrowIcon />
              </a>
            </div>
            <h2 className="receipt__title" id="bonTitle">
              Seneste bon
            </h2>
          </div>

          <div id="bonIdle" className="od-stack" style={cssVars({ '--od-gap': '12px' })} hidden={bonPhase !== 'idle'}>
            <button
              type="button"
              className={'drop' + (dragOver ? ' is-over' : '')}
              id="drop"
              onClick={() => fileInputRef.current?.click()}
              onDragEnter={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files && e.dataTransfer.files[0];
                if (f) startBon(f);
              }}
            >
              <span className="od-field">
                <span style={{ fontWeight: 500 }}>Slip din bon her, eller vælg en fil</span>
                <span className="label muted">JPG, PNG eller PDF</span>
              </span>
            </button>
            <input
              ref={fileInputRef}
              className="sr"
              type="file"
              id="file"
              accept="image/*,application/pdf"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const f = e.target.files && e.target.files[0];
                if (f) startBon(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="link"
              id="demoBon"
              onClick={() => startBon(null)}
            >
              Brug eksempel-bon fra Lidl <ArrowIcon />
            </button>
            <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
              Ingen bon scannet endnu. Upload ugens kvittering for at se, hvor meget der gik til madplanen.
            </p>
          </div>

          <div id="bonWork" className="od-stack" style={cssVars({ '--od-gap': '24px' })} hidden={bonPhase !== 'work'}>
            <div className={'scan' + (isScanning ? ' is-scanning' : '')} id="scan" key={scanRun}>
              <div id="preview">
                {previewUrl ? (
                  <img src={previewUrl} alt={'Forhåndsvisning af ' + previewName} />
                ) : (
                  <div className="scan__paper" role="img" aria-label="Forhåndsvisning af bon">
                    <i></i>
                    <i></i>
                    <i></i>
                    <i></i>
                    <i></i>
                    <i></i>
                    <i></i>
                    <i></i>
                  </div>
                )}
              </div>
              <span className="scan__line" aria-hidden="true"></span>
            </div>
            <div className="receipt__status" aria-live="polite">
              <p className="label muted od-truncate" id="bonFile">
                {fileLabel}
              </p>
              <span id="bonChip">{chipNode}</span>
            </div>

            <div id="bonResult" className="od-stack" style={cssVars({ '--od-gap': '24px' })} hidden={!showResult}>
              <div className="od-stack" style={cssVars({ '--od-gap': '12px' })}>
                <div className="splitbar" role="img" id="splitBar" aria-label={paint.ariaLabel}>
                  <i className="plan" style={{ flex: paint.planFlex }}></i>
                  <i className="misc" style={{ flex: paint.miscFlex }}></i>
                </div>
                <div className="splitlegend">
                  <div className="od-stat">
                    <p className="label">
                      Madplan · <span id="planPct">{paint.pct}</span> %
                    </p>
                    <p className="num">
                      <span id="planSum">{fmt(paint.plan)}</span> kr
                    </p>
                  </div>
                  <div className="od-stat">
                    <p className="label">
                      Diverse · <span id="miscPct">{paint.miscPct}</span> %
                    </p>
                    <p className="num">
                      <span id="miscSum">{fmt(paint.misc)}</span> kr
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <p className="label muted" style={{ paddingBottom: 8 }}>
                  Allokering · 14 varelinjer
                </p>
                <p className="line__sub line__sub--sum" id="discSummary">
                  {paint.summary}
                </p>
                <ul className="lines" id="lines">
                  {bonLines.map((l, i) => (
                    <li className="line" key={l.name + '-' + i} style={cssVars({ '--i': i })}>
                      <div className="line__name">
                        <span className="od-truncate">{l.name}</span>
                        {l.disc ? (
                          <span className="line__sub">
                            Liste {fmt(l.disc.list)} kr · {l.disc.label} −{fmt(l.disc.amount)}
                          </span>
                        ) : null}
                      </div>
                      <div className="seg" role="group" aria-label={'Fordel ' + l.name}>
                        <button
                          type="button"
                          data-line={i}
                          data-to="plan"
                          aria-pressed={l.to === 'plan'}
                          onClick={() => setLineTo(i, 'plan')}
                        >
                          Madplan
                        </button>
                        <button
                          type="button"
                          data-line={i}
                          data-to="misc"
                          aria-pressed={l.to === 'misc'}
                          onClick={() => setLineTo(i, 'misc')}
                        >
                          Diverse
                        </button>
                      </div>
                      <span className="num" style={{ textAlign: 'right' }}>
                        {fmt(l.price)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="totalfield">
                <label htmlFor="bonTotal" style={{ fontWeight: 500 }}>
                  Total på bon (kr)
                </label>
                <input
                  id="bonTotal"
                  type="text"
                  inputMode="decimal"
                  value={totalInput}
                  autoComplete="off"
                  aria-describedby="bonTotalErr"
                  aria-invalid={totalError || undefined}
                  onChange={(e) => setTotalInput(e.target.value)}
                  onBlur={readTotal}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      readTotal();
                    }
                  }}
                />
                <p className="err" id="bonTotalErr" hidden={!totalError}>
                  Skriv et beløb med tal, fx 247,00.
                </p>
              </div>
              <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
                Demo (prototype): linjerne er eksempel-data for Lidl Silkeborg — en uploadet fil bliver vist, men ikke aflæst.
              </p>
              <button
                type="button"
                className="btn btn--line"
                id="bonReset"
                style={{ justifySelf: 'start', alignSelf: 'flex-start' }}
                onClick={resetBon}
              >
                Scan en ny bon
              </button>
            </div>
          </div>
        </section>
      </div>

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
