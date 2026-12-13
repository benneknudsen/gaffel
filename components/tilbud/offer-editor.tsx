// Offer editor island (/tilbud, issue #25): client component for manual
// entry and JSON import. The server page hands in the household's stored
// offers; every change goes through the server actions in
// app/tilbud/actions.ts, which re-validate everything (path errors come back
// as `offers[0].priceOre: …` strings and are shown per field). gaffel never
// fetches a flyer here — only the household's own entries and files land here.

"use client";

import { useState, type FormEvent } from 'react';
/* Relative imports (not "@/…") so Vitest, which has no "@" alias configured,
   can load the /tilbud page chain directly in test/tilbud.test.ts. */
import {
  addOffer,
  importOffers,
  removeOffer,
  type OfferActionResult,
} from '../../app/tilbud/actions';
import {
  OFFER_STORES,
  OFFER_STORE_LABELS,
  offerIdentity,
  statusOf,
  type Offer,
  type OfferStatus,
  type OfferStore,
} from '../../lib/tilbud/model';

const JSON_EXAMPLE = JSON.stringify(
  [
    {
      store: 'lidl',
      itemKey: 'kylling',
      label: 'Hel kylling',
      priceOre: 3995,
      validFrom: '2026-12-14',
      validTo: '2026-12-20',
    },
  ],
  null,
  2,
);

const STATUS_LABEL: Record<OfferStatus, string> = {
  current: 'Aktuel',
  expired: 'Udløbet — ikke aktuel',
  'unknown-price': 'Ukendt pris — ikke aktuel',
};

