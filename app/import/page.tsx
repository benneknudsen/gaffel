// Import page (/import): server component. Loads the households from the
// database and hands only { id, name } to the client island — database
// rows other than the household root are never sent to the client.
// force-dynamic: this page reads the database at request time, so the
// build never touches it.

import type { Metadata } from 'next';
import { ensureHousehold, listHouseholds, migrate } from '@/lib/db';
import { ImportBrowserState } from '@/components/import-browserstate';

export const metadata: Metadata = {
  title: 'Importér dine data · gaffel.',
  description: 'Se hvad der ligger gemt i browseren, og importér det til din husstand.',
};

export const dynamic = 'force-dynamic';

export default function Page() {
  migrate();
  let households = listHouseholds();
  if (households.length === 0) {
    // Find-or-create (never createHousehold): a fresh database still gets
    // exactly one target household, and repeated visits return the same
    // row instead of accumulating duplicates.
    households = [ensureHousehold('Husstanden')];
  }

  return (
    <main id="main">
      <section className="phead intro" aria-labelledby="importPageTitle">
        <p className="label">Browserdata · import</p>
        <h1 className="phead__title" id="importPageTitle">
          Tag dine data med ind i husstanden.
        </h1>
        <p className="phead__lead">
          Først ser du, hvad der ligger i browseren. Du vælger selv, om det bliver importeret —
          og noget bliver ikke overskrevet, uden at du har valgt det.
        </p>
      </section>
      <ImportBrowserState
        households={households.map((h) => ({ id: h.id, name: h.name }))}
      />
    </main>
  );
}
