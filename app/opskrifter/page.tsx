// Own recipes list (/opskrifter): server component. Reads the household's
// own recipes server-side via withHousehold() and renders them in the
// prototype's find-frame (design/reference/opskrifter.html). Example drafts
// are labelled as sketches and never presented as saved real recipes.

import type { Metadata } from 'next';
import type { CSSProperties } from 'react';
import { redirect } from 'next/navigation';
import { migrate, withHousehold } from '../../lib/db';
import { WEEKDAYS } from '../../lib/live-plan';
import { chooseRecipeForDayBound } from '../../lib/live-plan-actions';
import {
  allergenSummary,
  currentHouseholdId,
  exampleDraftLabel,
  isExampleDraftForm,
  rowToForm,
} from '../../lib/opskrifter/mapping';
import {
  assessRecipeAllergens,
  parseSelectedAllergens,
  type AllergenAssessment,
} from '../../lib/opskrifter/allergen-policy';

export const metadata: Metadata = {
  title: 'Egne opskrifter · gaffel.',
  description: 'Opskrifter, du selv har skrevet og gemt i jeres husstand.',
};

/* Read fresh from the database on every request; build never touches it. */
export const dynamic = 'force-dynamic';

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

type PageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function Page({ searchParams }: PageProps) {
  migrate();
  const sp = (await searchParams) ?? {};
  const valgfejl = (Array.isArray(sp.valgfejl) ? sp.valgfejl[0] : sp.valgfejl) === '1';
  /* No implicit default household on GET (#24 round 2): without a household
     created via /setup we show the empty state below instead. */
  const householdId = currentHouseholdId();
  const scope = householdId ? withHousehold(householdId) : null;
  const recipeRows = scope ? scope.ownRecipes.list() : [];
  const recipes = recipeRows.map(rowToForm);
  const selectedAllergens = parseSelectedAllergens(scope?.setups.get()?.allergens ?? '[]');
  const assessments = new Map<string, AllergenAssessment>(
    recipeRows.map((row) => [
      row.id,
      assessRecipeAllergens(row.ingredients_json, selectedAllergens),
    ]),
  );

  /* “Vælg til dag” (#24 round 3, #26 round 2): the action closure is bound
     to the household selected by this server render. It writes the
     week_items row first and only then redirects back here — the choice is
     never presented as made before the row exists. */
  async function chooseForDay(formData: FormData) {
    'use server';
    if (!householdId) redirect('/opskrifter?valgfejl=1');
    const result = await chooseRecipeForDayBound(
      householdId,
      String(formData.get('recipeId') ?? ''),
      String(formData.get('dag') ?? ''),
    );
    redirect(result.ok ? '/opskrifter' : '/opskrifter?valgfejl=1');
  }

  return (
    <main id="main">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      <section className="phead intro" aria-labelledby="pTitle">
        <p className="label fade" style={cssVars({ '--i': 0 })}>
          Egne opskrifter · {recipes.length} {recipes.length === 1 ? 'ret' : 'retter'}
        </p>
        <h1 className="phead__title" id="pTitle" style={{ maxWidth: '16ch' }}>
          <span className="mask" style={cssVars({ '--i': 1 })}>
            <span>Dine egne</span>
          </span>
          <span className="mask" style={cssVars({ '--i': 2 })}>
            <span>retter.</span>
          </span>
        </h1>
        <p className="phead__lead fade" style={cssVars({ '--i': 4 })}>
          Opskrifter, du selv har skrevet og gemt. De ligger på serveren under jeres husstand —
          ingredienser, mængder, trin og allergenstatus følger opskriften, når du åbner den igen.
        </p>
      </section>

      <div className="wrap find">
        <div className="find__bar fade" style={cssVars({ '--i': 5 })}>
          <p className="mononote">
            Kun jeres egne opskrifter vises her. Eksempelskitser er mærket og står ikke som gemte
            opskrifter.
          </p>
          {valgfejl ? (
            <p className="err" role="alert">
              Retten blev ikke valgt til dagen. Prøv igen.
            </p>
          ) : null}
          {householdId ? (
            <a className="btn btn--ink" href="/opskrifter/ny">
              Skriv en ny opskrift
            </a>
          ) : null}
        </div>

        {!householdId ? (
          <div className="pick__none">
            <p>Du har ingen husstand endnu. Opret jeres husstand først, så kan I skrive og gemme jeres egne opskrifter.</p>
            <p style={{ marginTop: 'var(--s4)' }}>
              <a className="btn btn--ink btn--small" href="/setup">
                Opsæt jeres husstand
              </a>
            </p>
          </div>
        ) : recipes.length === 0 ? (
          <div className="pick__none">
            <p>Du har ingen egne opskrifter endnu.</p>
            <p style={{ marginTop: 'var(--s4)' }}>
              <a className="btn btn--ink btn--small" href="/opskrifter/ny">
                Skriv din første opskrift
              </a>
            </p>
          </div>
        ) : (
          <ul className="find__list">
            {recipes.map((recipe) => {
              const example = isExampleDraftForm(recipe);
              const summary = allergenSummary(recipe.ingredients);
              const id = recipe.id ?? '';
              const allergen = assessments.get(id) ?? assessRecipeAllergens([], []);
              const conflict = !example && allergen.blocked;
              const hasSelected = selectedAllergens.length > 0;
              return (
                <li className="pick" key={id}>
                  <div className="pick__main">
                    <h2 className="pick__name">
                      {example ? (
                        recipe.name
                      ) : (
                        <a href={`/opskrifter/${id}`}>{recipe.name}</a>
                      )}
                    </h2>
                    <p className="pick__meta">
                      <span className="label">
                        {recipe.servings} portioner · {recipe.ingredients.length} ingredienser ·{' '}
                        {recipe.steps.length} trin
                      </span>
                      {example ? (
                        <span className="chip" data-tone="ochre">
                          {exampleDraftLabel()}
                        </span>
                      ) : (
                        <>
                          {summary.contains.length > 0 ? (
                            <span className="chip" data-tone="clay">
                              Indeholder allergen
                            </span>
                          ) : null}
                          {summary.unknown.length > 0 ? (
                            <span className="chip" data-tone="ochre">
                              {summary.unknown.length} ukendt allergenstatus
                            </span>
                          ) : null}
                          {hasSelected && allergen.decision === 'conflict' ? (
                            <span className="chip" data-tone="clay">
                              Konflikt med valgt allergen
                            </span>
                          ) : null}
                          {hasSelected && allergen.decision === 'unknown' ? (
                            <span className="chip" data-tone="ochre">
                              Kræver manuel kontrol
                            </span>
                          ) : null}
                          {hasSelected && allergen.decision === 'compatible' ? (
                            <span className="chip" data-tone="sage">
                              Ingen kendt konflikt
                            </span>
                          ) : null}
                        </>
                      )}
                    </p>
                    {example ? (
                      <p className="mononote">
                        Denne skitse er et eksempel og vises ikke som en gemt, færdig opskrift.
                      </p>
                    ) : null}
                    {!example && hasSelected && allergen.warning ? (
                      <p
                        id={`allergen-${id}`}
                        className={conflict ? 'err' : 'mononote'}
                        role={conflict ? 'alert' : 'status'}
                        data-allergen={allergen.decision}
                      >
                        {allergen.warning}
                      </p>
                    ) : null}
                    {!example && hasSelected && allergen.decision === 'compatible' ? (
                      <p className="mononote" data-allergen="compatible">
                        {allergen.summary}
                      </p>
                    ) : null}
                  </div>
                  <p className="pick__price">
                    <span className="num">{recipe.servings}</span> <small>portioner</small>
                  </p>
                  <div className="pick__act">
                    {example ? null : (
                      <>
                        <a className="btn btn--line btn--small" href={`/opskrifter/${id}`}>
                          Rediger
                        </a>
                        <form
                          action={chooseForDay}
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            gap: 'var(--s2)',
                          }}
                        >
                          <input type="hidden" name="recipeId" value={id} />
                          <label className="sr" htmlFor={`day-${id}`}>
                            Dag til {recipe.name}
                          </label>
                          <select className="pick__day" id={`day-${id}`} name="dag">
                            {WEEKDAYS.map((d) => (
                              <option key={d.key} value={d.key}>
                                {d.full}
                              </option>
                            ))}
                          </select>
                          <button
                            type="submit"
                            className="btn btn--ink btn--small"
                            disabled={conflict}
                            aria-describedby={conflict ? `allergen-${id}` : undefined}
                          >
                            Vælg til dag
                          </button>
                        </form>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <div className="bank__foot">
          <p className="mononote">
            Viser {recipes.length} {recipes.length === 1 ? 'egen opskrift' : 'egne opskrifter'}.
          </p>
          <a className="link" href="/uge/start">
            Tilbage til ugestart
          </a>
        </div>
      </div>
    </main>
  );
}
