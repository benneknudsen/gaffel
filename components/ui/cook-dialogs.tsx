// Cooking-mode dialogs ("Opskriftsdetaljer" info sheet and "Ret trinnet"),
// ported from openInfo/openEdit in design/reference/opskrift.html
// (lines 1044-1098). Behaviors: createPopup (Dialog from
// @ui-sdk/react/dialog) — focus trap, Escape and outside press close,
// focus returns to the trigger (finalFocus). This is the only file that
// imports the dialog primitive for these controls; pages never import
// @ui-sdk/* directly.

"use client";

import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/react/dialog';
import {
  allergenNoticeText,
  fmtQty,
  ingredientStatus,
  type DraftIngredient,
  type RemovedIngredient,
} from '@/lib/gaffel-recipe';
import type { WeekState } from '@/lib/gaffel-state';

function IngIcon({ name }: { name: 'check' | 'dot' | 'missing' }) {
  return (
    <svg
      className="od-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name === 'check' ? (
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      ) : name === 'dot' ? (
        <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
      ) : (
        <circle cx="12" cy="12" r="7" strokeDasharray="3 3" />
      )}
    </svg>
  );
}

export function CookInfoDialog({
  open,
  onOpenChange,
  finalFocus,
  name,
  ingredients,
  weekState,
  kidName,
  kidNote,
  minutes,
  stepCount,
  removed,
  provenance,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  finalFocus?: string;
  name: string;
  ingredients: DraftIngredient[];
  weekState: WeekState;
  kidName: string;
  kidNote: string | null | undefined;
  minutes: number;
  stepCount: number;
  removed: RemovedIngredient[];
  provenance: string;
}) {
  const facts: string[] = [
    'Til ' + kidName + ': ' + (kidNote || 'Ingen særlige hensyn.'),
    'I alt ' + minutes + ' min · ' + stepCount + ' trin',
  ];
  if (removed && removed.length) facts.push(allergenNoticeText(removed));
  facts.push(provenance);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="dlg dlg--sheet" initialFocus=".dlg__x" finalFocus={finalFocus}>
        <div className="dlg__inner">
          <header className="dlg__head">
            <DialogTitle className="label">Opskriftsdetaljer</DialogTitle>
            <DialogClose className="dlg__x" aria-label="Luk">
              ×
            </DialogClose>
          </header>
          <p className="dlg__name">{name}</p>
          <div className="dlg__list">
            <ul className="ings" aria-label="Ingredienser">
              {ingredients.map((ing, i) => {
                const st = ingredientStatus(ing, weekState);
                return (
                  <li className="ing" data-i={i} key={i}>
                    <span className="ing__q">{fmtQty(ing.q, ing.u)}</span>
                    <span className="ing__n">{ing.n}</span>
                    <span className="ing__state" data-state={st.code}>
                      <IngIcon name={st.icon} />
                      {st.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="dlg__facts">
            {facts.map((f, i) => (
              <p key={i}>{f}</p>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CookStepEditDialog({
  open,
  onOpenChange,
  finalFocus,
  stepIndex,
  stepCount,
  stepTitle,
  stepText,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  finalFocus?: string;
  stepIndex: number;
  stepCount: number;
  stepTitle: string;
  stepText: string;
  onSave: (text: string) => void;
}) {
  const [text, setText] = useState(stepText);
  const taRef = useRef<HTMLTextAreaElement>(null);

  /* Keep the field in sync with the step while closed, so the value (and
     cursor-at-end on open) is ready the moment the dialog mounts. */
  useEffect(() => {
    setText(stepText);
  }, [stepText]);

  useEffect(() => {
    if (!open) return;
    setText(stepText);
    const placeCursorAtEnd = () => {
      const ta = taRef.current;
      if (!ta) return;
      ta.focus({ preventScroll: true });
      const len = ta.value.length;
      try {
        ta.setSelectionRange(len, len);
      } catch {
        /* textarea not focusable in this state */
      }
    };
    placeCursorAtEnd();
    const t = window.setTimeout(placeCursorAtEnd, 0);
    return () => window.clearTimeout(t);
  }, [open, stepText]);

  function handleSave() {
    const trimmed = text.trim();
    if (!trimmed) {
      taRef.current?.focus();
      return;
    }
    onSave(trimmed);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="dlg dlg--edit" initialFocus="#cookStepText" finalFocus={finalFocus}>
        <form
          className="dlg__inner"
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
        >
          <header className="dlg__head">
            <DialogTitle className="label">Ret trinnet</DialogTitle>
            <DialogClose className="dlg__x" aria-label="Luk">
              ×
            </DialogClose>
          </header>
          <p className="mononote">
            Trin {stepIndex + 1} af {stepCount} · {stepTitle}
          </p>
          <div className="tfield">
            <label className="label" htmlFor="cookStepText">
              Tekst i trinnet
            </label>
            <textarea
              id="cookStepText"
              ref={taRef}
              rows={5}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          <div className="dlg__nav">
            <DialogClose className="btn btn--line btn--small">Annuller</DialogClose>
            <button type="submit" className="btn btn--ink btn--small" data-save>
              Gem
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
