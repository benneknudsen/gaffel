// Ugeoverblik island (/): renders the household's durable week plan from
// server props (#26). No prototype seed, no demo prices, no localStorage:
// own recipes and household offers only; missing/ambiguous prices stay
// visibly unknown. Keeps the approved reference hero, week card, stats,
// duel and dish-row classes.

"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { CATS, PROTEINS, STORES, type StoreKey } from '../lib/gaffel-data';
import { fmt, household } from '../lib/gaffel-state';
import { dayDef, formatOre } from '../lib/live-plan';
import type { LiveWeekLoad } from '../lib/live-plan-store';
import type { OverviewActions } from '../lib/live-actions';
import { DishArt, EmptyPlateSvg } from './gaffel-art';
import { StoreSeg } from './ui/store-seg';

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

function ArrowIcon() {
  return (
    <svg className="od-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 12h15M13 6l6 6-6 6" />
    </svg>
  );
}

function weekHref(householdId: string, year: number, week: number): string {
  const params = new URLSearchParams();
  params.set('husstand', householdId);
  params.set('aar', String(year));
  params.set('uge', String(week));
  return `?${params.toString()}`;
}

function priceText(ore: number | null): string {
  return ore == null ? 'Ukendt pris' : `${formatOre(ore)} kr`;
}

