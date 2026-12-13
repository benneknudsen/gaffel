// Offers page (/tilbud): server component. Reads the household's weeks
// through withHousehold(id).weeks.list() and hands the flattened offers to
// the client editor. force-dynamic: this page reads the database at request
// time, so the build never touches it (same pattern as /import and /setup).

import type { Metadata } from 'next';
import type { CSSProperties } from 'react';
import { ensureHousehold, listHouseholds, migrate, withHousehold } from '@/lib/db';
import { collectStoredOffers } from '@/lib/tilbud/import';
import { OfferEditor } from '@/components/tilbud/offer-editor';

export const metadata: Metadata = {
  title: 'Dine tilbud · gaffel.',
  description: 'Indtast tilbud selv eller importér JSON — gaffel henter aldrig en avis.',
};

/* The offers are read fresh from the database on every request. */
export const dynamic = 'force-dynamic';

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

export default function Page() {
  migrate();
  const household = listHouseholds()[0] ?? ensureHousehold('Husstanden');
  const weeks = withHousehold(household.id).weeks.list();
  const offers = collectStoredOffers(weeks.map((week) => week.offers));

  return (
    <main id="main">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      <section className="phead intro" aria-labelledby="tilbudPageTitle">
        <p className="label fade" style={cssVars({ '--i': 0 })}>
          Tilbud · dine egne
        </p>
        <h1 className="phead__title" id="tilbudPageTitle" style={{ maxWidth: '16ch' }}>
          <span className="mask" style={cssVars({ '--i': 1 })}>
            <span>Tilbud, du selv</span>
          </span>
          <span className="mask" style={cssVars({ '--i': 2 })}>
            <span>har hentet ind.</span>
          </span>
        </h1>
        <p className="phead__lead fade" style={cssVars({ '--i': 4 })}>
          Indtast et tilbud selv, eller importér en JSON-fil fra dit eget værktøj. gaffel henter
          aldrig en avis, og import alene giver ikke ret til modelbehandling — kun tilbud med
          proveniens som bruger-indtastet eller bruger-importeret kan bruges videre.
        </p>
      </section>
      <OfferEditor
        householdId={household.id}
        initialOffers={offers}
        nowIso={new Date().toISOString()}
      />
    </main>
  );
}
