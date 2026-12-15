// Shopping island (/indkoeb): renders the household's durable locked snapshot
// (#26), checks/adds/reorders lines through server actions and shows the
// changed-plan warning with an explicit "Opdatér indkøbslisten" button.
// Prices come from the household's own offers valid on the Danish today;
// unknown or ambiguous prices stay visibly unknown, never 0 and never demo.
// The receipt panel stays the clearly marked prototype example until #28.

"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DEPTS, PANTRY, STORES, round2, type StoreKey } from '../lib/gaffel-data';
import { fmt } from '../lib/gaffel-state';
import {
  bonPaint,
  chipFor,
  exampleLines,
  parseTotal,
  type BonLine,
} from '../lib/gaffel-shopping';
import { formatOre } from '../lib/live-plan';
import type { LiveFieldErrors, LiveShoppingLine, LiveWeekLoad } from '../lib/live-plan-store';
import type { ShoppingActions } from '../lib/live-actions';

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

function priceLabel(line: LiveShoppingLine): string {
  if (line.kind === 'extra') return 'Ukendt pris';
  return line.price.totalOre == null ? 'Ukendt pris' : `${formatOre(line.price.totalOre)} kr`;
}

function priceReason(line: LiveShoppingLine, today: string): string {
  if (line.kind === 'extra') return 'Tilføjet af dig · ingen pris i prisbogen';
  if (line.price.status === 'known') return '';
  switch (line.price.reason) {
    case 'no-offer':
      return 'Ingen gyldig pris i dag';
    case 'not-current':
      if (line.price.offer && line.price.offer.validFrom > today) {
        return `Tilbuddet er ikke aktivt endnu — gælder fra ${line.price.offer.validFrom}`;
      }
      return 'Tilbuddet er udløbet eller ikke gyldigt i dag';
    case 'offer-without-price':
      return 'Tilbuddet mangler pris';
    case 'ambiguous-offer':
      return 'Flere gyldige tilbud — prisen er ukendt';
    case 'ambiguous-amount':
      return 'Mængden kan ikke prissættes uden en kendt pakkestørrelse';
    default:
      return 'Ukendt pris';
  }
}

function sourceText(line: LiveShoppingLine): string {
  if (!line.price.offer) return '';
  const offer = line.price.offer;
  const source = offer.source === 'manual' ? 'manuel indtastning' : 'JSON-import';
  return `Kilde: ${source} · gyldig ${offer.validFrom}–${offer.validTo}`;
}

function weekPath(householdId: string, year: number, week: number): string {
  return `/uge/start?husstand=${encodeURIComponent(householdId)}&aar=${year}&uge=${week}`;
}

