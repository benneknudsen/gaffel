// Recipe page (/opskrift/[id]): server component. The deterministic seed
// (week 45, default setup) is computed here and handed to the client island,
// so the server-rendered HTML and the first client render are identical.
// ?dag= picks the week slot (findDish semantics: key, short day name or full
// day name) and the day's picked recipe wins over [id]; without a matching
// day the recipe at [id] is shown directly. ?state= forces a demo state and
// ?kok=1 opens cook mode (issue #04) as URL state.

import type { Metadata } from 'next';
import { RecipeView } from '@/components/recipe-view';
import { DISHES, type Dish } from '@/lib/gaffel-data';
import { seedWeek, setup0 } from '@/lib/gaffel-state';

export const metadata: Metadata = {
  title: 'gaffel. — Opskrift',
};

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

const DAY_FULL: Record<string, string> = {
  man: 'mandag',
  tir: 'tirsdag',
  ons: 'onsdag',
  tor: 'torsdag',
  fre: 'fredag',
  lor: 'lørdag',
  son: 'søndag',
};

function findDish(p: string): Dish | null {
  if (!p) return null;
  return (
    DISHES.find((d) => d.key === p || d.day.toLowerCase() === p || DAY_FULL[d.key] === p) || null
  );
}

function paramValue(v: string | string[] | undefined): string {
  if (Array.isArray(v)) return v[0] || '';
  return v || '';
}

export default async function Page({ params, searchParams }: PageProps) {
  const { id } = await params;
  const sp = (await searchParams) || {};
  const dayParam = paramValue(sp.dag).trim().toLowerCase();
  const forcedState = paramValue(sp.state).trim().toLowerCase();
  const cookMode = paramValue(sp.kok).trim() === '1';

  const setup = setup0();
  const initialState = seedWeek(45, setup);
  const dishByDag = findDish(dayParam);
  const dayMatch = dayParam ? dishByDag !== null : true;
  const dish = dishByDag || DISHES.find((d) => d.def === id) || null;

  return (
    <main id="main">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      <RecipeView
        routeId={id}
        dayParam={dayParam}
        forcedState={forcedState}
        dish={dish}
        dayMatch={dayMatch}
        initialState={initialState}
        initialSetup={setup}
        initialWrittenAt={new Date().toISOString()}
        cookMode={cookMode}
      />
    </main>
  );
}
