// Week start page (/uge/start): server component. The intro is static markup
// ported verbatim from design/reference/ugestart.html's phead section.
// Setup and offers are read server-side from the household's own records
// (#25): setups.get() via withHousehold(id) and the offers stored in the
// household's weeks — never from the browser copy. force-dynamic: the page
// reads the database at request time, so the build never touches it.

import type { Metadata } from 'next';
import type { CSSProperties } from 'react';
import { WeekStartView } from '@/components/week-start-view';
import { listHouseholds, migrate, withHousehold } from '@/lib/db';
import { collectStoredOffers } from '@/lib/tilbud/import';
import { seedWeek, type Setup } from '@/lib/gaffel-state';

export const metadata: Metadata = {
  title: '🐴 gaffel.',
  description: 'Ugen starter her — fire trin til fire retter.',
};

/* The saved setup and offers are read fresh from the database per request. */
export const dynamic = 'force-dynamic';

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

export default function Page() {
  migrate();
  const first = listHouseholds()[0] ?? null;
  const scope = first ? withHousehold(first.id) : null;
  const saved = scope ? scope.setups.get() : null;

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

  const offers = scope ? collectStoredOffers(scope.weeks.list().map((week) => week.offers)) : [];

  const seed = seedWeek(46, setup);

  return (
    <main id="main">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      <WeekStartIntro />
      <WeekStartView seedSetup={setup} seed46={seed} seed={seed} offers={offers} />
    </main>
  );
}
