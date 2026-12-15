// Week start island (/uge/start): four steps on top of the household's
// durable plan (#26). It selects one or more nights (all seven weekdays),
// one own recipe per selected night, stores and optional household offers,
// then locks the week into an atomic shopping snapshot and redirects to
// /indkoeb with explicit ISO year/week. No AI, no prototype seed/prices,
// no localStorage; offers come from the household's own validated rows.

"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { FLYERS, STATUS, STORES, type StoreKey } from '../lib/gaffel-data';
import { household } from '../lib/gaffel-state';
import {
  WEEKDAYS,
  dayDef,
  formatOre,
  isWeekdayKey,
  normalizeDays,
  shiftIsoWeek,
} from '../lib/live-plan';
import type { LiveFieldErrors, LiveWeekLoad } from '../lib/live-plan-store';
import {
  summarizeOffers,
  statusOf,
  offerIdentity,
  type Offer,
} from '../lib/tilbud/model';
import {
  canGenerateFromOffers,
  offersInWeekRange,
  plannedWeekRange,
  validateZip,
  withRealOffers,
} from '../lib/gaffel-weekflow';
import type { WeekState } from '../lib/gaffel-state';
import type { WeekStartActions } from '../lib/live-actions';

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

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

function ArrowIcon() {
  return (
    <IconWrap>
      <path d="M4 12h15M13 6l6 6-6 6" />
    </IconWrap>
  );
}

interface ToastItem {
  id: number;
  msg: string;
  out: boolean;
}

const STEP_TITLES = ['Ugen', 'Butikker & aviser', 'Dine tilbud', 'Forslag'];

function weekPath(householdId: string, year: number, week: number): string {
  return `/uge/start?husstand=${encodeURIComponent(householdId)}&aar=${year}&uge=${week}`;
}

function shoppingPath(householdId: string, year: number, week: number): string {
  return `/indkoeb?husstand=${encodeURIComponent(householdId)}&aar=${year}&uge=${week}`;
}

function derivedStore(stores: string[], current: string): string {
  if (current && current !== 'kombi' && stores.includes(current)) return current;
  if (current === 'kombi' && stores.length > 2) return 'kombi';
  if (stores.includes('rema') && !stores.includes('lidl')) return 'rema';
  return 'lidl';
}

