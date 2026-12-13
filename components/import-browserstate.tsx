// Import of existing browser state (issue #22): client island.
// Reads the raw gaffel-* snapshot from localStorage, shows a counted
// preview (via the pure preview() in lib/import/browserstate), and only
// writes when the user presses "Importer". "Annuller" writes nothing.
// The browser keys themselves are never removed or changed here.

"use client";

import { useEffect, useMemo, useState } from 'react';
import { browserSnapshot } from '@/lib/gaffel-state';
import {
  preview as previewSnapshot,
  type CommitResult,
  type ImportError,
} from '@/lib/import/browserstate';
import { importBrowserState } from '@/app/import/actions';

export interface ImportHouseholdOption {
  id: string;
  name: string;
}

function CountRow({ label, value }: { label: string; value: string }) {
  return (
    <li className="fieldrow">
      <span>{label}</span>
      <span className="num">{value}</span>
    </li>
  );
}

function ImportErrorList({ errors }: { errors: ImportError[] }) {
  return (
    <ul className="import__errors">
      {errors.map((err) => (
        <li key={err.key + err.message}>
          <code>{err.key}</code> — {err.message}
        </li>
      ))}
    </ul>
  );
}

export function ImportBrowserState({ households }: { households: ImportHouseholdOption[] }) {
  const [snapshot, setSnapshot] = useState<Record<string, string> | null>(null);
  const [householdId, setHouseholdId] = useState(households[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [result, setResult] = useState<CommitResult | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setSnapshot(browserSnapshot(households.length > 1 ? householdId : null));
  }, [householdId]);

  const preview = useMemo(() => (snapshot ? previewSnapshot(snapshot) : null), [snapshot]);

  /* Offers count too (#25 round 6, fund 3; round 7, fund 2): without a scope
     here, wouldImport is total + offers, driving both button and text below
     — offers alone must never read "ingen kendte poster" beside the button. */
  const importableCount = preview?.wouldImport ?? 0;
  const canImport =
    !busy && snapshot != null && householdId !== '' && importableCount > 0;

  async function handleImport() {
    if (!snapshot || !householdId || busy) return;
    setBusy(true);
    setCancelled(false);
    setActionError(null);
    try {
      const outcome = await importBrowserState(householdId, snapshot);
      setResult(outcome);
    } catch {
      // Server errors are deliberately generic here: no household ids or
      // internal error text ever reaches the browser from the action.
      setActionError('Importen kunne ikke gennemføres. Prøv igen om lidt.');
    } finally {
      setBusy(false);
    }
  }

  function handleCancel() {
    setCancelled(true);
    setResult(null);
    setActionError(null);
  }

  return (
    <section className="import wrap" aria-labelledby="importTitle">
      <h2 className="h2" id="importTitle">
        Dine gemte data fra browseren
      </h2>
      <p className="muted">
        Vi har fundet det, der ligger gemt i denne browser. Intet bliver importeret eller
        overskrevet, før du vælger det — og de nøgler, vi ikke kender, bliver liggende urørt i
        browseren.
      </p>

      {households.length > 0 ? (
        <div className="tfield import__household">
          <label className="label" htmlFor="importHousehold">
            Importér til husstanden
          </label>
          <select
            id="importHousehold"
            value={householdId}
            disabled={busy}
            onChange={(e) => setHouseholdId(e.target.value)}
          >
            {households.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <p className="muted">Der er ingen husstand at importere til endnu.</p>
      )}

      <div aria-live="polite">
        {!preview ? (
          <p className="muted">Læser browserens gemte data …</p>
        ) : (
          <>
            <ul className="import__counts">
              <CountRow
                label="Opsætning"
                value={preview.counts.setup > 0 ? '1 fundet' : 'Ingen fundet'}
              />
              <CountRow label="Uger" value={`${preview.counts.weeks} fundet`} />
              <CountRow
                label="Ugelinjer i ugerne (retter, afkrydsede varer og ekstra linjer)"
                value={String(preview.counts.weekItems)}
              />
              <CountRow label="Egne retter" value={`${preview.counts.ownRecipes} fundet`} />
              <CountRow label="Tilbud" value={`${preview.counts.offers} fundet`} />
              <CountRow
                label="Aktiv uge"
                value={
                  preview.activeWeek
                    ? `Uge ${preview.activeWeek.weekNumber} (${preview.activeWeek.year})`
                    : 'Ingen fundet'
                }
              />
            </ul>

            {importableCount > 0 ? (
              <p className="muted">
                {importableCount}{' '}
                {importableCount === 1 ? 'post kan importeres' : 'poster kan importeres'}.
                Findes en post allerede hos husstanden, springes den over i stedet for at blive
                importeret — også hvis du selv har indtastet den manuelt. Sletninger i
                snapshotet fjerner kun tilbud, som importen selv har oprettet i samme kørsel,
                og importen genindfører ikke automatisk et tilbud, husstanden har slettet.
              </p>
            ) : (
              <p className="muted">Der er ingen kendte poster at importere i denne browser.</p>
            )}

            {preview.errors.length > 0 ? (
              <div>
                <h3 className="label">Noget kunne ikke læses</h3>
                <ImportErrorList errors={preview.errors} />
                <p className="muted">De øvrige poster kan stadig importeres.</p>
              </div>
            ) : null}

            {preview.unknownKeys.length > 0 ? (
              <p className="muted">
                Ukendte nøgler bliver liggende i browseren og importeres ikke:{' '}
                {preview.unknownKeys.map((key, i) => (
                  <span key={key}>
                    {i > 0 ? ', ' : ''}
                    <code>{key}</code>
                  </span>
                ))}
              </p>
            ) : null}
          </>
        )}
      </div>

      {cancelled ? (
        <p aria-live="polite">Importen blev annulleret. Der blev ikke skrevet noget.</p>
      ) : null}

      {actionError ? (
        <p className="err" role="alert">
          {actionError}
        </p>
      ) : null}

      {result ? (
        <div aria-live="polite">
          <p>
            Importeret: {result.imported}. Sprunget over (allerede importeret): {result.skipped}.
          </p>
          <p>
            Tilbud importeret: {result.offersImported}. Tilbud fjernet: {result.offersRemoved}.
            Tilbud sprunget over: {result.offersSkipped}. Tilbud uden match:{' '}
            {result.offersAbsent}.
          </p>
          {result.skippedPreExisting.length > 0 ? (
            <div>
              <h3 className="label">Sprunget over, fordi de fandtes før importen</h3>
              <ImportErrorList errors={result.skippedPreExisting} />
            </div>
          ) : null}
          {result.errors.length > 0 ? <ImportErrorList errors={result.errors} /> : null}
          {result.unknownKeys.length > 0 ? (
            <p className="muted">
              Ukendte nøgler blev efterladt i browseren:{' '}
              {result.unknownKeys.map((key, i) => (
                <span key={key}>
                  {i > 0 ? ', ' : ''}
                  <code>{key}</code>
                </span>
              ))}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="import__actions">
        <button
          type="button"
          className="btn btn--line"
          onClick={handleCancel}
          disabled={busy || snapshot === null}
        >
          Annuller
        </button>
        <button
          type="button"
          className="btn btn--ink"
          onClick={handleImport}
          disabled={!canImport}
          aria-describedby="importHint"
        >
          {busy ? 'Importerer …' : 'Importer'}
        </button>
      </div>
      <p className="muted" id="importHint">
        {canImport
          ? 'Tryk på Importer for at gemme posterne ovenfor hos husstanden.'
          : 'Importer er først klar, når der er poster at importere og en husstand at gemme dem hos.'}
      </p>
    </section>
  );
}
