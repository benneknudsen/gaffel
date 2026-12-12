// Ingredient swap dialog ("Byt"), ported from openSwap/applySwap in
// design/reference/opskrift.html (lines 330-378).
// Behaviors: createPopup (Dialog from @ui-sdk/react/dialog) — focus trap,
// Escape and outside press close, focus returns to the trigger (finalFocus).
// The only file that imports the dialog primitive for this control; pages
// never import @ui-sdk/* directly.

"use client";

import { useEffect, useState } from 'react';
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/react/dialog';
import type { StoreKey } from '@/lib/gaffel-data';
import type { IngredientSwapAlt } from '@/lib/gaffel-recipe';
import { diff } from '@/lib/gaffel-state';

export function IngredientSwapDialog({
  open,
  ingName,
  alts,
  store,
  portions,
  baseServings,
  finalFocus,
  onOpenChange,
  onApply,
}: {
  open: boolean;
  ingName: string;
  alts: IngredientSwapAlt[];
  store: StoreKey;
  portions: number;
  baseServings: number;
  finalFocus?: string;
  onOpenChange: (open: boolean) => void;
  onApply: (label: string, delta: number) => void;
}) {
  const [own, setOwn] = useState('');

  useEffect(() => {
    if (open) setOwn('');
  }, [open]);

  function handleSave() {
    const trimmed = own.trim();
    if (!trimmed) {
      document.getElementById('swapOwn')?.focus();
      return;
    }
    onApply(trimmed, 0);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="dlg dlg--edit" initialFocus="[data-alt]" finalFocus={finalFocus}>
        <form
          className="dlg__inner"
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
        >
          <header className="dlg__head">
            <DialogTitle className="label">Byt “{ingName}”</DialogTitle>
            <DialogClose className="dlg__x" aria-label="Luk">
              ×
            </DialogClose>
          </header>
          <div className="alts">
            {alts.map((a, k) => {
              const d = ((a.delta[store] || 0) * portions) / baseServings;
              const tone = d > 0 ? 'ochre' : d < 0 ? 'sage' : '';
              return (
                <button
                  key={a.n + ':' + k}
                  type="button"
                  className="alt"
                  data-alt={k}
                  onClick={() => {
                    onApply(a.n, a.delta[store] || 0);
                    onOpenChange(false);
                  }}
                >
                  <span className="alt__name">{a.n}</span>
                  <span className="alt__meta">
                    <span className="chip" data-tone={tone}>
                      {diff(d)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="tfield">
            <label className="label" htmlFor="swapOwn">
              Skriv selv
            </label>
            <input
              id="swapOwn"
              type="text"
              placeholder="Fx pastinakker"
              autoComplete="off"
              value={own}
              onChange={(e) => setOwn(e.target.value)}
            />
          </div>
          <div className="dlg__nav">
            <DialogClose className="btn btn--line btn--small">Annuller</DialogClose>
            <button type="submit" className="btn btn--ink btn--small" data-save>
              Byt
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
