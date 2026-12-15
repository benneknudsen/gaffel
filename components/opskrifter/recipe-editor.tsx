// Own-recipe editor (#24): client island for creating and editing a full
// recipe — ingredients with quantities, steps, servings and an explicit
// per-ingredient allergen status. Saving goes through the server actions in
// app/opskrifter/actions.ts (server-side, per household, no AI). Allergen
// status is three-valued: 'ukendt' is the default and is never 'fri'.

"use client";

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  deleteOwnRecipe,
  saveOwnRecipe,
  type OwnRecipeFieldErrors,
  type OwnRecipeIngredientInput,
  type OwnRecipeStepInput,
} from '@/app/opskrifter/actions';
import type { AllergenStatus, OwnRecipeForm } from '@/lib/opskrifter/mapping';
import {
  assessRecipeAllergens,
  type AllergenAssessment,
} from '@/lib/opskrifter/allergen-policy';

interface IngredientRow {
  /* Stable id from the read form (#24 round 4): sent back unchanged so the
     save merges on sid, never on position. Absent on a newly added row. */
  sid?: string;
  name: string;
  qty: string;
  unit: string;
  allergenStatus: AllergenStatus;
  allergen: string;
  /* Imported per-ingredient prices: carried through unchanged on save,
     never shown or edited here (#24 round 2). */
  lidl?: number;
  rema?: number;
}

interface StepRow {
  /* Stable id from the read form (#24 round 4), sent back unchanged. */
  sid?: string;
  title: string;
  description: string;
  /* Imported step timer: carried through unchanged on save, never shown
     or edited here (#24 round 3) — dropping it here would reset it to 0. */
  timerSec?: number;
}

const emptyIngredient = (): IngredientRow => ({
  name: '',
  qty: '',
  unit: '',
  allergenStatus: 'ukendt',
  allergen: '',
});

const emptyStep = (): StepRow => ({ title: '', description: '' });

const ALLERGEN_OPTIONS: Array<{ value: AllergenStatus; label: string }> = [
  { value: 'ukendt', label: 'Ukendt' },
  { value: 'indeholder', label: 'Indeholder' },
  { value: 'fri', label: 'Fri for allergener' },
];

