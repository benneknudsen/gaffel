// "Skriv din egen ret" dialog, ported from G.openRecipeForm in design/reference/assets/gaffel.js.
// Behaviors: createPopup (Dialog from @ui-sdk/react/dialog) — focus trap, Escape and
// outside press close, focus returns to the trigger (finalFocus). The only file that
// imports the dialog primitive for this control; pages never import @ui-sdk/* directly.

"use client";

import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/react/dialog';
import { CATS, CUISINES, DIFFS, KID, PROTEINS, SEASON_ALL, SEASONS, round2, type Recipe } from '@/lib/gaffel-data';
import { ownRecipes, saveOwn } from '@/lib/gaffel-state';

interface IngRowState {
  name: string;
  qty: string;
  lidl: string;
  rema: string;
}

const emptyRow = (): IngRowState => ({ name: '', qty: '', lidl: '', rema: '' });

function svgCheck() {
  return (
    <svg className="od-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function options(obj: Record<string, string>) {
  return Object.keys(obj).map((k) => (
    <option key={k} value={k}>
      {obj[k]}
    </option>
  ));
}

export function RecipeFormDialog({
  open,
  householdId,
  dayLabel,
  finalFocus,
  recipe,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  /* Selected household (#48): own recipes are saved under that household's
     scoped browser key. Absent (the unscoped overview) keeps the legacy key. */
  householdId?: string | null;
  dayLabel?: string;
  finalFocus?: string;
  recipe?: Recipe | null;
  onOpenChange: (open: boolean) => void;
  onSave: (rec: Recipe) => void;
}) {
  const [name, setName] = useState('');
  const [cat, setCat] = useState('suppe');
  const [protein, setProtein] = useState('ingen');
  const [cuisine, setCuisine] = useState('dansk');
  const [minutes, setMinutes] = useState('30');
  const [difficulty, setDifficulty] = useState('let');
  const [seasons, setSeasons] = useState<string[]>([]);
  const [kid, setKid] = useState('');
  const [ing, setIng] = useState<IngRowState[]>([emptyRow()]);
  const [err, setErr] = useState(false);
  const ingBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const edit = recipe || null;
    setName(edit ? edit.name : '');
    setCat(edit ? edit.cat : 'suppe');
    setProtein(edit ? edit.protein : 'ingen');
    setCuisine(edit ? edit.cuisine : 'dansk');
    setMinutes(edit ? String(edit.minutes) : '30');
    setDifficulty(edit ? edit.difficulty : 'let');
    setSeasons(edit ? edit.season.slice() : []);
    setKid(edit ? edit.kid : '');
    setIng(
      edit && edit.ing && edit.ing.length
        ? edit.ing.map((v) => ({ name: v.name || '', qty: v.qty || '', lidl: v.lidl != null ? String(v.lidl) : '', rema: v.rema != null ? String(v.rema) : '' }))
        : [emptyRow()],
    );
    setErr(false);
  }, [open, recipe]);

  function updateRow(i: number, field: keyof IngRowState, value: string) {
    setIng((rows) => rows.map((r, ri) => (ri === i ? { ...r, [field]: value } : r)));
  }

  function addRow() {
    setIng((rows) => [...rows, emptyRow()]);
    window.setTimeout(() => {
      const box = ingBoxRef.current;
      if (!box) return;
      const inputs = box.querySelectorAll('.ingrow:last-child input');
      const first = inputs[0] as HTMLElement | undefined;
      if (first) first.focus();
    }, 0);
  }

  function handleSave() {
    const trimmed = name.trim();
    if (!trimmed) {
      setErr(true);
      document.getElementById('rfName')?.focus();
      return;
    }
    setErr(false);
    const rows = ing
      .map((r) => ({ name: r.name.trim(), qty: r.qty.trim(), lidl: Number(r.lidl) || 0, rema: Number(r.rema) || 0 }))
      .filter((x) => x.name);
    const lidl = round2(rows.reduce((s, x) => s + x.lidl, 0));
    const rema = round2(rows.reduce((s, x) => s + x.rema, 0));
    const combo = round2(rows.reduce((s, x) => s + Math.min(x.lidl || x.rema, x.rema || x.lidl), 0));
    const rec: Recipe = {
      id: recipe ? recipe.id : 'e-' + Date.now(),
      name: trimmed,
      cat,
      protein,
      cuisine,
      minutes: Number(minutes) || 30,
      difficulty,
      season: seasons.length ? seasons.slice() : SEASON_ALL.slice(),
      servings: recipe && recipe.servings ? recipe.servings : 4,
      kid: kid.trim() || KID,
      offers: [],
      ing: rows,
      base: { lidl: lidl || 0, rema: rema || 0, kombi: combo || 0 },
      custom: true,
    };
    let list = ownRecipes(householdId);
    if (recipe) list = list.map((r) => (r.id === recipe.id ? rec : r));
    else list.push(rec);
    saveOwn(list, householdId);
    onSave(rec);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogBackdrop />
      <DialogContent className="dlg dlg--recipe" initialFocus="#rfName" finalFocus={finalFocus}>
        <form
          className="dlg__inner"
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
        >
          <header className="dlg__head">
            <DialogTitle className="label">{recipe ? 'Rediger egen ret' : 'Tilføj egen ret'}</DialogTitle>
            <DialogClose className="dlg__x" aria-label="Luk">
              ×
            </DialogClose>
          </header>
          {dayLabel ? <p className="mononote">Gemmes på {dayLabel}.</p> : null}
          <div className="dlg__grid">
            <div className="tfield dlg__wide">
              <label className="label" htmlFor="rfName">
                Retnavn (påkrævet)
              </label>
              <input
                id="rfName"
                type="text"
                value={name}
                aria-describedby="rfErr"
                aria-invalid={err || undefined}
                onChange={(e) => setName(e.target.value)}
              />
              <p className="err" id="rfErr" hidden={!err}>
                Skriv et navn på retten.
              </p>
            </div>
            <div className="tfield">
              <label className="label" htmlFor="rfCat">
                Kategori
              </label>
              <select id="rfCat" value={cat} onChange={(e) => setCat(e.target.value)}>
                {options(CATS)}
              </select>
            </div>
            <div className="tfield">
              <label className="label" htmlFor="rfProtein">
                Protein
              </label>
              <select id="rfProtein" value={protein} onChange={(e) => setProtein(e.target.value)}>
                {options(PROTEINS)}
              </select>
            </div>
            <div className="tfield">
              <label className="label" htmlFor="rfCuisine">
                Cuisine
              </label>
              <select id="rfCuisine" value={cuisine} onChange={(e) => setCuisine(e.target.value)}>
                {options(CUISINES)}
              </select>
            </div>
            <div className="tfield">
              <label className="label" htmlFor="rfMin">
                Minutter
              </label>
              <input id="rfMin" type="number" min="5" max="240" step="5" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </div>
            <div className="tfield">
              <label className="label" htmlFor="rfDiff">
                Sværhedsgrad
              </label>
              <select id="rfDiff" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                {options(DIFFS)}
              </select>
            </div>
            <div className="tfield dlg__wide">
              <span className="label">Årstid</span>
              <div className="dlg__seasons">
                {Object.keys(SEASONS).map((k) => (
                  <label key={k} className="opt opt--tight">
                    <input
                      type="checkbox"
                      name="season"
                      value={k}
                      checked={seasons.indexOf(k) !== -1}
                      onChange={(e) =>
                        setSeasons((sel) => (e.target.checked ? [...sel, k] : sel.filter((s) => s !== k)))
                      }
                    />
                    <span className="opt__mark">{svgCheck()}</span>
                    <span className="opt__text">
                      <span>{SEASONS[k]}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div className="tfield dlg__wide">
              <label className="label" htmlFor="rfKid">
                Til Sommer
              </label>
              <textarea id="rfKid" rows={2} value={kid} onChange={(e) => setKid(e.target.value)} />
            </div>
            <div className="dlg__wide">
              <div className="dlg__inghead">
                <span className="label">Ingredienser</span>
                <button type="button" className="link" onClick={addRow}>
                  + Tilføj vare
                </button>
              </div>
              <div id="rfIng" ref={ingBoxRef}>
                {ing.map((r, i) => (
                  <div className="ingrow" key={i}>
                    <input type="text" data-f="name" placeholder="Vare" value={r.name} aria-label="Vare" onChange={(e) => updateRow(i, 'name', e.target.value)} />
                    <input type="text" data-f="qty" placeholder="Mængde" value={r.qty} aria-label="Mængde" onChange={(e) => updateRow(i, 'qty', e.target.value)} />
                    <input type="number" data-f="lidl" placeholder="Lidl" step="0.01" min="0" value={r.lidl} aria-label="Pris Lidl" onChange={(e) => updateRow(i, 'lidl', e.target.value)} />
                    <input type="number" data-f="rema" placeholder="REMA" step="0.01" min="0" value={r.rema} aria-label="Pris REMA 1000" onChange={(e) => updateRow(i, 'rema', e.target.value)} />
                    <button
                      type="button"
                      className="ingrow__del"
                      aria-label="Fjern vare"
                      onClick={() => setIng((rows) => rows.filter((_, ri) => ri !== i))}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="dlg__nav">
            <DialogClose className="btn btn--line btn--small">Annuller</DialogClose>
            <button type="submit" className="btn btn--ink btn--small" data-save>
              Gem ret
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
