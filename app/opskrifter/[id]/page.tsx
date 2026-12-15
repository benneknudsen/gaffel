// Edit one own recipe (/opskrifter/[id]): server component. Reads the recipe
// through withHousehold() (household_id is never sent to the client); a
// foreign household's recipe maps to a generic 404 via notFound() — the
// OwnershipError itself never leaves the server. The id 'ny' opens a blank
// editor for a new recipe. Example drafts are shown as labelled sketches,
// never as saved real recipes.

import type { Metadata } from 'next';
import type { CSSProperties } from 'react';
import { notFound } from 'next/navigation';
import {
  OwnershipError,
  migrate,
  withHousehold,
  type OwnRecipeRecord,
} from '@/lib/db';
import { RecipeEditor } from '@/components/opskrifter/recipe-editor';
import {
  currentHouseholdId,
  exampleDraftLabel,
  isExampleDraftForm,
  rowToForm,
  type OwnRecipeForm,
} from '@/lib/opskrifter/mapping';
import {
  assessRecipeAllergens,
  parseSelectedAllergens,
} from '@/lib/opskrifter/allergen-policy';

export const metadata: Metadata = {
  title: 'Rediger opskrift · gaffel.',
  description: 'Rediger jeres egen opskrift — ingredienser, trin og allergenstatus.',
};

/* Read fresh from the database on every request; build never touches it. */
export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ id: string }>;
};

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

export default async function Page({ params }: PageProps) {
  const { id } = await params;
  migrate();
  /* No implicit default household on GET (#24 round 2): without a household
     created via /setup we show the empty state below instead. */
  const householdId = currentHouseholdId();
  const isNew = id === 'ny';

  if (!householdId) {
    return (
      <main id="main">
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
        <section className="phead intro" aria-labelledby="pTitle">
          <p className="label fade" style={cssVars({ '--i': 0 })}>
            Egen opskrift
          </p>
          <h1 className="phead__title" id="pTitle" style={{ maxWidth: '20ch' }}>
            <span className="mask" style={cssVars({ '--i': 1 })}>
              <span>Ingen husstand endnu.</span>
            </span>
          </h1>
          <p className="phead__lead fade" style={cssVars({ '--i': 4 })}>
            <a className="link" href="/opskrifter">
              ← Alle dine opskrifter
            </a>
          </p>
        </section>

        <div className="wrap" style={{ maxWidth: '860px' }}>
          <div className="pick__none">
            <p>Du har ingen husstand endnu. Opret jeres husstand først, så kan I skrive og gemme jeres egne opskrifter.</p>
            <p style={{ marginTop: 'var(--s4)' }}>
              <a className="btn btn--ink btn--small" href="/setup">
                Opsæt jeres husstand
              </a>
            </p>
          </div>
        </div>
      </main>
    );
  }

  const scope = withHousehold(householdId);
  const selectedAllergens = parseSelectedAllergens(scope.setups.get()?.allergens ?? '[]');
  let initial: OwnRecipeForm | null = null;
  let initialAllergen = null;
  if (!isNew) {
    let row: OwnRecipeRecord | null = null;
    try {
      row = scope.ownRecipes.getById(id);
    } catch (err) {
      if (err instanceof OwnershipError) {
        notFound();
      }
      throw err;
    }
    if (!row) {
      notFound();
    }
    initial = rowToForm(row);
    initialAllergen = assessRecipeAllergens(row.ingredients_json, selectedAllergens);
  }

  const example = isExampleDraftForm(initial);

  return (
    <main id="main">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      <section className="phead intro" aria-labelledby="pTitle">
        <p className="label fade" style={cssVars({ '--i': 0 })}>
          {isNew ? 'Ny opskrift' : 'Egen opskrift'}
        </p>
        <h1 className="phead__title" id="pTitle" style={{ maxWidth: '20ch' }}>
          <span className="mask" style={cssVars({ '--i': 1 })}>
            <span>{isNew ? 'Skriv en ny opskrift.' : initial?.name}</span>
          </span>
        </h1>
        <p className="phead__lead fade" style={cssVars({ '--i': 4 })}>
          <a className="link" href="/opskrifter">
            ← Alle dine opskrifter
          </a>
        </p>
      </section>

      <div className="wrap" style={{ maxWidth: '860px' }}>
        {example ? (
          <div className="rec__notice">
            <p className="label">{exampleDraftLabel()}</p>
            <p>
              Denne skitse er et eksempel og vises ikke som en gemt, færdig opskrift. Skriv i stedet
              jeres egen opskrift med ingredienser, mængder og trin.
            </p>
            <p>
              <a className="btn btn--ink btn--small" href="/opskrifter/ny">
                Skriv en ny opskrift
              </a>
            </p>
          </div>
        ) : (
          <RecipeEditor
            initial={initial}
            selectedAllergens={selectedAllergens}
            initialAllergen={initialAllergen}
          />
        )}
      </div>
    </main>
  );
}