export function RecipeEditor({
  initial,
  selectedAllergens = [],
  initialAllergen = null,
}: {
  initial: OwnRecipeForm | null;
  selectedAllergens?: string[];
  initialAllergen?: AllergenAssessment | null;
}) {
  const router = useRouter();
  const [name, setName] = useState(initial?.name ?? '');
  const [servings, setServings] = useState(initial ? String(initial.servings) : '4');
  const [minutes, setMinutes] = useState(
    initial && initial.minutes > 0 ? String(initial.minutes) : '',
  );
  const [ingredients, setIngredients] = useState<IngredientRow[]>(
    initial && initial.ingredients.length
      ? initial.ingredients.map((ing) => ({
          sid: ing.sid,
          name: ing.name,
          qty: String(ing.qty),
          unit: ing.unit,
          allergenStatus: ing.allergenStatus,
          allergen: ing.allergen ?? '',
          lidl: ing.lidl,
          rema: ing.rema,
        }))
      : [emptyIngredient()],
  );
  const [steps, setSteps] = useState<StepRow[]>(
    initial && initial.steps.length
      ? initial.steps.map((s) => ({
          sid: s.sid,
          title: s.title,
          description: s.description,
          timerSec: s.timerSec,
        }))
      : [emptyStep()],
  );
  const [fieldErrors, setFieldErrors] = useState<OwnRecipeFieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [allergenTouched, setAllergenTouched] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  function clearError(key: keyof OwnRecipeFieldErrors) {
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  }

  function focusFirstInvalid(errors: OwnRecipeFieldErrors) {
    const order: Array<[keyof OwnRecipeFieldErrors, string]> = [
      ['name', 'ownName'],
      ['servings', 'ownServings'],
      ['minutes', 'ownMinutes'],
      ['ingredients', 'ownIngName0'],
      ['steps', 'ownStepDesc0'],
    ];
    for (const [key, id] of order) {
      if (!errors[key]) continue;
      const el = document.getElementById(id);
      if (el) {
        el.focus();
        return;
      }
    }
  }

  function updateIngredient(index: number, patch: Partial<IngredientRow>) {
    setIngredients((rows) => rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    clearError('ingredients');
    setAllergenTouched(true);
  }

  function removeIngredient(index: number) {
    setIngredients((rows) => (rows.length > 1 ? rows.filter((_, ri) => ri !== index) : rows));
    clearError('ingredients');
    setAllergenTouched(true);
  }

  const liveAllergen =
    !allergenTouched && initialAllergen
      ? initialAllergen
      : assessRecipeAllergens(
          ingredients.map((r) => ({
            name: r.name,
            allergenStatus: r.allergenStatus,
            allergen: r.allergen,
          })),
          selectedAllergens,
        );

  function updateStep(index: number, patch: Partial<StepRow>) {
    setSteps((rows) => rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    clearError('steps');
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;

    const ingredientInputs: OwnRecipeIngredientInput[] = ingredients
      .filter((r) => r.name.trim() !== '' || r.qty.trim() !== '' || r.unit.trim() !== '')
      .map((r) => ({
        sid: r.sid,
        name: r.name.trim(),
        qty: r.qty.trim() === '' ? 0 : Number(r.qty),
        unit: r.unit.trim(),
        allergenStatus: r.allergenStatus,
        allergen: r.allergen.trim() || undefined,
        lidl: r.lidl,
        rema: r.rema,
      }));
    const stepInputs: OwnRecipeStepInput[] = steps
      .filter((r) => r.title.trim() !== '' || r.description.trim() !== '')
      .map((r) => ({
        sid: r.sid,
        title: r.title.trim(),
        description: r.description.trim(),
        timerSec: r.timerSec,
      }));

    setSaving(true);
    const result = await saveOwnRecipe({
      id: initial?.id ?? undefined,
      name,
      servings: Number(servings),
      minutes: minutes.trim() === '' ? undefined : Number(minutes),
      ingredients: ingredientInputs,
      steps: stepInputs,
    });
    setSaving(false);

    if (!result.ok) {
      setFieldErrors(result.fieldErrors);
      focusFirstInvalid(result.fieldErrors);
      return;
    }
    router.push('/opskrifter');
    router.refresh();
  }

  async function handleDelete() {
    if (!initial?.id || deleting) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    const result = await deleteOwnRecipe(initial.id);
    setDeleting(false);
    if (!result.ok) {
      setFieldErrors(result.fieldErrors);
      setConfirmDelete(false);
      return;
    }
    router.push('/opskrifter');
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="od-stack" style={{ gap: 'var(--s6)' }}>
      {fieldErrors.form ? (
        <p className="err" role="alert">
          {fieldErrors.form}
        </p>
      ) : null}
      {fieldErrors.allergen ? (
        <p className="err" role="alert">
          {fieldErrors.allergen}
        </p>
      ) : null}
      {liveAllergen.decision !== 'none' ? (
        <div
          className="rec__notice"
          role={liveAllergen.blocked ? 'alert' : 'status'}
          data-allergen={liveAllergen.decision}
        >
          <p className="label">
            {liveAllergen.decision === 'conflict'
              ? 'Allergenkonflikt med valgt allergen'
              : liveAllergen.decision === 'unknown'
                ? 'Ukendt allergenstatus — kræver manuel kontrol'
                : 'Allergenstatus for husstandens valgte allergener'}
          </p>
          <p>{liveAllergen.warning ?? liveAllergen.summary}</p>
          <p className="mononote">
            Husstandens valgte allergener: {selectedAllergens.join(', ')}. gaffel kan ikke afgøre
            produktets faktiske indhold eller risiko for krydskontaminering — kontrollér altid
            varedeklarationen.
          </p>
        </div>
      ) : null}

      <div className="tfield">
        <label className="label" htmlFor="ownName">
          Retnavn (påkrævet)
        </label>
        <input
          id="ownName"
          type="text"
          value={name}
          autoComplete="off"
          aria-describedby={fieldErrors.name ? 'ownNameErr' : undefined}
          aria-invalid={fieldErrors.name ? true : undefined}
          onChange={(e) => {
            setName(e.target.value);
            clearError('name');
          }}
        />
        {fieldErrors.name ? (
          <p className="err" id="ownNameErr">
            {fieldErrors.name}
          </p>
        ) : null}
      </div>

      <div className="od-cluster" style={{ gap: 'var(--s5)' }}>
        <div className="tfield">
          <label className="label" htmlFor="ownServings">
            Portioner (påkrævet)
          </label>
          <input
            id="ownServings"
            type="number"
            min="1"
            max="12"
            step="1"
            inputMode="numeric"
            value={servings}
            aria-describedby={fieldErrors.servings ? 'ownServingsErr' : undefined}
            aria-invalid={fieldErrors.servings ? true : undefined}
            onChange={(e) => {
              setServings(e.target.value);
              clearError('servings');
            }}
          />
          {fieldErrors.servings ? (
            <p className="err" id="ownServingsErr">
              {fieldErrors.servings}
            </p>
          ) : null}
        </div>
        <div className="tfield">
          <label className="label" htmlFor="ownMinutes">
            Minutter (valgfrit)
          </label>
          <input
            id="ownMinutes"
            type="number"
            min="0"
            max="600"
            step="5"
            inputMode="numeric"
            value={minutes}
            aria-describedby={fieldErrors.minutes ? 'ownMinutesErr' : undefined}
            aria-invalid={fieldErrors.minutes ? true : undefined}
            onChange={(e) => {
              setMinutes(e.target.value);
              clearError('minutes');
            }}
          />
          {fieldErrors.minutes ? (
            <p className="err" id="ownMinutesErr">
              {fieldErrors.minutes}
            </p>
          ) : null}
        </div>
      </div>

      <section aria-labelledby="ownIngHead">
        <div className="dlg__inghead">
          <h2 className="label" id="ownIngHead" style={{ margin: 0 }}>
            Ingredienser
          </h2>
          <button
            type="button"
            className="btn btn--line btn--small"
            onClick={() => setIngredients((rows) => [...rows, emptyIngredient()])}
          >
            + Tilføj ingrediens
          </button>
        </div>
        <p className="mononote" id="ownAllergenHelp">
          Vælg allergenstatus for hver ingrediens. Ukendt betyder, at du ikke har valgt — ukendt er
          ikke det samme som fri for allergener. Vælg kun Fri, når du ved det.
        </p>
        <div className="od-stack" style={{ gap: 'var(--s4)' }} aria-describedby="ownAllergenHelp">
          {ingredients.map((row, i) => (
            <div key={i} className="od-stack" style={{ gap: 'var(--s2)' }}>
              <div className="ingrow">
                <input
                  id={i === 0 ? 'ownIngName0' : undefined}
                  type="text"
                  placeholder="Navn"
                  value={row.name}
                  aria-label={`Ingrediens ${i + 1}: navn`}
                  aria-describedby={fieldErrors.ingredients ? 'ownIngErr' : undefined}
                  aria-invalid={fieldErrors.ingredients ? true : undefined}
                  onChange={(e) => updateIngredient(i, { name: e.target.value })}
                />
                <input
                  type="number"
                  placeholder="Mængde"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={row.qty}
                  aria-label={`Ingrediens ${i + 1}: mængde`}
                  onChange={(e) => updateIngredient(i, { qty: e.target.value })}
                />
                <input
                  type="text"
                  placeholder="Enhed"
                  value={row.unit}
                  aria-label={`Ingrediens ${i + 1}: enhed`}
                  onChange={(e) => updateIngredient(i, { unit: e.target.value })}
                />
                <button
                  type="button"
                  className="ingrow__del"
                  aria-label={`Fjern ingrediens ${i + 1}`}
                  onClick={() => removeIngredient(i)}
                >
                  ×
                </button>
              </div>
              <div className="tfield">
                <label className="label" htmlFor={`ownIngAllergen${i}`}>
                  Allergenstatus for {row.name.trim() || `ingrediens ${i + 1}`}
                </label>
                <select
                  id={`ownIngAllergen${i}`}
                  value={row.allergenStatus}
                  style={{ minHeight: '44px', width: '100%' }}
                  onChange={(e) =>
                    updateIngredient(i, {
                      allergenStatus: e.target.value as AllergenStatus,
                    })
                  }
                >
                  {ALLERGEN_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {row.allergenStatus === 'indeholder' ? (
                  <>
                    <label className="label" htmlFor={`ownIngAllergenName${i}`}>
                      Hvilket allergen? (valgfrit)
                    </label>
                    <input
                      id={`ownIngAllergenName${i}`}
                      type="text"
                      value={row.allergen}
                      autoComplete="off"
                      onChange={(e) => updateIngredient(i, { allergen: e.target.value })}
                    />
                  </>
                ) : null}
              </div>
            </div>
          ))}
        </div>
        {fieldErrors.ingredients ? (
          <p className="err" id="ownIngErr">
            {fieldErrors.ingredients}
          </p>
        ) : null}
      </section>

      <section aria-labelledby="ownStepHead">
        <div className="dlg__inghead">
          <h2 className="label" id="ownStepHead" style={{ margin: 0 }}>
            Trin
          </h2>
          <button
            type="button"
            className="btn btn--line btn--small"
            onClick={() => setSteps((rows) => [...rows, emptyStep()])}
          >
            + Tilføj trin
          </button>
        </div>
        <div className="od-stack" style={{ gap: 'var(--s4)' }}>
          {steps.map((row, i) => (
            <div key={i} className="od-stack" style={{ gap: 'var(--s2)' }}>
              <div className="tfield">
                <label className="label" htmlFor={`ownStepTitle${i}`}>
                  Trin {i + 1}: overskrift (valgfrit)
                </label>
                <input
                  id={`ownStepTitle${i}`}
                  type="text"
                  value={row.title}
                  autoComplete="off"
                  onChange={(e) => updateStep(i, { title: e.target.value })}
                />
              </div>
              <div className="tfield">
                <label className="label" htmlFor={`ownStepDesc${i}`}>
                  Trin {i + 1}: beskrivelse (påkrævet)
                </label>
                <textarea
                  id={`ownStepDesc${i}`}
                  rows={3}
                  value={row.description}
                  aria-describedby={fieldErrors.steps ? 'ownStepErr' : undefined}
                  aria-invalid={fieldErrors.steps ? true : undefined}
                  onChange={(e) => updateStep(i, { description: e.target.value })}
                />
              </div>
              <button
                type="button"
                className="btn btn--line btn--small"
                aria-label={`Fjern trin ${i + 1}`}
                style={{ alignSelf: 'flex-start' }}
                onClick={() =>
                  setSteps((rows) => (rows.length > 1 ? rows.filter((_, ri) => ri !== i) : rows))
                }
              >
                Fjern trin
              </button>
            </div>
          ))}
        </div>
        {fieldErrors.steps ? (
          <p className="err" id="ownStepErr">
            {fieldErrors.steps}
          </p>
        ) : null}
      </section>

      <div className="od-cluster" style={{ gap: 'var(--s3)', justifyContent: 'space-between' }}>
        <div>
          {initial?.id ? (
            <button
              type="button"
              className="btn btn--line btn--small"
              disabled={deleting}
              aria-busy={deleting || undefined}
              onClick={handleDelete}
            >
              {deleting
                ? 'Sletter …'
                : confirmDelete
                  ? 'Tryk igen for at slette permanent'
                  : 'Slet opskrift'}
            </button>
          ) : null}
        </div>
        <button
          type="submit"
          className="btn btn--ink"
          disabled={saving}
          aria-busy={saving || undefined}
        >
          {saving ? 'Gemmer …' : initial?.id ? 'Gem ændringer' : 'Gem opskrift'}
        </button>
      </div>
    </form>
  );
}
