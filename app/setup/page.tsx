// Setup page (/setup): server component. Reads households server-side via
// lib/db and hands the first household's saved setup (household_id stripped)
// to the client island as props.

import type { Metadata } from 'next';
import type { CSSProperties } from 'react';
import { SetupView, type SetupViewInitial } from '@/components/setup-view';
import { listHouseholds, migrate, withHousehold } from '@/lib/db';

export const metadata: Metadata = {
  title: '🐴 gaffel.',
  description: 'Opsæt jeres husstand — så er ugen jeres.',
};

/* The saved setup is read fresh from the database on every request. */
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

function SetupIntro() {
  return (
    <section className="phead intro" aria-labelledby="pTitle">
      <p className="label fade" style={cssVars({ '--i': 0 })}>
        Quick Setup · tre trin
      </p>
      <h1 className="phead__title" id="pTitle" style={{ maxWidth: '16ch' }}>
        <span className="mask" style={cssVars({ '--i': 1 })}>
          <span>Tredive sekunder,</span>
        </span>
        <span className="mask" style={cssVars({ '--i': 2 })}>
          <span>så er ugen din.</span>
        </span>
      </h1>
      <p className="phead__lead fade" style={cssVars({ '--i': 4 })}>
        Fortæl hvem der spiser med, hvor I handler, og hvad I altid skal være opmærksom på. Alt kan ændres senere.
      </p>
    </section>
  );
}

export default function Page() {
  migrate();
  const households = listHouseholds();
  const first = households[0] ?? null;
  const saved = first ? withHousehold(first.id).setups.get() : null;

  const initial: SetupViewInitial | undefined = saved
    ? {
        adults: saved.adults,
        kids: saved.kids,
        kidName: saved.kid_name,
        filters: parseList(saved.filters),
        zip: saved.zip,
        shops: parseList(saved.shops),
        protein: saved.protein || 'ingen præference',
        avoid: parseList(saved.avoid),
        allergens: parseList(saved.allergens),
      }
    : undefined;

  return (
    <main id="main">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      <SetupIntro />
      <SetupView householdName={first?.name ?? ''} initial={initial} />
    </main>
  );
}
