// Store duel segment group. Behaviors: createSelection (single-selection via ToggleGroup)
// and createRovingFocus (one tab stop, arrow keys) from @ui-sdk/react/toggle.
// The only file that imports the toggle primitive for this control; pages never import @ui-sdk/* directly.

"use client";

import { Toggle, ToggleGroup } from '@ui-sdk/react/toggle';
import type { StoreKey } from '@/lib/gaffel-data';

const STORES: Array<{ value: StoreKey; label: string }> = [
  { value: 'lidl', label: 'Lidl' },
  { value: 'rema', label: 'REMA 1000' },
  { value: 'kombi', label: 'Kombi' },
];

export function StoreSeg({
  value,
  disabled,
  onChange,
}: {
  value: StoreKey;
  disabled?: boolean;
  onChange: (store: StoreKey) => void;
}) {
  return (
    <ToggleGroup
      className="seg"
      aria-label="Vis priser fra"
      deselectable={false}
      disabled={disabled}
      value={disabled ? [] : [value]}
      onValueChange={(vals) => {
        const next = vals[0] as StoreKey | undefined;
        if (next) onChange(next);
      }}
    >
      {STORES.map((s) => (
        <Toggle key={s.value} value={s.value}>
          {s.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
