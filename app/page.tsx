// Ugeoverblik (/): server component. The deterministic seed week (45, draft)
// is computed here and handed to the client island, so the server-rendered
// HTML and the first client render are identical.

import { WeekOverview } from '@/components/week-overview';
import { seedWeek, setup0 } from '@/lib/gaffel-state';

export default function Page() {
  const setup = setup0();
  const initialState = seedWeek(45, setup);
  return (
    <main id="main">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      <WeekOverview initialState={initialState} initialSetup={setup} />
    </main>
  );
}