export function WeekStartView({
  seedSetup,
  seed46,
  seed,
  offers = [],
  householdId = null,
  householdCount = 0,
  live,
  year,
  week,
  actions,
}: {
  seedSetup?: unknown;
  seed46?: unknown;
  seed?: unknown;
  offers?: Offer[];
  householdId?: string | null;
  householdCount?: number;
  live: LiveWeekLoad;
  year?: number;
  week?: number;
  actions: WeekStartActions;
}) {
  const router = useRouter();
  const [data, setData] = useState<LiveWeekLoad>(live);
  const [cur, setCur] = useState(0);
  const [max, setMax] = useState(0);
  const [readSig, setReadSig] = useState('');
  const [dayError, setDayError] = useState(false);
  const [zip, setZip] = useState(live.setup.zip || '');
  const [zipError, setZipError] = useState('');
  const [swapping, setSwapping] = useState<string | null>(null);
  const [doneVisible, setDoneVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [lockChecked, setLockChecked] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(0);

  /* Explicit household/week props from the server render; the live data is
     the only source of truth (seed props are accepted only for the ported
     page contract and are never read as data). */
  const activeHouseholdId = householdId || data.household.id;
  const activeYear = year ?? data.year;
  const activeWeek = week ?? data.week;
  const setup = data.setup;
  const days = data.days;
  const sel = data.stores;
  const lockedWeek = data.status === 'locked';
  const sig = activeWeek + '|' + sel.join(',');
  const recipeOptions = data.ownRecipes.filter((r) => !r.example);
  const storeKey = (data.store as StoreKey) in STORES ? (data.store as StoreKey) : 'lidl';

  /* Compatibility shell for the ported weekflow helpers: only live week
     number/status/offers are carried, no seed prices. */
  const weekState: WeekState = {
    week: activeWeek,
    weekStatus: data.status,
    days,
    stores: sel,
    offers: {},
    store: data.store as StoreKey,
    pick: {},
    recipe: {},
    lock: {},
    kept: {},
    checked: [],
    extra: [],
    news: '',
  };
  /* The legacy helper plannedWeekRange(weekState.week) had no explicit ISO
     year; the live view passes the explicit year below so weeks across New
     Year stay exact. */
  const plannedRange = plannedWeekRange(weekState.week, activeYear);
  const plannedOffers = offersInWeekRange(offers, plannedRange);
  const offerSummary = summarizeOffers(plannedOffers, plannedRange);
  const realOffersState = withRealOffers(weekState, plannedOffers, plannedRange);
  const hasCurrentOffers = offerSummary.current.length > 0;
  const hasSelectedAllergens = data.allergen.selectedAllergens.length > 0;
  const tilbudHref = householdId ? `/tilbud?husstand=${encodeURIComponent(householdId)}` : '/tilbud';
  const readEstimate =
    plannedOffers.length === 0
      ? 'Ingen aktuelle tilbud — ugen kan planlægges uden tilbud.'
      : offerSummary.current.length > 0
        ? `${offerSummary.current.length} aktuelle tilbud fra det, du selv har hentet ind.`
        : 'Ingen aktuelle tilbud — dine tilbud er udløbet eller mangler pris.';
  const kidLabel = setup.kidName || '';
  void seedSetup;
  void seed46;
  void seed;
  void realOffersState;

  useEffect(() => {
    setData(live);
    setZip(live.setup.zip || '');
    setCur(0);
    setMax(0);
    setReadSig('');
    setSwapping(null);
    setDoneVisible(false);
    setLockChecked(false);
  }, [live]);

  useEffect(() => {
    setLockChecked(false);
  }, [data.allergen.lockFingerprint, data.allergen.requiresLockConfirmation]);

  useEffect(() => {
    document.body.dataset.weekStatus = data.status;
    document.body.dataset.store = data.store;
    return () => {
      delete document.body.dataset.weekStatus;
      delete document.body.dataset.store;
    };
  }, [data.status, data.store]);

  useEffect(() => {
    document.documentElement.classList.add('js');
    document.documentElement.classList.add('is-ready');
    if (reducedMotion()) {
      document.querySelectorAll('.reveal, .mask-io').forEach((el) => el.classList.add('is-in'));
    }
  }, []);

  useEffect(() => {
    if (days.length >= 1) setDayError(false);
  }, [days]);

  function toast(msg: string) {
    const id = ++toastIdRef.current;
    setToasts((t) => [...t, { id, msg, out: false }]);
    window.setTimeout(() => setToasts((t) => t.map((x) => (x.id === id ? { ...x, out: true } : x))), 3600);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600 + 240);
  }

  function errorText(errors: LiveFieldErrors): string {
    return Object.values(errors).filter(Boolean).join(' ') || 'Handlingen kunne ikke gennemføres.';
  }

  async function persistSettings(nextDays: string[], nextStores: string[], remember = false): Promise<void> {
    if (pending) return;
    setPending(true);
    const result = await actions.savePlanSettings({
      year: activeYear,
      week: activeWeek,
      days: nextDays,
      stores: nextStores,
      store: derivedStore(nextStores, data.store),
      remember,
    });
    setPending(false);
    if (result.ok) {
      setData(result.state);
    } else {
      toast(errorText(result.fieldErrors));
    }
  }

  function toggleDay(key: string) {
    if (pending) return;
    const has = days.includes(key as LiveWeekLoad['days'][number]);
    const next = has ? days.filter((d) => d !== key) : [...days, key];
    const ordered = normalizeDays(next);
    if (ordered.length === 0) {
      setDayError(true);
      toast('Vælg mindst én aften.');
      return;
    }
    setDayError(false);
    setData((prev) => ({ ...prev, days: ordered }));
    void persistSettings(ordered, sel);
  }

  function toggleStore(k: string, checked: boolean) {
    if (pending) return;
    const next = Object.keys(FLYERS).filter((x) => (x === k ? checked : sel.includes(x)));
    setData((prev) => ({ ...prev, stores: next }));
    void persistSettings(days, next);
  }

  function changeWeek(delta: number) {
    const next = shiftIsoWeek(activeYear, activeWeek, delta);
    router.push(weekPath(activeHouseholdId, next.year, next.week));
  }

  async function chooseDayRecipe(dayKey: string, recipeId: string) {
    if (pending || !isWeekdayKey(dayKey)) return;
    setSwapping(null);
    if (!recipeId) {
      setPending(true);
      const removed = await actions.removePlanDish({
        year: activeYear,
        week: activeWeek,
        dayKey,
      });
      setPending(false);
      if (removed.ok) setData(removed.state);
      else toast(errorText(removed.fieldErrors));
      return;
    }
    setPending(true);
    const result = await actions.choosePlanRecipe({
      year: activeYear,
      week: activeWeek,
      recipeId,
      dayKey,
    });
    setPending(false);
    if (result.ok) {
      setData(result.state);
      const rec = result.state.ownRecipes.find((r) => r.id === recipeId);
      toast(`${dayDef(dayKey as LiveWeekLoad['days'][number]).full} er sat til “${rec?.name ?? 'ret'}”`);
    } else {
      toast(errorText(result.fieldErrors));
    }
  }

  function go(i: number) {
    if (pending) return;
    if (i > cur) {
      if (cur === 0 && days.length === 0) {
        setDayError(true);
        return;
      }
      if (cur === 1) {
        const zipErr = validateZip(zip);
        if (zipErr) {
          setZipError(zipErr);
          document.getElementById('zip')?.focus();
          return;
        }
      }
    }
    setCur(i);
    setMax((m) => Math.max(m, i));
    if (i === 2 && readSig !== sig) setReadSig(sig);
  }

  function gen(mode: 'foreslaa' | 'overrask' | 'avis') {
    if (!canGenerateFromOffers(mode, offerSummary.current.length)) {
      toast('Ingen aktuelle tilbud — “Ud fra tilbud” er deaktiveret, indtil du indtaster eller importerer tilbud.');
      return;
    }
    toast('Vælg dine egne retter til hver valgt aften herunder — gaffel foreslår ikke retter med AI.');
  }

  async function handleLock() {
    if (pending) return;
    if (days.length === 0) {
      setDayError(true);
      return;
    }
    const zipErr = validateZip(zip);
    if (zipErr) {
      setZipError(zipErr);
      setCur(1);
      return;
    }
    if (data.allergen.blockedLock) {
      toast('Ugen kan ikke låses, mens en valgt ret indeholder et valgt allergen. Fjern eller vælg en anden ret.');
      return;
    }
    if (data.allergen.requiresLockConfirmation && !lockChecked) {
      toast('Bekræft manuelt, at du har kontrolleret ingredienser og varedeklaration for de ukendte retter.');
      document.getElementById('allergenLockCheck')?.focus();
      return;
    }
    setPending(true);
    const result = await actions.lockPlanWeek({
      year: activeYear,
      week: activeWeek,
      ...(data.allergen.requiresLockConfirmation
        ? {
            allergenConfirmation: {
              confirmed: true,
              fingerprint: data.allergen.lockFingerprint ?? '',
            },
          }
        : {}),
    });
    setPending(false);
    setLockChecked(false);
    if (!result.ok) {
      toast(errorText(result.fieldErrors));
      return;
    }
    setData(result.state);
    setDoneVisible(true);
    router.push(shoppingPath(activeHouseholdId, activeYear, activeWeek));
  }

  function renderRecipeSelect(dayKey: string, dish: LiveWeekLoad['dishes'][number] | undefined): ReactNode {
    const currentId = dish && recipeOptions.some((r) => r.id === dish.recipeId) ? dish.recipeId : '';
    return (
      <div className="pick__act" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--s2)' }}>
        <label className="sr" htmlFor={`live-day-${dayKey}`}>
          Egen opskrift til {dayDef(dayKey as LiveWeekLoad['days'][number]).full}
        </label>
        <select
          className="pick__day"
          id={`live-day-${dayKey}`}
          value={currentId}
          disabled={pending}
          onChange={(e) => void chooseDayRecipe(dayKey, e.target.value)}
        >
          <option value="">Vælg egen opskrift</option>
          {recipeOptions.map((rec) => (
            <option key={rec.id} value={rec.id} disabled={rec.allergen.blocked}>
              {rec.name}
              {rec.allergen.decision === 'conflict'
                ? ' — konflikt med valgt allergen'
                : rec.allergen.requiresManualCheck
                  ? ' — ukendt, kræver manuel kontrol'
                  : ''}
            </option>
          ))}
        </select>
        {dish ? (
          <button
            type="button"
            className="btn btn--line btn--small"
            disabled={pending}
            onClick={() => void chooseDayRecipe(dayKey, '')}
          >
            Fjern ret
          </button>
        ) : null}
        {recipeOptions.length === 0 ? (
          <a className="link" href="/opskrifter/ny">
            Skriv en egen opskrift
          </a>
        ) : null}
      </div>
    );
  }

  function renderSuggestion(dayKey: LiveWeekLoad['days'][number]): ReactNode {
    const day = dayDef(dayKey);
    const dish = data.dishes.find((d) => d.dayKey === dayKey);
    const rec = dish ? data.ownRecipes.find((r) => r.id === dish.recipeId) : undefined;
    return (
      <li className="sugg" key={dayKey}>
        <span className="label">{day.short}</span>
        <div className="sugg__main">
          <h3 className="sugg__name">
            {dish ? (
              <a href={`/opskrifter/${encodeURIComponent(dish.recipeId)}`}>{dish.recipeName}</a>
            ) : (
              'Ingen ret valgt endnu'
            )}
          </h3>
          <p className="sugg__note">
            <span className="label">Til {kidLabel || 'husstanden'}</span>{' '}
            {rec ? `${rec.servings} portioner · ${rec.minutes} min · ${rec.ingredients.length} ingredienser` : 'Vælg en af jeres egne opskrifter.'}
          </p>
          {dish ? (
            <p className="mononote">
              Egen opskrift
              {dish.priceOre == null ? ' · Ukendt pris ud fra husstandens tilbud' : ` · ${formatOre(dish.priceOre)} kr`}
            </p>
          ) : null}
          {dish && rec && rec.allergen.decision === 'conflict' ? (
            <p className="err" role="alert" data-allergen="conflict">
              {rec.allergen.warning}
            </p>
          ) : null}
          {dish && rec && rec.allergen.decision === 'unknown' ? (
            <p className="mononote" role="status" data-allergen="unknown">
              {rec.allergen.warning}
            </p>
          ) : null}
          {renderRecipeSelect(dayKey, dish)}
        </div>
        <p className="sugg__price">
          <span>{dish?.priceOre == null ? 'Ukendt' : formatOre(dish.priceOre)}</span> kr
        </p>
      </li>
    );
  }

  const vsRema = data.store !== 'rema' && sel.includes('rema');
  const pricing = data.plannedPricing;
  const pricingUnknown = pricing.totalOre == null && pricing.lines.length > 0;
  const estimateText =
    pricing.totalOre == null
      ? pricing.lines.length === 0
        ? 'Ingen varer endnu'
        : `Ukendt samlet pris · ${pricing.unknownCount} linje${pricing.unknownCount === 1 ? '' : 'r'} uden kendt pris`
      : `${formatOre(pricing.totalOre)} kr`;

  const stepBodies: ReactNode[] = [
    /* 01 · Ugen */
    <>
      <div className="weekpick" role="group" aria-label="Vælg uge">
        <button
          type="button"
          className="roundbtn"
          id="wkPrev"
          aria-label="Forrige uge"
          onClick={() => changeWeek(-1)}
        >
          <IconWrap>
            <path d="M15 6l-6 6 6 6" />
          </IconWrap>
        </button>
        <div className="od-field" aria-live="polite">
          <span className="weekpick__no" data-bind="week">
            Uge {activeWeek} · {activeYear}
          </span>
          <span className="label muted">
            {data.range.from}–{data.range.to} · <span data-bind="week-status">{STATUS[data.status]}</span>
          </span>
        </div>
        <button
          type="button"
          className="roundbtn"
          id="wkNext"
          aria-label="Næste uge"
          onClick={() => changeWeek(1)}
        >
          <IconWrap>
            <path d="M9 6l6 6-6 6" />
          </IconWrap>
        </button>
      </div>
      <p className="err" id="lockedMsg" hidden={!lockedWeek} role={lockedWeek ? 'status' : undefined}>
        Denne uge er allerede låst. Ændringer i planen bevarer indkøbslisten og dine kryds, indtil
        du vælger “Opdatér indkøbslisten” på indkøbssiden.
      </p>
      <div className="group">
        <p className="label" id="daysLabel">
          Hvilke aftener (vælg 1–7)
        </p>
        <div className="daychips" id="days" role="group" aria-labelledby="daysLabel">
          {WEEKDAYS.map((d) => (
            <button
              key={d.key}
              type="button"
              className="daychip"
              data-day={d.key}
              aria-pressed={days.includes(d.key)}
              disabled={pending}
              onClick={() => toggleDay(d.key)}
            >
              {d.short}
            </button>
          ))}
        </div>
        <p className="err" id="dayErr" hidden={!dayError}>
          Vælg mindst én aften, så der er en uge at planlægge.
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
        <button type="button" className="btn btn--ink" data-next="1" id="next0" disabled={pending} onClick={() => go(1)}>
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
            const storeCurrent = offerSummary.current.filter((offer) => offer.store === k).length;
            const demoShopDisabled =
              !hasCurrentOffers && sel.length > 0 && !sel.includes(k) && !!FLYERS[k].live;
            let statusText: string;
            if (storeCurrent > 0) {
              statusText = `${storeCurrent} aktuelle tilbud · fra husstandens egne tilbud`;
            } else if (demoShopDisabled) {
              statusText = 'demoavis deaktiveret — ingen aktuelle tilbud';
            } else if (FLYERS[k].day) {
              statusText = (sel.indexOf(k) !== -1 ? 'venter til ' : 'kommer ') + FLYERS[k].day;
            } else {
              statusText = 'ingen aktuelle tilbud i denne butik';
            }
            return (
              <label className="opt" key={k}>
                <input
                  type="checkbox"
                  name="wstore"
                  value={k}
                  checked={sel.indexOf(k) !== -1}
                  disabled={pending || demoShopDisabled}
                  aria-describedby={demoShopDisabled ? 'noOffersNote' : undefined}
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
                    Avis uge {activeWeek} · <span data-flyer={k}>{statusText}</span>
                  </small>
                </span>
              </label>
            );
          })}
        </div>
        {!hasCurrentOffers ? (
          <p className="mononote" id="noOffersNote">
            Ingen aktuelle tilbud: demo-butikkerne er deaktiveret, fordi gaffel ikke henter aviser.
            Indtast eller importér dine egne tilbud for at bruge “Ud fra tilbud” — du kan stadig
            planlægge ugen uden tilbud.{' '}
            <a className="link" href={tilbudHref}>
              Indtast tilbud
            </a>
          </p>
        ) : null}
        <p className="mononote">
          gaffel bruger kun husstandens egne tilbud — ingen demo-priser eller automatisk avislæsning.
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
          onChange={(e) => {
            setZip(e.target.value);
            if (zipError && !validateZip(e.target.value)) setZipError('');
          }}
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
        <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
          Postnummeret kommer fra husstandens opsætning. Ret det under <a className="link" href="/setup">opsætningen</a>.
        </p>
      </div>
      {!hasCurrentOffers ? (
        <p className="mononote">
          Demo: uden dine egne tilbud er der ingen avisstatus at vise — gaffel henter ingen aviser
          endnu. “Ud fra tilbud” er deaktiveret, indtil du indtaster eller importerer tilbud.
        </p>
      ) : null}
      <div className="step__nav">
        <button type="button" className="btn btn--line" data-next="0" disabled={pending} onClick={() => go(0)}>
          Tilbage
        </button>
        <button type="button" className="btn btn--ink" data-next="2" disabled={pending} onClick={() => go(2)}>
          Se dine tilbud
        </button>
      </div>
    </>,
    /* 03 · Dine tilbud */
    <>
      {plannedOffers.length === 0 ? (
        <div>
          <p>Ingen aktuelle tilbud.</p>
          <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
            Du har ikke indtastet eller importeret tilbud, der gælder i denne uge. Du kan stadig
            planlægge ugen uden tilbud — gaffel henter aldrig en avis for dig.
          </p>
          <p>
            <a className="btn btn--line btn--small" href={tilbudHref}>
              Indtast eller importér tilbud
            </a>
          </p>
        </div>
      ) : (
        <ul className="reads" id="reads">
          {plannedOffers.map((offer) => {
            const status = statusOf(offer, plannedRange);
            const storeName = FLYERS[offer.store]?.name ?? offer.store;
            const statusLabel = {
              current: 'Aktuel',
              expired: 'Udløbet — ikke aktuel',
              'unknown-price': 'Ukendt pris — ikke aktuel',
            }[status];
            return (
              <li className="read" key={offerIdentity(offer)}>
                <span className="read__name">
                  {offer.label} · {storeName}
                </span>
                <span className="read__steps">
                  <span className="read__s">
                    {offer.priceOre == null ? 'Ukendt pris' : formatOre(offer.priceOre) + ' kr'}
                  </span>
                  <span className="read__s">
                    gyldig {offer.validFrom} – {offer.validTo}
                  </span>
                  <span className="read__s">
                    Kilde: {offer.source === 'manual' ? 'manuel indtastning' : 'JSON-import'}
                  </span>
                  <span className="chip" data-tone={status === 'current' ? 'sage' : 'ochre'}>
                    {statusLabel}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="estimate" id="readSum" role="status" aria-live="polite">
        {readEstimate}
      </p>
      <div className="step__nav">
        <button type="button" className="btn btn--line" data-next="1" disabled={pending} onClick={() => go(1)}>
          Tilbage
        </button>
        <button
          type="button"
          className="btn btn--ink"
          data-next="3"
          id="toSugg"
          disabled={pending || readSig !== sig}
          onClick={() => go(3)}
        >
          Foreslå ugens retter
        </button>
      </div>
    </>,
    /* 04 · Forslag */
    <>
      <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
        Vælg én af husstandens egne opskrifter til hver valgt aften. Intet er låst, før du trykker
        “Lås ugen og lav indkøbsliste”.
      </p>
      {!hasCurrentOffers ? (
        <p className="mononote" id="avisDisabledNote">
          Ingen aktuelle tilbud lige nu — ugen kan planlægges uden tilbud. “Ud fra tilbud” er
          deaktiveret, indtil du indtaster eller importerer tilbud.{' '}
          <a className="link" href={tilbudHref}>
            Indtast tilbud
          </a>
        </p>
      ) : null}
      <div className="genrow">
        <button type="button" className="btn btn--ink btn--small" id="suggSuggest" onClick={() => gen('foreslaa')}>
          Foreslå igen
        </button>
        <button type="button" className="btn btn--line btn--small" id="suggRandom" onClick={() => gen('overrask')}>
          Overrask mig
        </button>
        <button
          type="button"
          className="btn btn--line btn--small"
          id="suggOffers"
          disabled={!hasCurrentOffers}
          aria-describedby={!hasCurrentOffers ? 'avisDisabledNote' : undefined}
          onClick={() => gen('avis')}
        >
          Ud fra tilbud
        </button>
        <a className="btn btn--line btn--small" href="/opskrifter">
          Søg i retter
        </a>
      </div>
      <div id="suggBalance" className="balance__slot" aria-live="polite">
        <p className="balance" data-tone={pricingUnknown ? 'ochre' : 'sage'}>
          <span className="balance__text">{estimateText}</span>
          {pricingUnknown ? (
            <span className="balance__note">
              Kendt del {formatOre(pricing.knownTotalOre)} kr · ukendte priser tælles ikke som 0.
            </span>
          ) : null}
        </p>
      </div>
      {recipeOptions.length === 0 ? (
        <div className="pick__none">
          <p>I har ingen egne opskrifter endnu. Skriv en opskrift, før ugen kan låses.</p>
          <p style={{ marginTop: 'var(--s4)' }}>
            <a className="btn btn--ink btn--small" href="/opskrifter/ny">
              Skriv din første opskrift
            </a>
          </p>
        </div>
      ) : days.length === 0 ? (
        <p className="err" role="alert">
          Vælg mindst én aften i trin 01.
        </p>
      ) : (
        <ul id="suggs">{days.map((day) => renderSuggestion(day))}</ul>
      )}
      {hasSelectedAllergens ? (
        <div
          className="rec__notice"
          role={data.allergen.blockedLock ? 'alert' : 'status'}
          data-allergen-panel={data.allergen.blockedLock ? 'conflict' : data.allergen.requiresLockConfirmation ? 'unknown' : 'compatible'}
        >
          <p className="label">Allergener i ugen</p>
          {data.allergen.blockedLock ? (
            <>
              <p>Ugen kan ikke låses, mens en ret indeholder et valgt allergen:</p>
              <ul>
                {data.allergen.conflicts.map((item) => (
                  <li key={`${item.dayKey}-${item.recipeId}`}>
                    <strong>{dayDef(item.dayKey).full} · {item.recipeName}:</strong> {item.warning}
                  </li>
                ))}
              </ul>
              <p>Fjern retten eller vælg en anden egen opskrift til dagen.</p>
            </>
          ) : data.allergen.requiresLockConfirmation ? (
            <>
              <p>Ukendt eller ufuldstændig allergenstatus — du skal kontrollere varedeklarationen manuelt før låsning:</p>
              <ul>
                {data.allergen.unknowns.map((item) => (
                  <li key={`${item.dayKey}-${item.recipeId}`}>
                    <strong>{dayDef(item.dayKey).full} · {item.recipeName}:</strong> {item.warning}
                  </li>
                ))}
              </ul>
              <label htmlFor="allergenLockCheck" style={{ display: 'flex', gap: 'var(--s2)', alignItems: 'flex-start', minHeight: 44 }}>
                <input
                  id="allergenLockCheck"
                  type="checkbox"
                  checked={lockChecked}
                  disabled={pending || lockedWeek}
                  onChange={(e) => setLockChecked(e.target.checked)}
                />
                <span>
                  Jeg har manuelt kontrolleret ingredienser og varedeklaration for de ukendte retter.
                  Bekræftelsen gælder kun denne låsning og gemmes ikke.
                </span>
              </label>
            </>
          ) : (
            <p>Ingen kendt konflikt med valgte allergener. Det er ikke en garanti — kontrollér altid varedeklaration og risiko for krydskontaminering.</p>
          )}
        </div>
      ) : null}
      <p className="estimate" id="estimate">
        Estimeret kurv: <span className="num">{estimateText}</span> hos {STORES[storeKey].name}
        {vsRema ? ' · prissat ud fra husstandens egne tilbud' : ''}
      </p>
      <div className="step__nav">
        <button type="button" className="btn btn--line" data-next="2" disabled={pending} onClick={() => go(2)}>
          Tilbage
        </button>
        <button
          type="button"
          className="btn btn--terra"
          id="lockBtn"
          disabled={pending || lockedWeek || data.allergen.blockedLock}
          aria-busy={pending || undefined}
          aria-describedby={data.allergen.blockedLock ? 'allergenLockBlocked' : data.allergen.requiresLockConfirmation ? 'allergenLockCheck' : undefined}
          onClick={() => void handleLock()}
        >
          {pending ? 'Låser …' : lockedWeek ? 'Ugen er låst' : 'Lås ugen og lav indkøbsliste'}
        </button>
      </div>
      {data.allergen.blockedLock ? (
        <p id="allergenLockBlocked" className="err" role="alert">
          Låsning er blokeret, indtil konflikten er fjernet eller retten er erstattet.
        </p>
      ) : null}
    </>,
  ];

  const topWarnings = [
    ...data.allergen.conflicts.map((item) => ({ ...item, kind: 'conflict' as const })),
    ...data.allergen.unknowns.map((item) => ({ ...item, kind: 'unknown' as const })),
  ];

  return (
    <>
      {hasSelectedAllergens && topWarnings.length > 0 ? (
        <section className="wrap" aria-label="Allergenadvarsler">
          <div
            className="rec__notice"
            role={data.allergen.blockedLock ? 'alert' : 'status'}
            style={{ marginBottom: 'var(--s5)' }}
          >
            <p className="label">
              {data.allergen.blockedLock
                ? 'Konflikt med husstandens valgte allergen'
                : 'Ukendt allergenstatus — manuel kontrol påkrævet'}
            </p>
            <ul>
              {topWarnings.map((item) => (
                <li key={`${item.kind}-${item.dayKey}-${item.recipeId}`}>
                  <strong>{dayDef(item.dayKey).full} · {item.recipeName}:</strong> {item.warning}
                </li>
              ))}
            </ul>
            <p className="mononote">
              Valgte allergener: {data.allergen.selectedAllergens.join(', ')}. gaffel kan ikke afgøre
              produktets faktiske indhold eller risiko for krydskontaminering — kontrollér altid
              varedeklarationen.
            </p>
          </div>
        </section>
      ) : null}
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
                    disabled={k > max || pending}
                    aria-current={active ? 'step' : undefined}
                    onClick={() => go(k)}
                  >
                    <span className="label">{'0' + (k + 1)}</span>
                    <span className="step__title" id={'st' + k}>
                      {title}
                    </span>
                    <span className="step__sum">
                      {k === 0
                        ? `Uge ${activeWeek} · ${days.length} ${days.length === 1 ? 'aften' : 'aftener'}`
                        : k === 1
                          ? `${sel.length} ${sel.length === 1 ? 'butik' : 'butikker'} · ${zip || '—'}`
                          : k === 2
                            ? plannedOffers.length === 0
                              ? 'Ingen aktuelle tilbud'
                              : `${offerSummary.current.length} aktuelle tilbud`
                            : estimateText}
                    </span>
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
          <span data-bind="week">Uge {activeWeek}</span> er klar.
        </h2>
        <dl>
          <div>
            <dt className="label">Aftener</dt>
            <dd id="dDays">{days.map((d) => dayDef(d).short).join(' · ')}</dd>
          </div>
          <div>
            <dt className="label">Butikker</dt>
            <dd id="dShops">{sel.map((k) => (FLYERS[k] ? FLYERS[k].name : k)).join(', ')}</dd>
          </div>
          <div>
            <dt className="label">Kurv</dt>
            <dd>
              <span className="num">{estimateText}</span> hos{' '}
              <span data-bind="store-full">
                {STORES[storeKey].full}
              </span>
            </dd>
          </div>
        </dl>
        <div className="od-cluster" style={cssVars({ '--od-gap': '16px' })}>
          <a className="btn btn--chalk" href={shoppingPath(activeHouseholdId, activeYear, activeWeek)}>
            Åbn indkøbslisten
          </a>
          <a className="btn btn--line" href={`/?husstand=${encodeURIComponent(activeHouseholdId)}&aar=${activeYear}&uge=${activeWeek}`}>
            Se ugeoverblikket
          </a>
        </div>
      </section>
      <p className="wrap" style={{ paddingBottom: 'var(--s7)' }}>
        <a className="link" href="/setup?done=1">
          Ret opsætning
        </a>
      </p>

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
