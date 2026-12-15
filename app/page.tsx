// Ugeoverblik (/): server component. Reads the selected household's durable
// week plan from the database (#26) for an explicit ISO year/week (current
// Danish ISO week by default). No prototype seed, prices or localStorage
// fallback; with zero households the GET creates nothing.

import type { CSSProperties, ReactNode } from 'react';
import { WeekOverview } from '../components/week-overview';
import { getHousehold, listHouseholds, migrate } from '../lib/db';
import {
  requestedHouseholdId,
  resolveHouseholdSelection,
} from '../lib/gaffel-weekflow';
import { parseLiveWeekParams, liveWeekQuery } from '../lib/live-page';
import { loadLiveWeek } from '../lib/live-plan-store';
import type { OverviewActions, SavePlanSettingsInput } from '../lib/live-actions';
import { savePlanSettingsBound } from '../lib/live-plan-actions';

export const dynamic = 'force-dynamic';

type PageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

function Intro() {
  return (
    <section className="phead intro" aria-labelledby="pTitle">
      <p className="label fade" style={cssVars({ '--i': 0 })}>
        Ugeoverblik · jeres husstand
      </p>
      <h1 className="phead__title" id="pTitle" style={{ maxWidth: '18ch' }}>
        <span className="mask" style={cssVars({ '--i': 1 })}>
          <span>Én uge,</span>
        </span>
        <span className="mask" style={cssVars({ '--i': 2 })}>
          <span>én indkøbsliste.</span>
        </span>
      </h1>
      <p className="phead__lead fade" style={cssVars({ '--i': 4 })}>
        Planlæg ud fra jeres egne opskrifter og de tilbud, I selv har hentet ind.
      </p>
    </section>
  );
}

function HouseholdChooser({
  households,
  invalid,
  year,
  week,
}: {
  households: readonly { id: string; name: string }[];
  invalid: boolean;
  year: number;
  week: number;
}): ReactNode {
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
        valgte husstands opsætning, retter og tilbud.
      </p>
      <ul>
        {households.map((household) => (
          <li key={household.id}>
            <a href={`/?${liveWeekQuery(household.id, year, week)}`}>{household.name}</a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NoHouseholdState() {
  return (
    <section className="wrap" aria-labelledby="noHouseholdTitle">
      <div className="pick__none">
        <h2 className="h2" id="noHouseholdTitle">
          Ingen husstand endnu
        </h2>
        <p>
          Du har ingen husstand i databasen endnu. Opsæt husstanden, og vælg jeres egne retter, før
          ugen kan låses og blive til en indkøbsliste.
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
  const { year, week } = parseLiveWeekParams(sp);

  if (selection.kind !== 'selected') {
    return (
      <main id="main">
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
        <Intro />
        {selection.kind === 'none' ? (
          <NoHouseholdState />
        ) : (
          <HouseholdChooser
            households={households}
            invalid={requestedHouseholdId(requested).length > 0}
            year={year}
            week={week}
          />
        )}
      </main>
    );
  }

  const householdId = selection.household.id;
  const live = loadLiveWeek(householdId, year, week);

  /* The household is bound in the encrypted server-action closure, never
     accepted from the client payload. */
  async function savePlanSettings(input: SavePlanSettingsInput) {
    'use server';
    return savePlanSettingsBound(householdId, input);
  }
  const actions: OverviewActions = { savePlanSettings };

  return (
    <main id="main">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      <WeekOverview initial={live} actions={actions} />
    </main>
  );
}
