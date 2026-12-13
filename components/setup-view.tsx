// Setup island (/setup): client form ported from design/reference/setup.html
// (three steps), backed by the saveSetup server action (#23). No AI-engine
// step and no API keys (#29-#31 own BYOK/Copilot); allergen choices are saved
// as household preferences and never presented as a safety guarantee.

"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { saveSetup, type SaveSetupResult, type SetupFieldErrors } from '@/app/setup/actions';
import { saveSetup as saveLocalSetup } from '@/lib/gaffel-state';
import { isValidPostnummer } from '@/lib/gaffel-weekflow';

export interface SetupViewInitial {
  adults: number;
  kids: number;
  kidName: string;
  filters: string[];
  zip: string;
  shops: string[];
  protein: string;
  avoid: string[];
  allergens: string[];
}

const SHOPS = ['Lidl Silkeborg', 'REMA 1000', 'Netto Borgergade'];

/* Fixed allergen categories (prototype setup.html); the server action keeps
   the same canonical list for validation. */
const ALLERGENS = ['Mælk', 'Æg', 'Gluten', 'Nødder', 'Jordnødder', 'Fisk', 'Skaldyr', 'Soja'];

const KID_FILTERS: Array<{ value: string; small: string }> = [
  { value: 'Mild krydring', small: 'Ingen stærk krydring i børneportioner' },
  { value: 'Børnevenlige stykker', small: 'Maden skæres ud, før den serveres' },
];

const PROTEIN_PREFS: Array<{ value: string; label: string; small: string }> = [
  { value: 'ingen præference', label: 'Ingen præference', small: 'gaffel vælger det, der passer til ugens tilbud' },
  { value: 'mere vegetar', label: 'Mere vegetar', small: 'Vegetarretter vægtes først i forslagene' },
  { value: 'mere fisk', label: 'Mere fisk', small: 'Fiskeretter vægtes først i forslagene' },
  { value: 'kun kød', label: 'Kun kød og fisk', small: 'Vegetarretter udelades fra forslagene' },
];

const AVOID: Array<{ value: string; label: string }> = [
  { value: 'suppe', label: 'Undgå suppe' },
  { value: 'svinekød', label: 'Undgå svinekød' },
];

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function Opt({
  id,
  type,
  value,
  label,
  small,
  checked,
  onToggle,
}: {
  id: string;
  type: 'checkbox' | 'radio';
  value: string;
  label: string;
  small?: string;
  checked: boolean;
  onToggle: (value: string) => void;
}) {
  return (
    <label className="opt">
      <input
        id={id}
        type={type}
        value={value}
        checked={checked}
        onChange={() => onToggle(value)}
      />
      <span className="opt__mark">
        <svg className="od-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </span>
      <span className="opt__text">
        <span>{label}</span>
        {small ? <small>{small}</small> : null}
      </span>
    </label>
  );
}