function formatKr(priceOre: number): string {
  return (priceOre / 100).toLocaleString('da-DK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatImportedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('da-DK', { dateStyle: 'medium', timeStyle: 'short' });
}

export function OfferEditor({
  householdId,
  initialOffers,
  initialSkipped,
  nowIso,
}: {
  householdId: string;
  initialOffers: Offer[];
  /** Stored items that could not be read and are not shown (#25 round 6). */
  initialSkipped?: number;
  nowIso: string;
}) {
  const now = new Date(nowIso);
  const [offers, setOffers] = useState<Offer[]>(initialOffers);
  const [skipped, setSkipped] = useState(initialSkipped ?? 0);
  const [manualErrors, setManualErrors] = useState<string[]>([]);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [store, setStore] = useState<OfferStore>('lidl');
  const [itemKey, setItemKey] = useState('');
  const [label, setLabel] = useState('');
  const [priceOreText, setPriceOreText] = useState('');
  const [validFrom, setValidFrom] = useState('');
  const [validTo, setValidTo] = useState('');
  const [jsonText, setJsonText] = useState('');

  /* Message for one manual-form field, without the offers[0]. prefix. */
  function fieldMessage(field: string): string | undefined {
    const prefix = `offers[0].${field}: `;
    const hit = manualErrors.find((error) => error.startsWith(prefix));
    return hit ? hit.slice(prefix.length) : undefined;
  }

  /* Manual errors without an offers[0].<field> prefix (e.g. a locked
     current week, or a failed removal) have no field to attach to —
     they are shown as a general alert below instead of disappearing. */
  const genericManualErrors = manualErrors.filter((error) => !error.startsWith('offers[0].'));

  const storeError = fieldMessage('store');
  const itemKeyError = fieldMessage('itemKey');
  const labelError = fieldMessage('label');
  const priceOreError = fieldMessage('priceOre');
  const validFromError = fieldMessage('validFrom');
  const validToError = fieldMessage('validTo');

  function applyResult(
    result: OfferActionResult,
    setErrors: (errors: string[]) => void,
    success: string,
  ): boolean {
    if (result.ok) {
      setOffers(result.offers);
      setSkipped(result.skipped);
      setErrors([]);
      setNotice(success);
      return true;
    }
    setErrors(result.errors);
    setNotice(null);
    return false;
  }

  async function handleAdd(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const trimmedPrice = priceOreText.trim();
      const result = await addOffer(householdId, {
        store,
        itemKey: itemKey.trim(),
        label: label.trim() || undefined,
        priceOre: trimmedPrice === '' ? null : Number(trimmedPrice),
        validFrom,
        validTo,
      });
      if (applyResult(result, setManualErrors, 'Tilbuddet er gemt.')) {
        setItemKey('');
        setLabel('');
        setPriceOreText('');
      }
    } catch {
      setManualErrors(['Tilbuddet kunne ikke gemmes. Prøv igen.']);
      setNotice(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleImport() {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await importOffers(householdId, jsonText);
      if (applyResult(result, setImportErrors, 'JSON-importen er gemt.')) {
        setJsonText('');
      }
    } catch {
      setImportErrors(['Importen kunne ikke gennemføres. Prøv igen.']);
      setNotice(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(offer: Offer) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await removeOffer(householdId, {
        store: offer.store,
        itemKey: offer.itemKey,
        validFrom: offer.validFrom,
        validTo: offer.validTo,
      });
      applyResult(result, setManualErrors, 'Tilbuddet er fjernet.');
    } catch {
      setManualErrors(['Tilbuddet kunne ikke fjernes. Prøv igen.']);
      setNotice(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="tilbud wrap" aria-labelledby="tilbudTitle">
      <h2 className="h2" id="tilbudTitle">
        Dine tilbud
      </h2>
      <p className="muted">
        Alt her er indtastet eller importeret af jer selv. gaffel henter aldrig en avis — og et
        tilbud uden pris eller uden for sin periode vises som ikke-aktuelt, aldrig som en aktuel
        pris.
      </p>

      {notice ? (
        <p role="status" aria-live="polite">
          {notice}
        </p>
      ) : null}

      {skipped > 0 ? (
        <p className="muted" role="status">
          {skipped} tilbud kunne ikke læses og blev sprunget over.
        </p>
      ) : null}

      {genericManualErrors.length > 0 ? (
        <ul className="tilbud__errors" role="alert">
          {genericManualErrors.map((error, index) => (
            <li key={`${error}-${index}`} className="err">
              {error}
            </li>
          ))}
        </ul>
      ) : null}

      {offers.length === 0 ? (
        <p>
          Ingen tilbud endnu. Indtast dit første tilbud nedenfor, eller importér en JSON-fil.
        </p>
      ) : (
        <ul className="tilbud__list">
          {offers.map((offer) => {
            const status = statusOf(offer, now);
            return (
              <li className="tilbud__row" key={offerIdentity(offer)}>
                <div>
                  <p className="tilbud__name">{offer.label}</p>
                  <p className="muted">
                    {OFFER_STORE_LABELS[offer.store]} · {offer.validFrom} – {offer.validTo} ·
                    importeret {formatImportedAt(offer.importedAt)} ·{' '}
                    {offer.source === 'manual' ? 'Manuelt indtastet' : 'Importeret JSON'}
                  </p>
                </div>
                <p className="tilbud__price">
                  {offer.priceOre == null ? 'Ukendt pris' : `${formatKr(offer.priceOre)} kr`}
                </p>
                <span className="chip" data-tone={status === 'current' ? 'sage' : 'ochre'}>
                  {STATUS_LABEL[status]}
                </span>
                <button
                  type="button"
                  className="btn btn--line btn--small"
                  disabled={busy}
                  aria-label={`Fjern tilbuddet ${offer.label}`}
                  onClick={() => handleRemove(offer)}
                >
                  Fjern
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <h3 className="h2" style={{ fontSize: 'var(--fs-lead)' }}>
        Indtast et tilbud selv
      </h3>
      <p className="muted">
        Samme butik, vare og gyldighedsperiode erstatter den eksisterende pris — sådan retter du et
        tilbud. Lad pris stå tom, hvis du ikke kender den endnu.
      </p>
      <form onSubmit={handleAdd} noValidate>
        <div className="tfield">
          <label className="label" htmlFor="offerStore">
            Butik
          </label>
          <select
            id="offerStore"
            value={store}
            aria-invalid={storeError ? true : undefined}
            aria-describedby={storeError ? 'offerStoreErr' : undefined}
            onChange={(e) => setStore(e.target.value as OfferStore)}
          >
            {OFFER_STORES.map((s) => (
              <option key={s} value={s}>
                {OFFER_STORE_LABELS[s]}
              </option>
            ))}
          </select>
          {storeError ? (
            <p className="err" id="offerStoreErr">
              {storeError}
            </p>
          ) : null}
        </div>
        <div className="tfield">
          <label className="label" htmlFor="offerItemKey">
            Vare (id)
          </label>
          <input
            id="offerItemKey"
            type="text"
            value={itemKey}
            autoComplete="off"
            placeholder="fx kylling"
            aria-invalid={itemKeyError ? true : undefined}
            aria-describedby={itemKeyError ? 'offerItemKeyErr' : undefined}
            onChange={(e) => setItemKey(e.target.value)}
          />
          {itemKeyError ? (
            <p className="err" id="offerItemKeyErr">
              {itemKeyError}
            </p>
          ) : null}
        </div>
        <div className="tfield">
          <label className="label" htmlFor="offerLabel">
            Etiket (valgfri)
          </label>
          <input
            id="offerLabel"
            type="text"
            value={label}
            autoComplete="off"
            placeholder="fx Hel kylling"
            aria-invalid={labelError ? true : undefined}
            aria-describedby={labelError ? 'offerLabelErr' : undefined}
            onChange={(e) => setLabel(e.target.value)}
          />
          {labelError ? (
            <p className="err" id="offerLabelErr">
              {labelError}
            </p>
          ) : null}
        </div>
        <div className="tfield">
          <label className="label" htmlFor="offerPrice">
            Pris i øre (valgfri)
          </label>
          <input
            id="offerPrice"
            type="text"
            inputMode="numeric"
            value={priceOreText}
            autoComplete="off"
            placeholder="fx 3995 for 39,95 kr"
            aria-invalid={priceOreError ? true : undefined}
            aria-describedby={
              priceOreError ? 'offerPriceErr' : 'offerPriceHint'
            }
            onChange={(e) => setPriceOreText(e.target.value)}
          />
          <p className="muted" id="offerPriceHint">
            Prisen skrives i øre: 3995 er 39,95 kr. Tom pris vises som ukendt pris.
          </p>
          {priceOreError ? (
            <p className="err" id="offerPriceErr">
              {priceOreError}
            </p>
          ) : null}
        </div>
        <div className="tfield">
          <label className="label" htmlFor="offerValidFrom">
            Gyldig fra
          </label>
          <input
            id="offerValidFrom"
            type="date"
            value={validFrom}
            aria-invalid={validFromError ? true : undefined}
            aria-describedby={validFromError ? 'offerValidFromErr' : undefined}
            onChange={(e) => setValidFrom(e.target.value)}
          />
          {validFromError ? (
            <p className="err" id="offerValidFromErr">
              {validFromError}
            </p>
          ) : null}
        </div>
        <div className="tfield">
          <label className="label" htmlFor="offerValidTo">
            Gyldig til
          </label>
          <input
            id="offerValidTo"
            type="date"
            value={validTo}
            aria-invalid={validToError ? true : undefined}
            aria-describedby={validToError ? 'offerValidToErr' : undefined}
            onChange={(e) => setValidTo(e.target.value)}
          />
          {validToError ? (
            <p className="err" id="offerValidToErr">
              {validToError}
            </p>
          ) : null}
        </div>
        <div>
          <button type="submit" className="btn btn--ink btn--small" disabled={busy} aria-busy={busy || undefined}>
            {busy ? 'Gemmer …' : 'Gem tilbud'}
          </button>
        </div>
      </form>

      <h3 className="h2" style={{ fontSize: 'var(--fs-lead)' }}>
        Importér tilbud som JSON
      </h3>
      <p className="muted">
        Indsæt et JSON-array fra dit eget værktøj. Priser angives i øre — 3995 er 39,95 kr — og en
        ukendt pris skrives som null. Importen valideres felt for felt, før noget gemmes.
      </p>
      <div className="tfield">
        <label className="label" htmlFor="offerJson">
          Tilbud (JSON)
        </label>
        <textarea
          id="offerJson"
          rows={8}
          value={jsonText}
          placeholder={JSON_EXAMPLE}
          aria-invalid={importErrors.length > 0 ? true : undefined}
          aria-describedby={importErrors.length > 0 ? 'offerJsonErr' : undefined}
          onChange={(e) => setJsonText(e.target.value)}
        />
      </div>
      {importErrors.length > 0 ? (
        <ul className="tilbud__errors" id="offerJsonErr" role="alert">
          {importErrors.map((error) => (
            <li key={error} className="err">
              {error}
            </li>
          ))}
        </ul>
      ) : null}
      <div>
        <button
          type="button"
          className="btn btn--ink btn--small"
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={handleImport}
        >
          {busy ? 'Importerer …' : 'Importér JSON'}
        </button>
      </div>
      <p className="muted">
        Importen kan køres igen uden at lave dubletter: samme butik, vare og periode opdateres i
        stedet for at blive lagt oveni.
      </p>
    </section>
  );
}
