// Week start page (/uge/start): server component. Reads the selected
// household's setup, own recipes, durable week plan and offers server-side
// for an explicit ISO year/week (current Danish ISO week by default). The
// #26 flow selects one or more nights and one own recipe per night — no AI
// or offer is required, and no prototype seed/prices/localStorage fallback
// reaches the view. force-dynamic: the page reads the database per request.

import type { Metadata } from 'next';
import type { CSSProperties } from 'react';
import { WeekStartView } from '../../../components/week-start-view';
import {
  assertOwnership,
  getHousehold,
  listHouseholds,
  migrate,
  withHousehold,
  type Household,
} from '../../../lib/db';
import { offerFromRecord } from '../../../lib/tilbud/import';
import {
  plannedWeekRange,
  requestedHouseholdId,
  resolveHouseholdSelection,
  withRealOffers,
} from '../../../lib/gaffel-weekflow';
import type { Setup, WeekState } from '../../../lib/gaffel-state';
import type { StoreKey } from '../../../lib/gaffel-data';
import { parseLiveWeekParams } from '../../../lib/live-page';
import { loadLiveWeek } from '../../../lib/live-plan-store';
import type {
  ChoosePlanRecipeInput,
  LockPlanWeekInput,
  RemovePlanDishInput,
  SavePlanSettingsInput,
  WeekStartActions,
} from '../../../lib/live-actions';
import {
  choosePlanRecipeBound,
  lockPlanWeekBound,
  removePlanDishBound,
  savePlanSettingsBound,
} from '../../../lib/live-plan-actions';

export const metadata: Metadata = {
  title: '🐴 gaffel.',
  description: 'Ugen starter her — fire trin til fire retter.',
};

/* The saved setup and offers are read fresh from the database per request. */
export const dynamic = 'force-dynamic';

type PageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

