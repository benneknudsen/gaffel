// Week start page (/uge/start): server component. The intro is static markup
// ported verbatim from design/reference/ugestart.html's phead section.
// Setup and offers are read server-side from the household's own records
// (#25): setups.get() via withHousehold(id) and the offers that apply to
// the planned weeks via offers.listValid() — the same table /tilbud reads,
// so a removed offer cannot reappear in the plan path. The planned week
// (round 3, fund 1) is the seed week's Monday..Sunday, never today: the
// view plans weeks 45–47, so offers are fetched for that whole span and
// the view filters/statuses them against the selected week. force-dynamic:
// the page reads the database at request time, so the build never touches it.
//
// Round 3 (fund 2): the household is never picked by list index. With one
// household it is used directly; with none, the neutral setup below is
// used and nothing is read from a household; with several, only an
// explicit ?husstand=<id> validated server-side via getHousehold() (see
// resolveHouseholdSelection in lib/gaffel-weekflow) selects one —
// otherwise a chooser is shown and the week-start view is not rendered.

import type { Metadata } from 'next';
import type { CSSProperties } from 'react';
import { WeekStartView } from '@/components/week-start-view';
import {
  assertOwnership,
  getHousehold,
  listHouseholds,
  migrate,
  withHousehold,
  type Household,
} from '@/lib/db';
import { offerFromRecord } from '@/lib/tilbud/import';
import {
  plannedWeekRange,
  plannedWeeksRange,
  requestedHouseholdId,
  resolveHouseholdSelection,
  withRealOffers,
} from '@/lib/gaffel-weekflow';
import { seedWeek, type Setup } from '@/lib/gaffel-state';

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
}: {
  households: readonly Household[];
  invalid: boolean;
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
            <a href={`/uge/start?husstand=${encodeURIComponent(household.id)}`}>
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
        Vælg aftener og butikker. gaffel bruger de tilbud, du har hentet ind, og foreslår fire retter — intet er låst,
        før du siger til.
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

  if (selection.kind === 'choose') {
    return (
      <main id="main">
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
        <WeekStartIntro />
        <HouseholdChooser households={households} invalid={requestedHouseholdId(requested).length > 0} />
      </main>
    );
  }

  const selected = selection.kind === 'selected' ? selection.household : null;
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

  /* The planned week (round 3, fund 1): the seed week's Monday..Sunday
     from its week number + ISO week-year — historical weeks included.
     Offers are fetched for the whole plannable span (weeks 45–47) so the
     view can switch weeks; the view filters and statuses them against
     the selected week. Status is measured against the planned week,
     never today. */
  const plannedState = seedWeek(46, setup);
  const plannedRange = plannedWeekRange(plannedState.week);
  const fetchRange = plannedWeeksRange();
  const offers = scope
    ? scope.offers.listValid(fetchRange.from, fetchRange.to).map(offerFromRecord)
    : [];

  /* The seed week's demo flyers are replaced by the same server-read,
     validated offers step 03 lists, so no demo offer reaches the plan
     path even on first render (#25 round 2). */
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
      />
    </main>
  );
}
