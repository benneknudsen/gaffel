// Shopping page (/indkoeb): server component. Reads the selected household's
// durable plan and locked snapshot from the database (#26) for an explicit
// ISO year/week (current Danish ISO week by default). Prices come from the
// household's own offers valid on the Danish today; no prototype seed,
// example prices or localStorage fallback is used for the shopping list.

import type { Metadata } from 'next';
import type { CSSProperties, ReactNode } from 'react';
import { ShoppingView } from '../../components/shopping-view';
import { getHousehold, listHouseholds, migrate } from '../../lib/db';
import {
  requestedHouseholdId,
  resolveHouseholdSelection,
} from '../../lib/gaffel-weekflow';
import { parseLiveWeekParams, liveWeekQuery } from '../../lib/live-page';
import { loadLiveWeek } from '../../lib/live-plan-store';
import type { SaveReceiptInput } from '../../lib/manual-receipt';
import { listReceiptsForHousehold, saveReceiptBound } from './actions';
import type {
  AddShoppingExtraInput,
  RefreshShoppingListInput,
  RemoveShoppingExtraInput,
  ReorderShoppingLinesInput,
  SetShoppingLineCheckedInput,
  ShoppingActions,
  UpdateShoppingExtraInput,
} from '../../lib/live-actions';
import {
  addShoppingExtraBound,
  refreshShoppingListBound,
  removeShoppingExtraBound,
  reorderShoppingLinesBound,
  setShoppingLineCheckedBound,
  updateShoppingExtraBound,
} from '../../lib/live-plan-actions';

export const metadata: Metadata = {
  title: '🐴 gaffel.',
  description: 'Kurven, hylde for hylde — uden at glemme noget.',
};

export const dynamic = 'force-dynamic';

type PageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

function ShoppingIntro({ year, week }: { year: number; week: number }) {
  return (
    <section className="phead intro" aria-labelledby="pTitle">
      <p className="label fade" style={cssVars({ '--i': 0 })}>
        <span data-bind="week">
          Uge {week} · {year}
        </span>{' '}
        · indkøb &amp; kvittering
      </p>
      <h1 className="phead__title" id="pTitle">
        <span className="mask" style={cssVars({ '--i': 1 })}>
          <span>Kurven, hylde</span>
        </span>
        <span className="mask" style={cssVars({ '--i': 2 })}>
          <span>for hylde.</span>
        </span>
      </h1>
      <p className="phead__lead fade" style={cssVars({ '--i': 4 })}>
        Kryds af, mens du går gennem butikken. Indkøbslisten er et fast snapshot af den låste uge —
        og viser kun priser fra husstandens egne gyldige tilbud.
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
    <section className="wrap" aria-labelledby="indkoebHouseholdTitle">
      <h2 className="h2" id="indkoebHouseholdTitle">
        Vælg husstand
      </h2>
      {invalid ? (
        <p className="err" role="alert">
          Den valgte husstand blev ikke fundet. Vælg en husstand nedenfor.
        </p>
      ) : null}
      <p className="muted">
        Der er flere husstande. Vælg den husstand, indkøbslisten hører til — der vises kun den
        valgte husstands opsætning, retter og tilbud.
      </p>
      <ul>
        {households.map((household) => (
          <li key={household.id}>
            <a href={`/indkoeb?${liveWeekQuery(household.id, year, week)}`}>{household.name}</a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NoHouseholdState() {
  return (
    <section className="emptyweek" aria-labelledby="noHouseholdTitle">
      <h2 className="h2" id="noHouseholdTitle">
        Ingen husstand endnu.
      </h2>
      <p>Opsæt husstanden, før der kan laves en madplan og en indkøbsliste.</p>
      <a className="btn btn--ink" href="/setup">
        Opsæt husstanden
      </a>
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

  const boundHouseholdId = selection.kind === 'selected' ? selection.household.id : '';

  /* Every action is closed over the server-selected household. A stored
     client tab cannot switch household through the action payload. */
  async function refreshShoppingList(input: RefreshShoppingListInput) {
    'use server';
    return refreshShoppingListBound(boundHouseholdId, input);
  }
  async function setShoppingLineChecked(input: SetShoppingLineCheckedInput) {
    'use server';
    return setShoppingLineCheckedBound(boundHouseholdId, input);
  }
  async function addShoppingExtra(input: AddShoppingExtraInput) {
    'use server';
    return addShoppingExtraBound(boundHouseholdId, input);
  }
  async function updateShoppingExtra(input: UpdateShoppingExtraInput) {
    'use server';
    return updateShoppingExtraBound(boundHouseholdId, input);
  }
  async function removeShoppingExtra(input: RemoveShoppingExtraInput) {
    'use server';
    return removeShoppingExtraBound(boundHouseholdId, input);
  }
  async function reorderShoppingLines(input: ReorderShoppingLinesInput) {
    'use server';
    return reorderShoppingLinesBound(boundHouseholdId, input);
  }
  async function saveReceipt(input: SaveReceiptInput) {
    'use server';
    return saveReceiptBound(boundHouseholdId, input);
  }
  const actions: ShoppingActions = {
    refreshShoppingList,
    setShoppingLineChecked,
    addShoppingExtra,
    updateShoppingExtra,
    removeShoppingExtra,
    reorderShoppingLines,
    saveReceipt,
  };

  let content: ReactNode;
  if (selection.kind === 'none') {
    content = <NoHouseholdState />;
  } else if (selection.kind !== 'selected') {
    content = (
      <HouseholdChooser
        households={households}
        invalid={requestedHouseholdId(requested).length > 0}
        year={year}
        week={week}
      />
    );
  } else {
    const live = loadLiveWeek(selection.household.id, year, week);
    const receipts = listReceiptsForHousehold(selection.household.id, year, week);
    content = (
      <ShoppingView initial={live} initialReceipts={receipts} actions={actions} />
    );
  }

  return (
    <main id="main">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      <ShoppingIntro year={year} week={week} />
      {content}
    </main>
  );
}