function Stepper({
  labelId,
  label,
  outputId,
  value,
  min,
  max,
  decLabel,
  incLabel,
  errorId,
  onChange,
}: {
  labelId: string;
  label: string;
  outputId: string;
  value: number;
  min: number;
  max: number;
  decLabel: string;
  incLabel: string;
  errorId?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <div className="fieldrow">
        <span id={labelId} style={{ fontWeight: 500 }}>
          {label}
        </span>
        <div className="stepper" role="group" aria-labelledby={labelId} aria-describedby={errorId}>
          <button
            type="button"
            aria-label={decLabel}
            disabled={value <= min}
            onClick={() => onChange(Math.max(min, value - 1))}
          >
            −
          </button>
          <output id={outputId} aria-live="polite">
            {value}
          </output>
          <button
            type="button"
            aria-label={incLabel}
            disabled={value >= max}
            onClick={() => onChange(Math.min(max, value + 1))}
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
}

export function SetupView({
  householdName: initialHouseholdName,
  initial,
}: {
  householdName: string;
  initial?: SetupViewInitial;
}) {
  /* Neutral defaults for new households: no demo kid, zip or shops (#23). */
  const [householdName, setHouseholdName] = useState(initialHouseholdName);
  const [adults, setAdults] = useState(initial?.adults ?? 2);
  const [kids, setKids] = useState(initial?.kids ?? 0);
  const [kidName, setKidName] = useState(initial?.kidName ?? '');
  const [filters, setFilters] = useState<string[]>(initial?.filters ?? []);
  const [allergens, setAllergens] = useState<string[]>(initial?.allergens ?? []);
  const [zip, setZip] = useState(initial?.zip ?? '');
  const [shops, setShops] = useState<string[]>(initial?.shops ?? []);
  const [protein, setProtein] = useState(initial?.protein ?? 'ingen præference');
  const [avoid, setAvoid] = useState<string[]>(initial?.avoid ?? []);

  const [cur, setCur] = useState(0);
  const [maxReached, setMaxReached] = useState(0);
  const [fieldErrors, setFieldErrors] = useState<SetupFieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const doneTitleRef = useRef<HTMLHeadingElement | null>(null);

  function clearError(key: keyof SetupFieldErrors) {
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  }

  function focusFirstInvalid(errors: SetupFieldErrors) {
    const byStep: Array<[number, string[], boolean]> = [
      [0, ['adultsStep', 'kidsStep', 'kidName'], !!(errors.adults || errors.kids || errors.kidName)],
      [1, ['zip', 'shop-0'], !!(errors.postnummer || errors.shops)],
      [2, ['protein-0'], !!(errors.protein || errors.avoid || errors.filters)],
    ];
    for (const [step, ids, hasError] of byStep) {
      if (!hasError) continue;
      const hit = ids.find((id) => document.getElementById(id));
      if (!hit) continue;
      if (step !== cur) setCur(step);
      window.requestAnimationFrame(() => document.getElementById(hit)?.focus());
      return;
    }
  }

  /* Client-side mirror of the step-2 rules so errors show before submit;
     the server action re-validates everything. */
  function validateShopsAndZip(): boolean {
    const errors: SetupFieldErrors = {};
    if (!isValidPostnummer(zip)) errors.postnummer = 'Et dansk postnummer har fire cifre, fx 8600.';
    if (shops.length === 0) errors.shops = 'Vælg mindst én butik, så gaffel kan hente priser.';
    setFieldErrors((prev) => ({ ...prev, ...errors }));
    if (errors.postnummer || errors.shops) {
      focusFirstInvalid(errors);
      return false;
    }
    return true;
  }

  function show(step: number) {
    setCur(step);
    setMaxReached((m) => Math.max(m, step));
  }

  function goNext(from: number) {
    if (from === 1 && !validateShopsAndZip()) return;
    show(Math.min(2, from + 1));
  }

  async function finish(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!validateShopsAndZip()) {
      setCur(1);
      return;
    }

    setSaving(true);
    const trimmedZip = zip.trim();
    const savedKidName = kids > 0 ? kidName : '';
    const savedFilters = kids > 0 ? filters : [];
    const result: SaveSetupResult = await saveSetup({
      householdName: householdName || undefined,
      adults,
      kids,
      kidName: savedKidName,
      filters: savedFilters,
      zip: trimmedZip,
      shops,
      protein,
      avoid,
      allergens,
    });
    setSaving(false);

    if (!result.ok) {
      setFieldErrors(result.fieldErrors);
      focusFirstInvalid(result.fieldErrors);
      return;
    }

    setHouseholdName(result.household.name);
    /* Keep the browser-side setup in sync (prototype behaviour) so Ugestart
       reads the just-saved choices; the server copy above is the durable one. */
    saveLocalSetup({
      adults,
      kids,
      kidName: savedKidName.trim(),
      filters: savedFilters,
      zip: trimmedZip,
      shops,
      ai: '',
      weekStores: null,
      protein,
      avoid,
      allergens,
    });
    setSaved(true);
    window.requestAnimationFrame(() => doneTitleRef.current?.focus());
  }

  const houseText = `${adults} ${adults === 1 ? 'voksen' : 'voksne'}${
    kids > 0 ? ` + ${kids} ${kids === 1 ? 'barn' : 'børn'}` : ''
  }`;
  const sum0 = houseText + (allergens.length ? ` · ${allergens.length} ${allergens.length === 1 ? 'allergen' : 'allergener'}` : '');
  const sum1 = `${zip.trim() || '—'} · ${shops.length} ${shops.length === 1 ? 'butik' : 'butikker'}`;
  const sum2 = protein !== 'ingen præference' ? protein : '';

  const steps: Array<{ title: string; sum: string; body: ReactNode }> = [
    {
      title: 'Husstand & børnefilter',
      sum: sum0,
      body: (
        <>
          <div>
            <Stepper
              labelId="lAdults"
              label="Voksne"
              outputId="oAdults"
              value={adults}
              min={1}
              max={6}
              decLabel="Færre voksne"
              incLabel="Flere voksne"
              errorId={fieldErrors.adults ? 'adultsErr' : undefined}
              onChange={(v) => {
                setAdults(v);
                clearError('adults');
              }}
            />
            {fieldErrors.adults ? (
              <p className="err" id="adultsErr">
                {fieldErrors.adults}
              </p>
            ) : null}
            <Stepper
              labelId="lKids"
              label="Børn"
              outputId="oKids"
              value={kids}
              min={0}
              max={6}
              decLabel="Færre børn"
              incLabel="Flere børn"
              errorId={fieldErrors.kids ? 'kidsErr' : undefined}
              onChange={(v) => {
                setKids(v);
                clearError('kids');
              }}
            />
            {fieldErrors.kids ? (
              <p className="err" id="kidsErr">
                {fieldErrors.kids}
              </p>
            ) : null}
          </div>

          {kids > 0 ? (
            <div className="od-stack" style={cssVars({ '--od-gap': '24px' })}>
              <div className="tfield">
                <label className="label" htmlFor="kidName">
                  {kids === 1 ? 'Barnets navn (valgfrit)' : 'Børnenes navne (valgfrit, adskilt med komma)'}
                </label>
                <input
                  id="kidName"
                  type="text"
                  value={kidName}
                  autoComplete="off"
                  aria-describedby={fieldErrors.kidName ? 'kidErr' : undefined}
                  aria-invalid={fieldErrors.kidName ? true : undefined}
                  onChange={(e) => {
                    setKidName(e.target.value);
                    clearError('kidName');
                  }}
                />
                {fieldErrors.kidName ? (
                  <p className="err" id="kidErr">
                    {fieldErrors.kidName}
                  </p>
                ) : null}
              </div>
              <fieldset className="opts" aria-describedby={fieldErrors.filters ? 'filterErr' : undefined}>
                <legend className="label">Børnefilter</legend>
                {KID_FILTERS.map((f) => (
                  <Opt
                    key={f.value}
                    id={`filter-${f.value}`}
                    type="checkbox"
                    value={f.value}
                    label={f.value}
                    small={f.small}
                    checked={filters.includes(f.value)}
                    onToggle={(v) => {
                      setFilters((curFilters) => toggle(curFilters, v));
                      clearError('filters');
                    }}
                  />
                ))}
                {fieldErrors.filters ? (
                  <p className="err" id="filterErr">
                    {fieldErrors.filters}
                  </p>
                ) : null}
              </fieldset>
            </div>
          ) : null}

          <fieldset
            className="opts opts--grid"
            aria-describedby={fieldErrors.allergens ? 'allergenHelp allergenErr' : 'allergenHelp'}
          >
            <legend className="label">Allergener i husstanden</legend>
            <p className="opts__help" id="allergenHelp">
              Markér de allergener, husstanden altid skal være opmærksom på. Valgene gemmes som husstandens
              præferencer — de gør ikke en ret allergensikker, så tjek altid ingredienser og mærkning.
            </p>
            {ALLERGENS.map((a) => (
              <Opt
                key={a}
                id={`allergen-${a}`}
                type="checkbox"
                value={a}
                label={a}
                checked={allergens.includes(a)}
                onToggle={(v) => {
                  setAllergens((curAllergens) => toggle(curAllergens, v));
                  clearError('allergens');
                }}
              />
            ))}
            {fieldErrors.allergens ? (
              <p className="err" id="allergenErr" style={{ gridColumn: '1 / -1' }}>
                {fieldErrors.allergens}
              </p>
            ) : null}
          </fieldset>
          <div className="step__nav" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn--ink" onClick={() => goNext(0)}>
              Næste: butikker
            </button>
          </div>
        </>
      ),
    },
    {
      title: 'Butikker & postnummer',
      sum: sum1,
      body: (
        <>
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
              aria-describedby={fieldErrors.postnummer ? 'zipHint zipErr' : 'zipHint'}
              aria-invalid={fieldErrors.postnummer ? true : undefined}
              onChange={(e) => {
                setZip(e.target.value);
                clearError('postnummer');
              }}
              onBlur={() => {
                if (zip && !isValidPostnummer(zip)) {
                  setFieldErrors((prev) => ({ ...prev, postnummer: 'Et dansk postnummer har fire cifre, fx 8600.' }));
                }
              }}
            />
            <p className="muted" id="zipHint" style={{ fontSize: 'var(--fs-small)' }}>
              Et dansk postnummer har fire cifre.
            </p>
            {fieldErrors.postnummer ? (
              <p className="err" id="zipErr">
                {fieldErrors.postnummer}
              </p>
            ) : null}
          </div>
          <fieldset className="opts" id="storeSet" aria-describedby={fieldErrors.shops ? 'shopErr' : undefined}>
            <legend className="label">Butikker (vælg mindst én)</legend>
            {SHOPS.map((s, i) => (
              <Opt
                key={s}
                id={`shop-${i}`}
                type="checkbox"
                value={s}
                label={s}
                checked={shops.includes(s)}
                onToggle={(v) => {
                  setShops((curShops) => toggle(curShops, v));
                  clearError('shops');
                }}
              />
            ))}
            {fieldErrors.shops ? (
              <p className="err" id="shopErr">
                {fieldErrors.shops}
              </p>
            ) : null}
          </fieldset>
          <div className="step__nav">
            <button type="button" className="btn btn--line" onClick={() => show(0)}>
              Tilbage
            </button>
            <button type="button" className="btn btn--ink" onClick={() => goNext(1)}>
              Næste: præferencer
            </button>
          </div>
        </>
      ),
    },
    {
      title: 'Præferencer',
      sum: sum2,
      body: (
        <>
          <fieldset className="opts" aria-describedby={fieldErrors.protein ? 'proteinErr' : undefined}>
            <legend className="label">Proteinretning i forslagene</legend>
            {PROTEIN_PREFS.map((p, i) => (
              <Opt
                key={p.value}
                id={`protein-${i}`}
                type="radio"
                value={p.value}
                label={p.label}
                small={p.small}
                checked={protein === p.value}
                onToggle={(v) => {
                  setProtein(v);
                  clearError('protein');
                }}
              />
            ))}
            {fieldErrors.protein ? (
              <p className="err" id="proteinErr">
                {fieldErrors.protein}
              </p>
            ) : null}
          </fieldset>
          <fieldset className="opts" aria-describedby={fieldErrors.avoid ? 'avoidErr' : undefined}>
            <legend className="label">Undgå i forslagene</legend>
            {AVOID.map((a) => (
              <Opt
                key={a.value}
                id={`avoid-${a.value}`}
                type="checkbox"
                value={a.value}
                label={a.label}
                checked={avoid.includes(a.value)}
                onToggle={(v) => {
                  setAvoid((curAvoid) => toggle(curAvoid, v));
                  clearError('avoid');
                }}
              />
            ))}
            {fieldErrors.avoid ? (
              <p className="err" id="avoidErr">
                {fieldErrors.avoid}
              </p>
            ) : null}
          </fieldset>
          <div className="step__nav">
            <button type="button" className="btn btn--line" onClick={() => show(1)}>
              Tilbage
            </button>
            <button type="submit" className="btn btn--terra" disabled={saving} aria-busy={saving || undefined}>
              {saving ? 'Gemmer …' : 'Gør ugen klar'}
            </button>
          </div>
        </>
      ),
    },
  ];

  return (
    <>
      <div id="flow" hidden={saved}>
        <form onSubmit={finish} noValidate>
          <div className="progress" aria-live="polite">
            <p className="label">
              Trin <span id="stepNo">{cur + 1}</span> af 3
            </p>
            <div
              className="bar"
              id="stepBar"
              style={cssVars({ '--tone': 'var(--terra)', '--p': (cur + 1) / 3 })}
              role="presentation"
            >
              <i></i>
            </div>
          </div>

          {fieldErrors.form ? (
            <p className="err" role="alert" style={{ padding: '0 var(--gutter)' }}>
              {fieldErrors.form}
            </p>
          ) : null}

          <div className="steps" id="steps">
            {steps.map((step, i) => {
              const active = i === cur;
              return (
                <section
                  key={step.title}
                  className={'step' + (active ? ' is-active' : '')}
                  data-step={i}
                  aria-labelledby={'st' + i}
                >
                  <h2 style={{ margin: 0 }}>
                    <button
                      type="button"
                      className="step__head"
                      disabled={i > maxReached}
                      aria-current={active ? 'step' : undefined}
                      onClick={() => {
                        if (i < cur) show(i);
                        else if (i > cur) goNext(cur);
                      }}
                    >
                      <span className="label">0{i + 1}</span>
                      <span className="step__title" id={'st' + i}>
                        {step.title}
                      </span>
                      <span className="step__sum">{step.sum}</span>
                    </button>
                  </h2>
                  <div className="step__body" inert={!active || undefined}>
                    {step.body}
                  </div>
                </section>
              );
            })}
          </div>
        </form>
      </div>

      <section className="done field-dark field-inset on-dark" id="done" aria-labelledby="doneTitle" hidden={!saved}>
        <p className="label">Opsætning gemt</p>
        <h2 className="h2" id="doneTitle" tabIndex={-1} ref={doneTitleRef}>
          Ugen er din.
        </h2>
        <dl>
          <div>
            <dt className="label">Husstand</dt>
            <dd>{houseText}</dd>
          </div>
          <div>
            <dt className="label">Butikker</dt>
            <dd>
              {zip.trim()} · {shops.join(', ')}
            </dd>
          </div>
          <div>
            <dt className="label">Præferencer</dt>
            <dd>{protein}</dd>
          </div>
        </dl>
        <div className="od-cluster" style={cssVars({ '--od-gap': '16px' })}>
          <a className="btn btn--chalk" href="/">
            Åbn ugeoversigten
          </a>
          <a className="btn btn--line" href="/uge/start">
            Start en ny uge
          </a>
          <button
            type="button"
            className="btn btn--line"
            onClick={() => {
              setSaved(false);
              show(0);
            }}
          >
            Ret opsætning
          </button>
        </div>
      </section>
    </>
  );
}
