// Offers page (/tilbud): server component. Reads the household's weeks
// through withHousehold(id).weeks.list() and hands the flattened offers to
// the client editor. force-dynamic: this page reads the database at request
// time, so the build never touches it (same pattern as /import and /setup).
//
// Round 3 (fund 2): the household is never picked by list index. With one
// household it is used directly; with several, only an explicit
// ?husstand=<id> validated server-side via getHousehold() (see
// resolveHouseholdSelection in lib/gaffel-weekflow) selects one — otherwise
// a chooser is shown and the editor is not rendered at all, so nothing can
// be written to an unchosen household.
// Round 4 (fund 4): with no household yet this GET creates nothing —
// ingen husstands-/ugerækker oprettes (migrate() below may still run, so
// this is not a "no database write" promise). The same neutral state as
// /uge/start is shown instead (editor not rendered), with a link to
// /setup where the household is created.

import type { Metadata } from 'next';
import type { CSSProperties, ReactNode } from 'react';
/* Relative imports (not "@/…") so Vitest, which has no "@" alias configured,
   can load this page directly in test/tilbud.test.ts — same reason the
   server actions in ./actions use relative paths. */
import {
  assertOwnership,
  getHousehold,
  listHouseholds,
  migrate,
  withHousehold,
  type Household,
} from '../../lib/db';
import { requestedHouseholdId, resolveHouseholdSelection } from '../../lib/gaffel-weekflow';
import { collectWeekOffersDetailed } from '../../lib/tilbud/import';
import { OfferEditor } from '../../components/tilbud/offer-editor';

export const metadata: Metadata = {
  title: 'Dine tilbud · gaffel.',
  description: 'Indtast tilbud selv eller importér JSON — gaffel henter aldrig en avis.',
};

/* The offers are read fresh from the database on every request. */
export const dynamic = 'force-dynamic';

type PageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

function TilbudIntro() {
  return (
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
  );
}

function HouseholdChooser({
  households,
  invalid,
}: {
  households: readonly Household[];
  invalid: boolean;
}) {
  return (
    <section className="tilbud wrap" aria-labelledby="tilbudHouseholdTitle">
      <h2 className="h2" id="tilbudHouseholdTitle">
        Vælg husstand
      </h2>
      {invalid ? (
        <p className="err" role="alert">
          Den valgte husstand blev ikke fundet. Vælg en husstand nedenfor.
        </p>
      ) : null}
      <p className="muted">
        Der er flere husstande. Vælg den husstand, dine tilbud hører til — der vises og skrives
        kun for den valgte husstand.
      </p>
      <ul>
        {households.map((household) => (
          <li key={household.id}>
            <a href={`/tilbud?husstand=${encodeURIComponent(household.id)}`}>{household.name}</a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* Neutral state with no household yet — the same idea as /uge/start with
   zero households: nothing is created or read from a household on this
   GET, the editor is not rendered, and /setup is where the household is
   created. */
function NoHouseholdState() {
  return (
    <section className="tilbud wrap" aria-labelledby="tilbudNoHouseholdTitle">
      <div className="pick__none">
        <h2 className="h2" id="tilbudNoHouseholdTitle">
          Ingen husstand endnu
        </h2>
        <p>
          Du har ingen husstand endnu. Opret husstanden først, så kan du indtaste og importere
          dine egne tilbud.
        </p>
        <p style={{ marginTop: 'var(--s4)' }}>
          <a className="btn btn--ink btn--small" href="/setup">
            Opsæt husstanden
          </a>
        </p>
      </div>
    </section>
  );
}

export default async function Page({ searchParams }: PageProps = {}) {
  migrate();
  const households = listHouseholds();
  const sp = (await searchParams) || {};
  const requested = sp.husstand;
  const selection = resolveHouseholdSelection(households, requested, getHousehold);

  let content: ReactNode;
  if (selection.kind === 'none') {
    content = <NoHouseholdState />;
  } else if (selection.kind !== 'selected') {
    content = (
      <HouseholdChooser
        households={households}
        invalid={requestedHouseholdId(requested).length > 0}
      />
    );
  } else {
    const household = selection.household;
    const weeks = withHousehold(household.id).weeks.list();
    for (const week of weeks) assertOwnership(household.id, week);
    /* Round 6: detailed read — current week's posts shadow older ones,
       removal tombstones apply, and the skipped count reaches the UI. */
    const detailed = collectWeekOffersDetailed(weeks);
    content = (
      <OfferEditor
        householdId={household.id}
        initialOffers={detailed.offers}
        initialSkipped={detailed.skipped}
        nowIso={new Date().toISOString()}
      />
    );
  }

  return (
    <main id="main">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      <TilbudIntro />
      {content}
    </main>
  );
}
