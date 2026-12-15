// Manual receipt panel (/indkoeb, issue #28): the household enters line
// items, optional discounts and the receipt total by hand. Amounts are parsed
// and calculated in integer øre; only exact equality (varer − rabatter =
// total) is green. A valid total with a difference is still savable and is
// marked as not reconciled after reload. Several receipts per week are kept
// and any receipt can be reopened by its stable id.

"use client";

import { useState, type CSSProperties, type FormEvent } from 'react';
import {
  MAX_DISCOUNT_LABEL_LENGTH,
  MAX_LINE_NAME_LENGTH,
  evaluateReceiptDraft,
  formatOreInput,
  reconcileReceipt,
  type ReceiptFieldErrors,
  type ReceiptLineDraft,
  type ReceiptMutationResult,
  type ReceiptView,
  type SaveReceiptInput,
} from '../lib/manual-receipt';

function newLineId(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return `line-${c.randomUUID()}`;
  return `line-${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
}

function emptyLine(to: 'plan' | 'misc' = 'plan'): ReceiptLineDraft {
  return {
    id: newLineId(),
    name: '',
    amount: '',
    discount: '',
    discountLabel: '',
    to,
  };
}

function draftsFromReceipt(receipt: ReceiptView): ReceiptLineDraft[] {
  return receipt.lines.map((line) => ({
    id: line.id,
    name: line.name,
    amount: formatOreInput(line.listOre),
    discount: line.discountOre > 0 ? formatOreInput(line.discountOre) : '',
    discountLabel: line.discountLabel,
    to: line.to,
  }));
}

function summaryLine(totals: {
  grossOre: number;
  discountOre: number;
  discountLineCount: number;
  netOre: number;
}): string {
  return (
    `Varer ${formatOreInput(totals.grossOre)} kr − rabatter ` +
    `${formatOreInput(totals.discountOre)} kr (${totals.discountLineCount} linjer) = ` +
    `${formatOreInput(totals.netOre)} kr`
  );
}

export function ManualReceipt({
  householdId,
  year,
  week,
  initialReceipts,
  saveReceipt,
  onToast,
}: {
  householdId: string;
  year: number;
  week: number;
  initialReceipts: ReceiptView[];
  saveReceipt: (input: SaveReceiptInput) => Promise<ReceiptMutationResult>;
  onToast: (message: string) => void;
}) {
  const initialSelected =
    initialReceipts.length > 0 ? initialReceipts[initialReceipts.length - 1] : null;
  const [receipts, setReceipts] = useState<ReceiptView[]>(initialReceipts);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialSelected?.id ?? null,
  );
  const [lines, setLines] = useState<ReceiptLineDraft[]>(() =>
    initialSelected ? draftsFromReceipt(initialSelected) : [emptyLine()],
  );
  const [totalInput, setTotalInput] = useState<string>(() =>
    initialSelected ? formatOreInput(initialSelected.totalOre) : '',
  );
  const [pending, setPending] = useState(false);
  const [serverErrors, setServerErrors] = useState<ReceiptFieldErrors>({});

  const draft = evaluateReceiptDraft(lines, totalInput);
  const canonicalById = new Map(draft.lines.map((line) => [line.id, line]));
  const selectedReceipt = receipts.find((receipt) => receipt.id === selectedId) ?? null;
  const serverErrorText =
    Object.values(serverErrors).find((message) => Boolean(message)) ?? '';

  function openReceipt(receipt: ReceiptView) {
    setSelectedId(receipt.id);
    setLines(draftsFromReceipt(receipt));
    setTotalInput(formatOreInput(receipt.totalOre));
    setServerErrors({});
  }

  function startNew() {
    setSelectedId(null);
    setLines([emptyLine()]);
    setTotalInput('');
    setServerErrors({});
  }

  function updateLine(id: string, patch: Partial<ReceiptLineDraft>) {
    setLines((prev) => prev.map((line) => (line.id === id ? { ...line, ...patch } : line)));
  }

  function removeLine(id: string) {
    setLines((prev) => prev.filter((line) => line.id !== id));
  }

  function addLine() {
    setLines((prev) => [...prev, emptyLine()]);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !draft.canSave) return;
    setPending(true);
    setServerErrors({});
    const payload: SaveReceiptInput = {
      ...(selectedId ? { id: selectedId } : {}),
      year,
      week,
      total: totalInput,
      lines: lines.map((line) => ({
        id: line.id,
        name: line.name,
        amount: line.amount,
        discount: line.discount,
        discountLabel: line.discountLabel,
        to: line.to,
      })),
    };
    const result = await saveReceipt(payload);
    setPending(false);
    if (result.ok) {
      setReceipts(result.receipts);
      const saved = result.receipts.find((receipt) => receipt.id === result.savedId);
      if (saved) {
        setSelectedId(saved.id);
        setLines(draftsFromReceipt(saved));
        setTotalInput(formatOreInput(saved.totalOre));
      }
      onToast(
        draft.status === 'difference'
          ? 'Bonen er gemt som ikke-afstemt'
          : 'Bonen er gemt',
      );
    } else {
      setServerErrors(result.fieldErrors);
      const message =
        Object.values(result.fieldErrors).find((value) => Boolean(value)) ||
        'Bonen kunne ikke gemmes.';
      onToast(message);
    }
  }

  return (
    <section className="receipt reveal" aria-labelledby="bonTitle">
      <div className="od-stack">
        <div className="receipt__meta">
          <p className="label muted">Kvitteringsafstemning</p>
          <a
            className="link receipt__back"
            href={`/?husstand=${encodeURIComponent(householdId)}&aar=${year}&uge=${week}`}
          >
            Se ugens retter
          </a>
        </div>
        <h2 className="receipt__title" id="bonTitle">
          Seneste bon
        </h2>
      </div>

      {receipts.length > 0 ? (
        <div className="receipt__saved">
          <p className="label muted">
            Boner i uge {week} · {year} ({receipts.length})
          </p>
          <ul className="receipt__list">
            {receipts.map((receipt, index) => {
              const reconciliation = reconcileReceipt(receipt.lines, receipt.totalOre);
              return (
                <li key={receipt.id}>
                  <button
                    type="button"
                    className="receipt__pick"
                    data-receipt-id={receipt.id}
                    aria-pressed={selectedId === receipt.id}
                    onClick={() => openReceipt(receipt)}
                  >
                    <span className="receipt__pickmain">
                      <span>Bon {index + 1}</span>
                      <span className="label muted">
                        {formatOreInput(receipt.totalOre)} kr
                      </span>
                    </span>
                    <span className="chip" data-tone={reconciliation.tone}>
                      {reconciliation.chipText}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <button type="button" className="link" data-new-receipt onClick={startNew}>
            Ny bon
          </button>
        </div>
      ) : (
        <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
          Ingen bon gemt for ugen endnu. Indtast varelinjer, rabatter og totalen fra din bon.
        </p>
      )}

      <form className="receipt__form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <div className="receipt__status" aria-live="polite">
          <p className="label muted">
            {selectedReceipt ? `Redigerer bon · ${formatOreInput(selectedReceipt.totalOre)} kr` : 'Ny bon'}
          </p>
          <span className="chip" data-tone={draft.tone} data-receipt-chip>
            {draft.chipText}
          </span>
        </div>

        <div className="od-stack" style={{ gap: 12 }}>
          <div
            className="splitbar"
            role="img"
            aria-label={`Madplan ${formatOreInput(draft.totals.planOre)} kr, diverse ${formatOreInput(
              draft.totals.miscOre,
            )} kr`}
          >
            <i
              className="plan"
              style={{ flex: `${draft.totals.planOre} 1 0` }}
            ></i>
            <i
              className="misc"
              style={{ flex: `${draft.totals.miscOre} 1 0` }}
            ></i>
          </div>
          <div className="splitlegend">
            <div className="od-stat">
              <p className="label">Madplan · {draft.totals.planPct} %</p>
              <p className="num">
                {formatOreInput(draft.totals.planOre)} kr
              </p>
            </div>
            <div className="od-stat">
              <p className="label">Diverse · {draft.totals.miscPct} %</p>
              <p className="num">
                {formatOreInput(draft.totals.miscOre)} kr
              </p>
            </div>
          </div>
        </div>

        <div>
          <p className="label muted" style={{ paddingBottom: 8 }}>
            Allokering · {lines.length} varelinjer
          </p>
          <p className="line__sub line__sub--sum" id="discSummary">
            {summaryLine(draft.totals)}
          </p>
          <ul className="receipt__lines" id="lines">
            {lines.map((line, index) => {
              const lineError = draft.lineErrors[line.id];
              const lineCanonical = canonicalById.get(line.id);
              const errorMessages = lineError
                ? [
                    lineError.name,
                    lineError.amount,
                    lineError.discount,
                    lineError.discountLabel,
                    lineError.to,
                  ].filter((message): message is string => Boolean(message))
                : [];
              const errorId = `receipt-line-err-${index}`;
              return (
                <li
                  className="receipt__line"
                  key={line.id}
                  data-line-id={line.id}
                  style={{ '--i': index } as CSSProperties}
                >
                  <div className="receipt__linegrid">
                    <label className="receipt__field receipt__field--name">
                      <span className="label muted">Vare</span>
                      <input
                        data-line-name={line.id}
                        type="text"
                        value={line.name}
                        autoComplete="off"
                        maxLength={MAX_LINE_NAME_LENGTH}
                        placeholder="fx Kaffe"
                        aria-invalid={lineError?.name ? true : undefined}
                        aria-describedby={lineError?.name ? errorId : undefined}
                        onChange={(e) => updateLine(line.id, { name: e.target.value })}
                      />
                    </label>
                    <label className="receipt__field receipt__field--amount">
                      <span className="label muted">Pris (kr)</span>
                      <input
                        data-line-amount={line.id}
                        type="text"
                        inputMode="decimal"
                        value={line.amount}
                        autoComplete="off"
                        placeholder="0,00"
                        aria-invalid={lineError?.amount ? true : undefined}
                        aria-describedby={lineError?.amount ? errorId : undefined}
                        onChange={(e) => updateLine(line.id, { amount: e.target.value })}
                      />
                    </label>
                    <label className="receipt__field receipt__field--disc">
                      <span className="label muted">Rabat (kr)</span>
                      <input
                        data-line-discount={line.id}
                        type="text"
                        inputMode="decimal"
                        value={line.discount}
                        autoComplete="off"
                        placeholder="0,00"
                        aria-invalid={lineError?.discount ? true : undefined}
                        aria-describedby={lineError?.discount ? errorId : undefined}
                        onChange={(e) => updateLine(line.id, { discount: e.target.value })}
                      />
                    </label>
                    <label className="receipt__field receipt__field--disclabel">
                      <span className="label muted">Rabatnavn</span>
                      <input
                        data-line-discount-label={line.id}
                        type="text"
                        value={line.discountLabel}
                        autoComplete="off"
                        maxLength={MAX_DISCOUNT_LABEL_LENGTH}
                        placeholder="Rabat"
                        aria-invalid={lineError?.discountLabel ? true : undefined}
                        aria-describedby={lineError?.discountLabel ? errorId : undefined}
                        onChange={(e) =>
                          updateLine(line.id, { discountLabel: e.target.value })
                        }
                      />
                    </label>
                  </div>
                  <div className="receipt__linefoot">
                    <div className="seg" role="group" aria-label={`Fordel ${line.name || 'varelinje'}`}>
                      <button
                        type="button"
                        data-line={line.id}
                        data-to="plan"
                        aria-pressed={line.to === 'plan'}
                        onClick={() => updateLine(line.id, { to: 'plan' })}
                      >
                        Madplan
                      </button>
                      <button
                        type="button"
                        data-line={line.id}
                        data-to="misc"
                        aria-pressed={line.to === 'misc'}
                        onClick={() => updateLine(line.id, { to: 'misc' })}
                      >
                        Diverse
                      </button>
                    </div>
                    <span className="num receipt__linenet" aria-label="Linjens nettobeløb">
                      {lineCanonical
                        ? `${formatOreInput(
                            lineCanonical.listOre - lineCanonical.discountOre,
                          )} kr`
                        : '—'}
                    </span>
                    <button
                      type="button"
                      className="label receipt__remove"
                      aria-label={`Fjern ${line.name || 'varelinje'}`}
                      onClick={() => removeLine(line.id)}
                    >
                      Fjern
                    </button>
                  </div>
                  {lineCanonical && lineCanonical.discountOre > 0 ? (
                    <span className="line__sub">
                      Liste {formatOreInput(lineCanonical.listOre)} kr ·{' '}
                      {lineCanonical.discountLabel} −
                      {formatOreInput(lineCanonical.discountOre)}
                    </span>
                  ) : null}
                  {errorMessages.length > 0 ? (
                    <p className="err" id={errorId} role="alert">
                      {errorMessages.join(' ')}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            className="btn btn--line btn--small receipt__add"
            data-add-line
            onClick={addLine}
          >
            Tilføj varelinje
          </button>
        </div>

        <div className="totalfield">
          <label htmlFor="bonTotal" style={{ fontWeight: 500 }}>
            Total på bon (kr)
          </label>
          <input
            id="bonTotal"
            data-receipt-total
            type="text"
            inputMode="decimal"
            value={totalInput}
            autoComplete="off"
            aria-describedby="bonTotalErr"
            aria-invalid={draft.totalError ? true : undefined}
            onChange={(e) => setTotalInput(e.target.value)}
          />
          <p
            className="err"
            id="bonTotalErr"
            role={draft.totalError ? 'alert' : undefined}
            hidden={!draft.totalError}
          >
            {draft.totalError}
          </p>
        </div>

        {serverErrorText ? (
          <p className="err" role="alert">
            {serverErrorText}
          </p>
        ) : null}

        <div className="receipt__actions">
          <button
            type="submit"
            className="btn btn--ink"
            data-save-receipt
            disabled={pending || !draft.canSave}
            aria-busy={pending || undefined}
          >
            {pending ? 'Gemmer …' : 'Gem bon'}
          </button>
          <p className="muted" style={{ fontSize: 'var(--fs-small)' }}>
            {draft.status === 'difference'
              ? 'Du kan godt gemme bonen med afvigelse — den vises som ikke-afstemt efter genindlæsning.'
              : 'Kontrollér at varer minus rabatter svarer præcis til totalen på bonen.'}
          </p>
        </div>
      </form>
    </section>
  );
}