export function ShoppingView({
  initial,
  actions,
}: {
  initial: LiveWeekLoad;
  actions: ShoppingActions;
}) {
  const [data, setData] = useState<LiveWeekLoad>(initial);
  const [pending, setPending] = useState(false);
  const [closed, setClosed] = useState<Record<string, boolean>>({ pantry: true });
  const [addValues, setAddValues] = useState<Record<string, string>>({});
  const [addErrors, setAddErrors] = useState<Record<string, boolean>>({});
  const [refreshChecked, setRefreshChecked] = useState(false);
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
  const toastIdRef = useRef(0);
  const scanTimerRef = useRef(0);
  const objUrlRef = useRef<string | null>(null);
  const reducedMotionRef = useRef(false);

  const shopping = data.shopping;
  const lines = shopping.lines;
  const itemLines = lines.filter((l) => l.kind === 'item');
  const extraLines = lines.filter((l) => l.kind === 'extra');
  const storeKey = (data.store as StoreKey) in STORES ? (data.store as StoreKey) : 'lidl';
  const paint = bonPaint(bonLines);
  const resultChip = chipFor(bonTotal, paint.sum);
  const basketSumText =
    shopping.checkedTotalOre == null ? 'Ukendt' : formatOre(shopping.checkedTotalOre);
  const totalText = shopping.totalOre == null ? 'Ukendt' : formatOre(shopping.totalOre);
  const showAllergenPanel =
    data.allergen.selectedAllergens.length > 0 &&
    (data.allergen.blockedRefresh || data.allergen.requiresRefreshConfirmation);

  useEffect(() => {
    setData(initial);
    setRefreshChecked(false);
  }, [initial]);

  useEffect(() => {
    setRefreshChecked(false);
  }, [data.allergen.refreshFingerprint, data.allergen.requiresRefreshConfirmation]);

  useEffect(() => {
    document.body.dataset.weekStatus = data.status;
    document.body.dataset.store = data.store;
    return () => {
      delete document.body.dataset.weekStatus;
      delete document.body.dataset.store;
    };
  }, [data.status, data.store]);

  function toast(msg: string) {
    const id = ++toastIdRef.current;
    setToasts((t) => [...t, { id, msg, out: false }]);
    window.setTimeout(() => setToasts((t) => t.map((x) => (x.id === id ? { ...x, out: true } : x))), 3600);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600 + 240);
  }

  function errorText(errors: LiveFieldErrors): string {
    return Object.values(errors).filter(Boolean).join(' ') || 'Handlingen kunne ikke gennemføres.';
  }

  useEffect(() => {
    reducedMotionRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.documentElement.classList.add('js');
    document.documentElement.classList.add('is-ready');
  }, []);

  function clearPreviewObjectUrl() {
    if (!objUrlRef.current) return;
    try {
      URL.revokeObjectURL(objUrlRef.current);
    } catch {
      /* already gone */
    }
    objUrlRef.current = null;
  }

  useEffect(() => {
    window.clearTimeout(scanTimerRef.current);
    clearPreviewObjectUrl();
  }, []);

  async function toggleChecked(identity: string, checked: boolean) {
    if (pending) return;
    setPending(true);
    const result = await actions.setShoppingLineChecked({
      year: data.year,
      week: data.week,
      identity,
      checked,
    });
    setPending(false);
    if (result.ok) setData(result.state);
    else toast(errorText(result.fieldErrors));
  }

  async function addExtra(dept: string) {
    if (pending) return;
    const name = (addValues[dept] || '').trim();
    if (!name) {
      setAddErrors((prev) => ({ ...prev, [dept]: true }));
      document.getElementById('add-' + dept)?.focus();
      return;
    }
    const randomId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `x-${crypto.randomUUID()}`
        : `x-${Date.now()}-${Math.round(Math.random() * 1e6)}`;
    setPending(true);
    const result = await actions.addShoppingExtra({
      year: data.year,
      week: data.week,
      id: randomId,
      name,
      dept,
      at: data.store === 'kombi' ? dept : data.store,
    });
    setPending(false);
    if (result.ok) {
      setData(result.state);
      setAddValues((prev) => ({ ...prev, [dept]: '' }));
      setAddErrors((prev) => ({ ...prev, [dept]: false }));
      toast(name + ' er tilføjet til listen');
    } else {
      toast(errorText(result.fieldErrors));
    }
  }

  async function removeExtra(id: string) {
    if (pending) return;
    setPending(true);
    const result = await actions.removeShoppingExtra({
      year: data.year,
      week: data.week,
      id,
    });
    setPending(false);
    if (result.ok) setData(result.state);
    else toast(errorText(result.fieldErrors));
  }

  async function moveLine(identity: string, delta: number) {
    if (pending) return;
    const index = lines.findIndex((l) => l.identity === identity);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= lines.length) return;
    const ordered = lines.map((l) => l.identity);
    const [moved] = ordered.splice(index, 1);
    ordered.splice(target, 0, moved);
    setPending(true);
    const result = await actions.reorderShoppingLines({
      year: data.year,
      week: data.week,
      orderedIdentities: ordered,
    });
    setPending(false);
    if (result.ok) setData(result.state);
    else toast(errorText(result.fieldErrors));
  }

  async function refreshList() {
    if (pending) return;
    if (data.allergen.blockedRefresh) {
      toast('Indkøbslisten kan ikke opdateres, mens en ret indeholder et valgt allergen. Fjern eller vælg en anden ret.');
      return;
    }
    if (data.allergen.requiresRefreshConfirmation && !refreshChecked) {
      toast('Bekræft manuelt, at du har kontrolleret ingredienser og varedeklaration for de ukendte retter.');
      document.getElementById('allergenRefreshCheck')?.focus();
      return;
    }
    setPending(true);
    const result = await actions.refreshShoppingList({
      year: data.year,
      week: data.week,
      ...(data.allergen.requiresRefreshConfirmation
        ? {
            allergenConfirmation: {
              confirmed: true,
              fingerprint: data.allergen.refreshFingerprint ?? '',
            },
          }
        : {}),
    });
    setPending(false);
    setRefreshChecked(false);
    if (result.ok) {
      setData(result.state);
      toast(
        data.allergen.requiresRefreshConfirmation
          ? 'Indkøbslisten er opdateret efter manuel kontrol'
          : 'Indkøbslisten er opdateret ud fra den aktuelle madplan',
      );
    } else {
      toast(errorText(result.fieldErrors));
    }
  }

  function toggleDept(key: string) {
    setClosed((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function startBon(file: File | null) {
    window.clearTimeout(scanTimerRef.current);
    clearPreviewObjectUrl();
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
    clearPreviewObjectUrl();
    setPreviewUrl(null);
    setIsScanning(false);
    setShowResult(false);
    setBonPhase('idle');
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

  function itemRow(line: LiveShoppingLine, index: number): ReactNode {
    const custom = line.kind === 'extra';
    const uses =
      !custom && line.sourceRecipeNames.length > 0 ? (
        <span className="label muted">Bruges til {line.sourceRecipeNames.join(' + ')}</span>
      ) : null;
    const source = sourceText(line);
    const reason = priceReason(line, data.today);
    return (
      <label className="item" key={line.rowId} style={{ position: 'relative' }}>
        <input
          className="sr"
          type="checkbox"
          data-item={line.identity}
          checked={line.checked}
          disabled={pending}
          onChange={(e) => void toggleChecked(line.identity, e.target.checked)}
        />
        <span className="check">
          <svg className="od-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <span className="item__main">
          <span className="item__name">{line.name}</span>
          <span className="item__meta">
            <span className="label muted">{line.qtyText}</span>
            {uses}
            {custom ? <span className="label muted">Tilføjet af dig</span> : null}
            {source ? <span className="label muted">{source}</span> : null}
            {reason ? <span className="label muted">{reason}</span> : null}
            <span className="label muted" style={{ display: 'inline-flex', gap: 4 }}>
              <button
                type="button"
                className="label"
                style={{ minHeight: 44, minWidth: 44, textDecoration: 'underline' }}
                aria-label={`Flyt ${line.name} op`}
                disabled={pending || index === 0}
                onClick={(e) => {
                  e.preventDefault();
                  void moveLine(line.identity, -1);
                }}
              >
                ↑
              </button>
              <button
                type="button"
                className="label"
                style={{ minHeight: 44, minWidth: 44, textDecoration: 'underline' }}
                aria-label={`Flyt ${line.name} ned`}
                disabled={pending || index === lines.length - 1}
                onClick={(e) => {
                  e.preventDefault();
                  void moveLine(line.identity, 1);
                }}
              >
                ↓
              </button>
            </span>
          </span>
        </span>
        <span className="item__price" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          <span>{priceLabel(line)}</span>
          {custom ? (
            <button
              type="button"
              className="label"
              data-remove={line.identity}
              style={{ minHeight: 44, textDecoration: 'underline' }}
              aria-label={'Fjern ' + line.name}
              disabled={pending}
              onClick={(e) => {
                e.preventDefault();
                void removeExtra(line.identity);
              }}
            >
              Fjern
            </button>
          ) : null}
        </span>
      </label>
    );
  }

  function extraDeptGroup(dept: string): ReactNode {
    const title = DEPTS[dept];
    const items = extraLines.filter((line) => line.dept === dept);
    const open = !closed[dept];
    const checkedIn = items.filter((it) => it.checked).length;
    const countText = items.length
      ? `${checkedIn} af ${items.length} i kurven`
      : 'Ingen egne varer endnu';
    return (
      <section className="dept" key={dept}>
        <h3 style={{ margin: 0 }}>
          <button
            type="button"
            className="dept__head"
            data-toggle={dept}
            aria-expanded={open}
            aria-controls={'g-' + dept}
            onClick={() => toggleDept(dept)}
          >
            <span className="od-field">
              <span className="dept__name">{title}</span>
              <span className="label muted" id={'cnt-' + dept}>
                {countText}
              </span>
            </span>
            <ChevronIcon />
          </button>
        </h3>
        <div id={'g-' + dept} hidden={!open}>
          {items.map((line) => itemRow(line, lines.findIndex((l) => l.identity === line.identity)))}
          <div className="add">
            <label className="label muted" htmlFor={'add-' + dept} style={{ gridColumn: '1 / -1' }}>
              Tilføj vare til {title}
            </label>
            <input
              id={'add-' + dept}
              data-add={dept}
              type="text"
              placeholder="fx citroner"
              autoComplete="off"
              aria-describedby={'adderr-' + dept}
              aria-invalid={addErrors[dept] || undefined}
              value={addValues[dept] || ''}
              onChange={(e) => {
                const v = e.target.value;
                setAddValues((prev) => ({ ...prev, [dept]: v }));
                if (addErrors[dept]) setAddErrors((prev) => ({ ...prev, [dept]: false }));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void addExtra(dept);
                }
              }}
            />
            <button
              type="button"
              data-addbtn={dept}
              disabled={pending}
              aria-label={'Tilføj vare til ' + title}
              onClick={() => void addExtra(dept)}
            >
              <ArrowIcon />
            </button>
            <p className="err" id={'adderr-' + dept} style={{ gridColumn: '1 / -1' }} hidden={!addErrors[dept]}>
              Skriv et varenavn, før du tilføjer.
            </p>
          </div>
        </div>
      </section>
    );
  }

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
      {!shopping.locked ? (
        <section className="emptyweek" aria-labelledby="emptyTitle">
          <h2 className="h2" id="emptyTitle">
            Ingen indkøbsliste endnu.
          </h2>
          <p>
            Uge {data.week} ({data.year}) er ikke låst. Vælg aftener og egne retter i ugestarten, og
            lås ugen — så bliver listen et fast snapshot, du kan tage med i butikken.
          </p>
          <a className="btn btn--ink" href={weekPath(data.household.id, data.year, data.week)}>
            Start ugen
          </a>
        </section>
      ) : null}

      <div className="split" hidden={!shopping.locked}>
        <section aria-labelledby="listTitle">
          {showAllergenPanel ? (
            <div
              className="rec__notice"
              role={data.allergen.blockedRefresh ? 'alert' : 'status'}
              style={{ marginBottom: 'var(--s5)' }}
              data-allergen-panel={data.allergen.blockedRefresh ? 'conflict' : 'unknown'}
            >
              <p className="label">
                {data.allergen.blockedRefresh
                  ? 'Allergenkonflikt i madplanen'
                  : 'Ukendt allergenstatus — manuel kontrol påkrævet'}
              </p>
              {data.allergen.blockedRefresh ? (
                <>
                  <p>Indkøbslisten er bevaret, men kan ikke opdateres, mens en ret indeholder et valgt allergen:</p>
                  <ul>
                    {data.allergen.conflicts.map((item) => (
                      <li key={`${item.dayKey}-${item.recipeId}`}>
                        <strong>{item.recipeName}:</strong> {item.warning}
                      </li>
                    ))}
                  </ul>
                  <p>Fjern retten eller vælg en anden egen opskrift i ugen, og opdatér derefter indkøbslisten.</p>
                </>
              ) : (
                <>
                  <p>Indkøbslisten kan opdateres, men kræver en aktiv manuel kontrol før hver opdatering:</p>
                  <ul>
                    {data.allergen.unknowns.map((item) => (
                      <li key={`${item.dayKey}-${item.recipeId}`}>
                        <strong>{item.recipeName}:</strong> {item.warning}
                      </li>
                    ))}
                  </ul>
                  {shopping.changedPlan ? (
                    <p>Madplanen er ændret siden låsningen — dine kryds og ekstra varer bevares ved opdatering.</p>
                  ) : null}
                  <label htmlFor="allergenRefreshCheck" style={{ display: 'flex', gap: 'var(--s2)', alignItems: 'flex-start', minHeight: 44 }}>
                    <input
                      id="allergenRefreshCheck"
                      type="checkbox"
                      checked={refreshChecked}
                      disabled={pending}
                      onChange={(e) => setRefreshChecked(e.target.checked)}
                    />
                    <span>
                      Jeg har manuelt kontrolleret ingredienser og varedeklaration for de ukendte retter.
                      Bekræftelsen gælder kun denne opdatering og gemmes ikke.
                    </span>
                  </label>
                  <p>
                    <button
                      type="button"
                      className="btn btn--ink btn--small"
                      disabled={pending || !refreshChecked}
                      aria-busy={pending || undefined}
                      aria-describedby="allergenRefreshCheck"
                      onClick={() => void refreshList()}
                    >
                      {pending ? 'Opdaterer …' : 'Opdatér indkøbslisten'}
                    </button>
                  </p>
                </>
              )}
              <p className="mononote">
                Valgte allergener: {data.allergen.selectedAllergens.join(', ')}. Kontrollér altid
                varedeklaration og risiko for krydskontaminering.
              </p>
            </div>
          ) : null}
          {shopping.changedPlan && !showAllergenPanel ? (
            <div className="rec__notice" role="status" style={{ marginBottom: 'var(--s5)' }}>
              <p className="label">Madplanen er ændret</p>
              <p>
                Indkøbslisten er fra da ugen blev låst. Dine kryds og ekstra varer er bevaret — tryk
                for at opdatere listen ud fra den aktuelle madplan.
              </p>
              <p>
                <button
                  type="button"
                  className="btn btn--ink btn--small"
                  disabled={pending}
                  aria-busy={pending || undefined}
                  onClick={() => void refreshList()}
                >
                  {pending ? 'Opdaterer …' : 'Opdatér indkøbslisten'}
                </button>
              </p>
            </div>
          ) : null}
          <div className="basket reveal">
            <div className="basket__line">
              <h2 className="label" id="listTitle">
                Indkøbsliste · <span data-bind="store-full">{STORES[storeKey].full}</span>
              </h2>
              <p className="label">
                <span id="bCount">{shopping.checkedCount}</span> af <span id="bAll">{lines.length}</span> varer i
                kurven
              </p>
            </div>
            <p className="basket__sum">
              <span id="bSum">{basketSumText}</span> <small>KR</small>
            </p>
            <p className="label muted">
              Samlet pris for hele listen: {totalText} kr · {shopping.unknownCount} linje
              {shopping.unknownCount === 1 ? '' : 'r'} med ukendt pris
            </p>
            <div
              className="bar"
              id="bBar"
              role="presentation"
              style={cssVars({ '--p': lines.length ? shopping.checkedCount / lines.length : 0 })}
            >
              <i></i>
            </div>
          </div>
          <div id="groups" className="groups">
            {itemLines.length > 0 ? (
              <section className="dept dept--pantry" key="madplan">
                <h3 style={{ margin: 0 }}>
                  <button
                    type="button"
                    className="dept__head"
                    data-toggle="madplan"
                    aria-expanded={!closed.madplan}
                    aria-controls="g-madplan"
                    onClick={() => toggleDept('madplan')}
                  >
                    <span className="od-field">
                      <span className="dept__name">Madplan</span>
                      <span className="label muted">
                        {itemLines.filter((it) => it.checked).length} af {itemLines.length} i kurven
                      </span>
                    </span>
                    <ChevronIcon />
                  </button>
                </h3>
                <div id="g-madplan" hidden={!!closed.madplan}>
                  {itemLines.map((line) => itemRow(line, lines.findIndex((l) => l.identity === line.identity)))}
                </div>
              </section>
            ) : null}
            {Object.keys(DEPTS).map((dept) => extraDeptGroup(dept))}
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
              <a className="link receipt__back" href={`/?husstand=${encodeURIComponent(data.household.id)}&aar=${data.year}&uge=${data.week}`}>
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
            <button type="button" className="link" id="demoBon" onClick={() => startBon(null)}>
              Brug eksempel-bon fra Lidl <ArrowIcon />
            </button>
            <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
              Ingen bon scannet endnu. Upload ugens kvittering for at se, hvor meget der gik til
              madplanen. Eksempel-bonen er prototype-data (manuel rigtig bon kommer i #28).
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
                  Allokering · {bonLines.length} varelinjer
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
                Demo (prototype): linjerne er eksempel-data for Lidl Silkeborg — en uploadet fil bliver
                vist, men ikke aflæst. Manuel rigtig bon kommer i #28.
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