export function WeekOverview({
  initial,
  actions,
}: {
  initial: LiveWeekLoad;
  actions: OverviewActions;
}) {
  const [data, setData] = useState<LiveWeekLoad>(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setData(initial);
  }, [initial]);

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
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.querySelectorAll('.reveal, .mask-io, .donut').forEach((el) => el.classList.add('is-in'));
    }
  }, []);

  const empty = data.status === 'new' || data.dishes.length === 0;
  const setup = data.setup;
  const selectedDishes = data.dishes.filter((d) => data.days.includes(d.dayKey));
  const lockedCount = data.locked ? selectedDishes.length : 0;
  const storeKey = (data.store as StoreKey) in STORES ? (data.store as StoreKey) : 'lidl';
  const storeInfo = STORES[storeKey];
  const pricing = data.plannedPricing;
  const totalText = pricing.totalOre == null ? 'Ukendt' : fmt(pricing.totalOre / 100);
  const startHref = `/uge/start?${weekHref(data.household.id, data.year, data.week)}`;
  const shopHref = `/indkoeb?${weekHref(data.household.id, data.year, data.week)}`;
  const otherStoreHrefs = (['lidl', 'rema', 'kombi'] as const).filter((s) => s !== data.store);
  const allergenWarnings = [
    ...data.allergen.conflicts.map((item) => ({ ...item, kind: 'conflict' as const })),
    ...data.allergen.unknowns.map((item) => ({ ...item, kind: 'unknown' as const })),
  ];

  async function changeStore(next: StoreKey) {
    if (pending || next === data.store) return;
    setPending(true);
    setError('');
    const result = await actions.savePlanSettings({
      year: data.year,
      week: data.week,
      days: data.days,
      stores: data.stores,
      store: next,
    });
    setPending(false);
    if (result.ok) setData(result.state);
    else setError(Object.values(result.fieldErrors).join(' '));
  }

  function renderDishRow(dayKey: LiveWeekLoad['days'][number]): ReactNode {
    const day = dayDef(dayKey);
    const dish = data.dishes.find((d) => d.dayKey === dayKey);
    const recipeHref = dish?.recipeId ? `/opskrifter/${encodeURIComponent(dish.recipeId)}` : startHref;
    return (
      <li className="week__row" key={dayKey}>
        <span className="label">{day.short}</span>
        <span className="od-field">
          <a className="week__name od-truncate" href={recipeHref}>
            {dish ? dish.recipeName : 'Ingen ret valgt'}
          </a>
          <span className="week__state label">
            {dish ? (data.locked ? 'Låst' : 'Valgt') : 'Mangler'}
          </span>
        </span>
        <span className="num">{dish ? priceText(dish.priceOre) : '—'}</span>
      </li>
    );
  }

  return (
    <>
      <section className="hero field-inset on-dark intro" aria-labelledby="heroTitle">
        <p className="vignette label" aria-hidden="true">
          Uge {data.week} · {data.range.from}–{data.range.to}
        </p>
        <div className="hero__top">
          <p className="label fade" style={cssVars({ '--i': 0 })}>
            Ugeoverblik · {data.days.length} {data.days.length === 1 ? 'aften' : 'aftener'}
          </p>
          <p className="label fade" style={cssVars({ '--i': 0 })}>
            {setup.zip || '—'} · {data.stores.length} butikker
          </p>
        </div>
        <p className="wordmark mask" style={cssVars({ '--i': 1 })}>
          <span className="wave" aria-label="gaffel.">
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
              {empty ? (
                <>
                  <span className="mask" data-when="new">
                    <span>Uge {data.week}</span>
                  </span>
                  <span className="mask" data-when="new">
                    <span>venter på</span>
                  </span>
                  <span className="mask" data-when="new">
                    <span>jeres retter.</span>
                  </span>
                </>
              ) : (
                <>
                  <span className="mask" data-when="started">
                    <span>
                      {data.days.length} {data.days.length === 1 ? 'aften' : 'aftener'},
                    </span>
                  </span>
                  <span className="mask" data-when="started">
                    <span>én kurv,</span>
                  </span>
                  <span className="mask" data-when="started">
                    <span>
                      <span className="uline">
                        <span className="num">{totalText} kr.</span>
                      </span>
                    </span>
                  </span>
                </>
              )}
            </h1>
            <p className="hero__lead fade" data-when="started">
              Ugens madplan for <span>{household(setup)}</span> — prissat ud fra husstandens egne
              tilbud for uge {data.week} ({data.year}) hos {storeInfo.full}.
            </p>
            <p className="hero__lead fade" data-when="new">
              Vælg aftener, egne retter og butikker. Ugen kan planlægges uden tilbud.
            </p>
            <div className="hero__cta fade" data-when="new">
              <a className="btn btn--ink" href={startHref}>
                Start ugen
              </a>
            </div>
            <div className="hero__cta fade" data-when="started">
              <a className="btn btn--ink" href="#retter">
                Se ugens retter
              </a>
              <a className="link" href={shopHref}>
                Åbn indkøbslisten <ArrowIcon />
              </a>
            </div>
          </div>

          <div className="fade">
            <aside className="week" aria-label="Ugekort">
              <div className="week__head">
                <p className="label">Uge {data.week}</p>
                <p className="label muted">
                  {data.range.from}–{data.range.to}
                </p>
              </div>
              {data.days.length === 0 ? (
                <p className="label muted">Ingen aftener valgt endnu.</p>
              ) : (
                <ul id="weekRows">{data.days.map((day) => renderDishRow(day))}</ul>
              )}
              <div className="week__foot">
                <div className="od-row" style={{ justifyContent: 'space-between' }}>
                  <p className="label">
                    {lockedCount} af {data.days.length} retter låst
                  </p>
                  <p className="num">{totalText} kr</p>
                </div>
                <div
                  className="bar"
                  id="weekBar"
                  role="presentation"
                  style={cssVars({ '--p': data.days.length ? lockedCount / data.days.length : 0 })}
                >
                  <i></i>
                </div>
                <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
                  {pricing.totalOre == null && pricing.lines.length > 0
                    ? `${pricing.unknownCount} linje${pricing.unknownCount === 1 ? '' : 'r'} har ukendt pris.`
                    : selectedDishes.length
                      ? 'Priser kommer kun fra husstandens egne gyldige tilbud.'
                      : 'Vælg egne retter i ugestarten.'}
                </p>
              </div>
            </aside>
          </div>
        </div>
      </section>

      {data.allergen.selectedAllergens.length > 0 && allergenWarnings.length > 0 ? (
        <section className="wrap" aria-label="Allergenadvarsler" style={{ marginTop: 'var(--s5)' }}>
          <div
            className="rec__notice"
            role={data.allergen.blockedLock ? 'alert' : 'status'}
            data-allergen-panel={data.allergen.blockedLock ? 'conflict' : 'unknown'}
          >
            <p className="label">
              {data.allergen.blockedLock
                ? 'Konflikt med husstandens valgte allergen'
                : 'Ukendt allergenstatus — manuel kontrol påkrævet'}
            </p>
            <ul>
              {allergenWarnings.map((item) => (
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

      <section className="wrap" aria-label="Ugens nøgletal">
        <div className="stats">
          <div className="stat reveal">
            <p className="label muted">Ugens kurv</p>
            <p className="stat__num">
              {empty ? '—' : totalText} <small>KR</small>
            </p>
            <div className="bar" role="presentation" style={cssVars({ '--tone': 'var(--terra)', '--p': empty ? 0 : 1 })}>
              <i></i>
            </div>
            <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
              hos {storeInfo.full}
            </p>
          </div>
          <div className="stat reveal">
            <p className="label muted">Ukendte priser</p>
            <p className="stat__num">
              {pricing.unknownCount} <small>LINJER</small>
            </p>
            <div
              className="bar"
              role="presentation"
              style={cssVars({
                '--tone': 'var(--ochre)',
                '--p': pricing.lines.length ? pricing.unknownCount / pricing.lines.length : 0,
              })}
            >
              <i></i>
            </div>
            <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
              Manglende eller udløbne priser er ukendte — aldrig 0.
            </p>
          </div>
          <div className="stat reveal">
            <p className="label muted">Retter valgt</p>
            <p className="stat__num">
              {selectedDishes.length} / {data.days.length}
            </p>
            <div
              className="bar"
              role="presentation"
              style={cssVars({
                '--p': data.days.length ? selectedDishes.length / data.days.length : 0,
              })}
            >
              <i></i>
            </div>
            <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
              {data.locked ? 'Ugen er låst.' : 'Ugen låses, når du siger til i ugestarten.'}
            </p>
          </div>
          <div className="stat stat--donut reveal">
            <p className="label muted">Seneste bon</p>
            <svg className="donut" viewBox="0 0 40 40" width="72" height="72" role="img" aria-label="Ingen bon afstemt endnu">
              <circle className="track" cx="20" cy="20" r="15.915" />
              <circle className="val" cx="20" cy="20" r="15.915" pathLength="100" />
            </svg>
            <div className="od-stat">
              <p className="stat__num">
                — <small>%</small>
              </p>
              <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
                Ingen rigtig bon afstemt endnu (kommer i #28).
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
              {storeInfo.name} · {totalText} kr
            </span>
            {otherStoreHrefs.map((s) => (
              <a key={s} className="od-nowrap" href={startHref}>
                Skift til {STORES[s].name}
              </a>
            ))}
          </p>
          <StoreSeg value={storeKey} disabled={pending} onChange={changeStore} />
        </div>
        {error ? (
          <p className="err" role="alert">
            {error}
          </p>
        ) : null}
      </section>

      <section className="wrap section" id="retter" aria-labelledby="retterTitle">
        <div className="dishes__head">
          <h2 className="h2" id="retterTitle">
            Aftener, retter og indkøb
          </h2>
          <p className="label muted">
            {household(setup)} · {storeInfo.full}
          </p>
        </div>
        <div className="genrow">
          <a className="btn btn--ink btn--small" href={startHref}>
            Planlæg ugen
          </a>
          <a className="btn btn--line btn--small" href="/opskrifter">
            Egne opskrifter
          </a>
          <p className="mononote">
            {data.locked ? 'Ugen er låst — ændringer i planen opdaterer ikke indkøbslisten automatisk.' : 'Intet er låst endnu.'}
          </p>
        </div>
        <div id="dishes">
          {selectedDishes.length === 0 ? (
            <div className="dishes__empty">
              <div className="dishes__empty-copy">
                <p>Ingen retter valgt endnu — vælg aftener og egne retter i ugestarten.</p>
                <a className="btn btn--ink" href={startHref}>
                  Start ugen
                </a>
              </div>
              <div className="dishes__plate" id="emptyPlate">
                <EmptyPlateSvg />
              </div>
            </div>
          ) : (
            selectedDishes.map((dish, i) => {
              const day = dayDef(dish.dayKey);
              const rec = data.ownRecipes.find((r) => r.id === dish.recipeId);
              return (
                <article
                  key={dish.dayKey}
                  className="dish"
                  data-dish={day.key}
                  style={cssVars({ '--accent': 'var(--' + (day.key === 'man' ? 'sage' : day.key === 'tir' ? 'ochre' : day.key === 'tor' ? 'terra' : 'blue') + ')', '--i': i })}
                  aria-label={day.full}
                >
                  <span className="dish__cap" aria-hidden="true">
                    {day.full.slice(0, 1)}
                  </span>
                  <div className="dish__body">
                    <div className="dish__meta">
                      <span className="rule" aria-hidden="true"></span>
                      <span className="label">
                        0{i + 1} · {day.full}
                      </span>
                      <span className="chip" data-tone={data.locked ? 'sage' : undefined}>
                        {data.locked ? 'Låst' : 'Valgt'}
                      </span>
                    </div>
                    <h3 className="dish__name">{dish.recipeName}</h3>
                    <p className="dish__note">
                      <span className="label">Til {setup.kidName || 'husstanden'}</span>
                      {rec ? `${rec.servings} portioner · ${rec.minutes} min` : 'Egen opskrift'}
                    </p>
                    {rec ? (
                      <p className="mononote">
                        {rec.ingredients.length} ingredienser ·{' '}
                        {dish.priceOre == null ? 'Ukendt pris ud fra dagens tilbud' : priceText(dish.priceOre)}
                      </p>
                    ) : null}
                  </div>
                  <div className="dish__art">
                    <DishArt name={dish.recipeName} />
                  </div>
                  <div className="dish__side">
                    <p className="price">
                      {dish.priceOre == null ? 'Ukendt' : fmt(dish.priceOre / 100)} <small>KR</small>
                    </p>
                    <div className="dish__actions">
                      <a className="btn btn--ink btn--small" href={`/opskrifter/${encodeURIComponent(dish.recipeId)}`}>
                        Se ret <ArrowIcon />
                      </a>
                      <a className="btn btn--line btn--small" href={startHref}>
                        Skift ret
                      </a>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>

      <section className="wrap section" aria-labelledby="planLinesTitle">
        <h2 className="h2" id="planLinesTitle">
          Planens varer
        </h2>
        <p className="mononote">
          Priser beregnes kun ud fra husstandens egne tilbud for den planlagte uge. Ukendte priser
          vises som ukendte, aldrig som 0 eller eksempelpriser.
        </p>
        {pricing.lines.length === 0 ? (
          <p className="muted">Ingen varer endnu — vælg retter til aftenerne.</p>
        ) : (
          <ul className="reads">
            {pricing.lines.map((line) => (
              <li className="read" key={line.identity}>
                <span className="read__name">{line.name}</span>
                <span className="read__steps">
                  <span className="read__s">{line.qtyLabel}</span>
                  <span className="read__s">
                    {line.price.totalOre == null
                      ? 'Ukendt pris'
                      : `${formatOre(line.price.totalOre)} kr`}
                  </span>
                  {line.price.offer ? (
                    <span className="read__s">
                      Kilde: {line.price.offer.source === 'manual' ? 'manuel indtastning' : 'import'} · gyldig{' '}
                      {line.price.offer.validFrom}–{line.price.offer.validTo}
                    </span>
                  ) : null}
                  <span className="chip" data-tone={line.price.status === 'known' ? 'sage' : 'ochre'}>
                    {line.price.status === 'known' ? 'Kendt pris' : 'Ukendt pris'}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="teaser field-dark field-inset on-dark" aria-labelledby="cpTitle">
        <div>
          <p className="label reveal">
            Uge {data.week} · {data.year}
          </p>
          <h2 className="h2 mask mask-io" id="cpTitle" style={{ marginTop: 16 }}>
            <span>Madplanen, uden AI.</span>
          </h2>
        </div>
        <div className="prompts reveal">
          <a className="prompt" href={startHref}>
            <span>Vælg egne retter</span>
            <ArrowIcon />
          </a>
          <a className="prompt" href="/opskrifter">
            <span>Skriv en opskrift</span>
            <ArrowIcon />
          </a>
          <a className="prompt" href={shopHref}>
            <span>Åbn indkøbslisten</span>
            <ArrowIcon />
          </a>
        </div>
      </section>

      <div className="marquee" aria-label="Ugen i tal">
        <div className="marquee__track" aria-hidden="true" data-when="started">
          <span>
            Uge {data.week} · {data.year} · <b className="num">{totalText} kr</b> · {selectedDishes.length} retter ·{' '}
            {pricing.unknownCount} ukendte priser
          </span>
          <span>
            Uge {data.week} · {data.year} · <b className="num">{totalText} kr</b> · {selectedDishes.length} retter ·{' '}
            {pricing.unknownCount} ukendte priser
          </span>
        </div>
        <div className="marquee__track" aria-hidden="true" data-when="new">
          <span>Uge {data.week} · ikke startet · vælg aftener · vælg egne retter · lås ugen</span>
          <span>Uge {data.week} · ikke startet · vælg aftener · vælg egne retter · lås ugen</span>
        </div>
      </div>
    </>
  );
}