function parseList(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/* Neutral defaults when the household has no saved setup yet — the same
   starting point as /setup for a new household (no demo kid, zip or shops). */
const NEUTRAL_SETUP: Setup = {
  adults: 2,
  kids: 0,
  kidName: '',
  filters: [],
  zip: '',
  shops: [],
  ai: '',
  weekStores: null,
  protein: 'ingen præference',
  avoid: [],
  allergens: [],
};

function HouseholdChooser({
  households,
  invalid,
  year,
  week,
}: {
  households: readonly Household[];
  invalid: boolean;
  year: number;
  week: number;
}) {
  return (
    <section className="wrap" aria-labelledby="ugeHouseholdTitle">
      <h2 className="h2" id="ugeHouseholdTitle">
        Vælg husstand
      </h2>
      {invalid ? (
        <p className="err" role="alert">
          Den valgte husstand blev ikke fundet. Vælg en husstand nedenfor.
        </p>
      ) : null}
      <p className="muted">
        Der er flere husstande. Vælg den husstand, ugen hører til — der vises og bruges kun den
        valgte husstands opsætning og tilbud.
      </p>
      <ul>
        {households.map((household) => (
          <li key={household.id}>
            <a
              href={`/uge/start?husstand=${encodeURIComponent(household.id)}&aar=${year}&uge=${week}`}
            >
              {household.name}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function WeekStartIntro() {
  return (
    <section className="phead intro" aria-labelledby="pTitle">
      <p className="label fade" style={cssVars({ '--i': 0 })}>
        Ugestart · fire trin
      </p>
      <h1 className="phead__title" id="pTitle">
        <span className="mask" style={cssVars({ '--i': 1 })}>
          <span>Ny uge,</span>
        </span>
        <span className="mask" style={cssVars({ '--i': 2 })}>
          <span>nye aviser.</span>
        </span>
      </h1>
      <p className="phead__lead fade" style={cssVars({ '--i': 4 })}>
        Vælg aftener og dine egne retter. gaffel bruger de tilbud, du har hentet ind, hvis du vil
        se priser — intet er låst, før du siger til.
      </p>
    </section>
  );
}

export default async function Page({ searchParams }: PageProps = {}) {
  migrate();
  const households = listHouseholds();
  const sp = (await searchParams) || {};
  const requested = sp.husstand;
  const selection = resolveHouseholdSelection(households, requested, getHousehold);
  const { year, week } = parseLiveWeekParams(sp);

  if (selection.kind === 'choose') {
    return (
      <main id="main">
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
        <WeekStartIntro />
        <HouseholdChooser
          households={households}
          invalid={requestedHouseholdId(requested).length > 0}
          year={year}
          week={week}
        />
      </main>
    );
  }

  if (selection.kind === 'none') {
    return (
      <main id="main">
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
        <WeekStartIntro />
        <section className="wrap" aria-labelledby="ugeNoHouseholdTitle">
          <div className="pick__none">
            <h2 className="h2" id="ugeNoHouseholdTitle">
              Ingen husstand endnu
            </h2>
            <p>
              Opsæt jeres husstand og skriv mindst én egen opskrift, så kan I vælge retter til ugens
              aftener og låse ugen.
            </p>
            <p style={{ marginTop: 'var(--s4)' }}>
              <a className="btn btn--ink btn--small" href="/setup">
                Opsæt husstanden
              </a>
            </p>
          </div>
        </section>
      </main>
    );
  }

  const selected = selection.kind === 'selected' ? selection.household : null;
  const boundHouseholdId = selected ? selected.id : '';

  /* Actions close over the household selected by this server render; the
     client payload never carries a household id. */
  async function savePlanSettings(input: SavePlanSettingsInput) {
    'use server';
    return savePlanSettingsBound(boundHouseholdId, input);
  }
  async function choosePlanRecipe(input: ChoosePlanRecipeInput) {
    'use server';
    return choosePlanRecipeBound(boundHouseholdId, input);
  }
  async function removePlanDish(input: RemovePlanDishInput) {
    'use server';
    return removePlanDishBound(boundHouseholdId, input);
  }
  async function lockPlanWeek(input: LockPlanWeekInput) {
    'use server';
    return lockPlanWeekBound(boundHouseholdId, input);
  }
  const actions: WeekStartActions = {
    savePlanSettings,
    choosePlanRecipe,
    removePlanDish,
    lockPlanWeek,
  };
  const scope = selected ? withHousehold(selected.id) : null;
  const saved = scope ? scope.setups.get() : null;
  if (saved && selected) assertOwnership(selected.id, saved);

  const setup: Setup = saved
    ? {
        adults: saved.adults,
        kids: saved.kids,
        kidName: saved.kid_name,
        filters: parseList(saved.filters),
        zip: saved.zip,
        shops: parseList(saved.shops),
        ai: saved.ai,
        weekStores: saved.week_stores ? parseList(saved.week_stores) : null,
        protein: saved.protein || 'ingen præference',
        avoid: parseList(saved.avoid),
        allergens: parseList(saved.allergens),
      }
    : { ...NEUTRAL_SETUP };

  const live = loadLiveWeek(selected!.id, year, week);

  /* A neutral WeekState shell carries only the live week number/status/offers
     for the ported weekflow helpers; it never carries seed prices. The
     exact legacy call plannedWeekRange(plannedState.week) is replaced with
     the explicit ISO year below so weeks around New Year stay exact. */
  const plannedState: WeekState = {
    week: live.week,
    weekStatus: live.status,
    days: live.days,
    stores: live.stores,
    offers: {},
    store: live.store as StoreKey,
    pick: {},
    recipe: {},
    lock: {},
    kept: {},
    checked: [],
    extra: [],
    news: '',
  };
  const plannedRange = plannedWeekRange(plannedState.week, live.year);
  const fetchRange = plannedWeekRange(live.week, live.year);
  const offers = scope
    ? scope.offers.listValid(fetchRange.from, fetchRange.to).map(offerFromRecord)
    : [];
  const seed = withRealOffers(plannedState, offers, plannedRange);

  return (
    <main id="main">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      <WeekStartIntro />
      <WeekStartView
        seedSetup={setup}
        seed46={seed}
        seed={seed}
        offers={offers}
        householdId={selected ? selected.id : null}
        householdCount={households.length}
        live={live}
        year={live.year}
        week={live.week}
        actions={actions}
      />
    </main>
  );
}
