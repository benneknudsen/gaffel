// Manual receipt domain (issue #28): strict Danish amount parsing in integer
// øre, line/discount validation and exact reconciliation. No OCR, no chain
// parser, no floating point in the receipt arithmetic. Pure and client-safe:
// the same rules run in the UI for immediate feedback and on the server
// before a receipt is stored.

export const MAX_RECEIPT_ORE = 10_000_000;
export const MAX_RECEIPT_LINES = 200;
export const MAX_LINE_NAME_LENGTH = 200;
export const MAX_DISCOUNT_LABEL_LENGTH = 80;

export type ReceiptCategory = 'plan' | 'misc';

export interface ReceiptLineInput {
  id?: string;
  name: string;
  amount: string;
  discount?: string;
  discountLabel?: string;
  to?: ReceiptCategory | string;
}

export interface SaveReceiptInput {
  id?: string | null;
  year: number;
  week: number;
  total: string;
  lines: ReceiptLineInput[];
}

export interface ReceiptLineDraft {
  id: string;
  name: string;
  amount: string;
  discount: string;
  discountLabel: string;
  to: ReceiptCategory;
}

/** Canonical stored line: list price and discount in integer øre. Net is
 * always derived as listOre - discountOre so a discount is never applied
 * twice. */
export interface ReceiptLine {
  id: string;
  name: string;
  to: ReceiptCategory;
  listOre: number;
  discountOre: number;
  discountLabel: string;
}

export interface ReceiptView {
  id: string;
  year: number;
  week: number;
  totalOre: number;
  lines: ReceiptLine[];
  createdAt: string;
  updatedAt: string;
}

export interface ReceiptTotals {
  grossOre: number;
  discountOre: number;
  discountLineCount: number;
  netOre: number;
  planOre: number;
  miscOre: number;
  planPct: number;
  miscPct: number;
}

export interface ReceiptReconciliation {
  status: 'reconciled' | 'difference';
  tone: 'sage' | 'clay';
  differenceOre: number;
  chipText: string;
  totals: ReceiptTotals;
}

export type AmountParse =
  | { ok: true; ore: number }
  | { ok: false; reason: 'empty' | 'invalid' | 'range' };

export interface ReceiptLineErrors {
  name?: string;
  amount?: string;
  discount?: string;
  discountLabel?: string;
  to?: string;
}

export interface ReceiptDraft {
  lines: ReceiptLine[];
  lineErrors: Record<string, ReceiptLineErrors>;
  totalError: string | null;
  errors: string[];
  totalOre: number | null;
  totals: ReceiptTotals;
  differenceOre: number | null;
  status: 'reconciled' | 'difference' | 'invalid';
  tone: 'sage' | 'clay';
  chipText: string;
  canSave: boolean;
}

export interface ReceiptFieldErrors {
  household?: string;
  week?: string;
  receipt?: string;
  total?: string;
  lines?: string;
  form?: string;
}

export type ReceiptMutationResult =
  | { ok: true; savedId: string; receipts: ReceiptView[] }
  | { ok: false; fieldErrors: ReceiptFieldErrors };

export type ValidatedReceipt =
  | {
      ok: true;
      totalOre: number;
      lines: ReceiptLine[];
      totals: ReceiptTotals;
      status: 'reconciled' | 'difference';
      differenceOre: number;
    }
  | { ok: false; fieldErrors: ReceiptFieldErrors };

const AMOUNT_PATTERN = /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/;

/** Strict Danish decimal amount -> integer øre. Thousands may be grouped
 * with dots (1.234,56); decimals use comma and one or two digits. Empty,
 * text after the amount, malformed separators, negatives and values above
 * MAX_RECEIPT_ORE are rejected. "0"/"0,00" is a valid explicit zero. */
export function parseDanishOre(raw: unknown): AmountParse {
  if (typeof raw !== 'string') return { ok: false, reason: 'invalid' };
  const value = raw.trim();
  if (!value) return { ok: false, reason: 'empty' };
  if (!AMOUNT_PATTERN.test(value)) return { ok: false, reason: 'invalid' };
  const [krPart, fracPart = ''] = value.split(',');
  const digits = krPart.replace(/\./g, '');
  if (digits.length > 12) return { ok: false, reason: 'range' };
  const kroner = Number(digits);
  if (!Number.isSafeInteger(kroner)) return { ok: false, reason: 'range' };
  const orePart = Number((fracPart + '00').slice(0, 2));
  const ore = kroner * 100 + orePart;
  if (!Number.isSafeInteger(ore) || ore < 0 || ore > MAX_RECEIPT_ORE) {
    return { ok: false, reason: 'range' };
  }
  return { ok: true, ore };
}

export function formatOreInput(ore: number): string {
  const safe = Number.isFinite(ore) ? Math.trunc(ore) : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const kr = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, '0');
  const krText = String(kr).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${krText},${rest}`;
}

function newLineId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return `line-${c.randomUUID()}`;
  return `line-${Date.now()}-${Math.round(Math.random() * 1_000_000_000)}`;
}

export function calcReceiptTotals(lines: readonly ReceiptLine[]): ReceiptTotals {
  let grossOre = 0;
  let discountOre = 0;
  let discountLineCount = 0;
  let planOre = 0;
  let miscOre = 0;
  for (const line of lines) {
    const list = Number.isSafeInteger(line.listOre) ? line.listOre : 0;
    const discount = Number.isSafeInteger(line.discountOre) ? line.discountOre : 0;
    const net = list - discount;
    grossOre += list;
    discountOre += discount;
    if (discount > 0) discountLineCount += 1;
    if (line.to === 'plan') planOre += net;
    else if (line.to === 'misc') miscOre += net;
  }
  const netOre = grossOre - discountOre;
  const planPct = netOre > 0 ? Math.round((planOre * 100) / netOre) : 0;
  const miscPct = netOre > 0 ? 100 - planPct : 0;
  return {
    grossOre,
    discountOre,
    discountLineCount,
    netOre,
    planOre,
    miscOre,
    planPct,
    miscPct,
  };
}

export function reconcileReceipt(
  lines: readonly ReceiptLine[],
  totalOre: number,
): ReceiptReconciliation {
  const totals = calcReceiptTotals(lines);
  const differenceOre = totalOre - totals.netOre;
  if (differenceOre === 0) {
    return {
      status: 'reconciled',
      tone: 'sage',
      differenceOre,
      chipText: `Sum valideret · ${formatOreInput(totals.netOre)} kr`,
      totals,
    };
  }
  return {
    status: 'difference',
    tone: 'clay',
    differenceOre,
    chipText: `Afvigelse ${formatOreInput(Math.abs(differenceOre))} kr`,
    totals,
  };
}

function totalErrorMessage(parse: AmountParse): string {
  if (parse.ok) return '';
  if (parse.reason === 'empty') return 'Skriv totalen på bonen.';
  if (parse.reason === 'range') return 'Totalen er for stor (maks. 100.000,00 kr).';
  return 'Skriv et beløb med tal, fx 247,00.';
}

function amountErrorMessage(parse: AmountParse): string {
  if (parse.ok) return '';
  if (parse.reason === 'empty') return 'Skriv en pris.';
  if (parse.reason === 'range') return 'Beløbet er for stort.';
  return 'Skriv et beløb med tal, fx 24,95.';
}

function discountErrorMessage(parse: AmountParse): string {
  if (parse.ok) return '';
  if (parse.reason === 'range') return 'Rabatten er for stor.';
  return 'Skriv en gyldig rabat.';
}

export function evaluateReceiptDraft(
  lines: readonly ReceiptLineDraft[],
  totalInput: string,
): ReceiptDraft {
  const lineErrors: Record<string, ReceiptLineErrors> = {};
  const parsedLines: ReceiptLine[] = [];
  const errors: string[] = [];

  for (const line of lines) {
    const id = line.id || newLineId();
    const lineError: ReceiptLineErrors = {};
    const name = typeof line.name === 'string' ? line.name.trim() : '';
    if (!name) lineError.name = 'Skriv et varenavn.';
    else if (name.length > MAX_LINE_NAME_LENGTH) lineError.name = 'Varenavnet er for langt.';

    const amountParse = parseDanishOre(line.amount);
    if (!amountParse.ok) lineError.amount = amountErrorMessage(amountParse);

    let discountOre = 0;
    const discountRaw = typeof line.discount === 'string' ? line.discount : '';
    if (discountRaw.trim() !== '') {
      const discountParse = parseDanishOre(discountRaw);
      if (!discountParse.ok) {
        lineError.discount = discountErrorMessage(discountParse);
      } else {
        discountOre = discountParse.ore;
      }
    }

    const to = line.to;
    if (to !== 'plan' && to !== 'misc') lineError.to = 'Vælg madplan eller diverse.';

    if (amountParse.ok && discountOre > amountParse.ore) {
      lineError.discount = 'Rabatten kan ikke være større end prisen.';
    }

    let discountLabel = typeof line.discountLabel === 'string' ? line.discountLabel.trim() : '';
    if (discountLabel.length > MAX_DISCOUNT_LABEL_LENGTH) {
      lineError.discountLabel = 'Rabatnavnet er for langt.';
    }
    if (discountOre === 0) discountLabel = '';
    else if (!discountLabel) discountLabel = 'Rabat';

    if (Object.keys(lineError).length > 0) {
      lineErrors[id] = lineError;
      for (const message of Object.values(lineError)) if (message) errors.push(message);
      continue;
    }
    if (amountParse.ok && (to === 'plan' || to === 'misc')) {
      parsedLines.push({
        id,
        name,
        to,
        listOre: amountParse.ore,
        discountOre,
        discountLabel,
      });
    }
  }

  const totalParse = parseDanishOre(totalInput);
  const totalError = totalParse.ok ? null : totalErrorMessage(totalParse);
  if (totalError) errors.push(totalError);
  if (lines.length === 0) errors.push('Tilføj mindst én varelinje.');

  const totals = calcReceiptTotals(parsedLines);
  const hasLineErrors = Object.keys(lineErrors).length > 0;
  const noLines = lines.length === 0;
  const canSave = !hasLineErrors && !noLines && totalParse.ok;

  if (!canSave || !totalParse.ok) {
    const chipText = hasLineErrors || noLines
      ? 'Ugyldigt input'
      : totalParse.ok
        ? 'Ugyldigt input'
        : totalParse.reason === 'empty'
          ? 'Mangler total'
          : 'Ugyldigt total';
    return {
      lines: parsedLines,
      lineErrors,
      totalError,
      errors: [...new Set(errors)],
      totalOre: totalParse.ok ? totalParse.ore : null,
      totals,
      differenceOre: null,
      status: 'invalid',
      tone: 'clay',
      chipText,
      canSave: false,
    };
  }

  const reconciliation = reconcileReceipt(parsedLines, totalParse.ore);
  return {
    lines: parsedLines,
    lineErrors,
    totalError: null,
    errors: [],
    totalOre: totalParse.ore,
    totals: reconciliation.totals,
    differenceOre: reconciliation.differenceOre,
    status: reconciliation.status,
    tone: reconciliation.tone,
    chipText: reconciliation.chipText,
    canSave: true,
  };
}

export function validateStoredReceiptLines(
  value: unknown,
): { ok: true; lines: ReceiptLine[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) return { ok: false, error: 'lines must be an array' };
  const ids = new Set<string>();
  const lines: ReceiptLine[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'each line must be an object' };
    }
    const row = item as Record<string, unknown>;
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    if (!id) return { ok: false, error: 'line id must be a non-empty string' };
    if (ids.has(id)) return { ok: false, error: `duplicate line id: ${id}` };
    ids.add(id);
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (!name || name.length > MAX_LINE_NAME_LENGTH) {
      return { ok: false, error: 'line name must be a non-empty string' };
    }
    const to = row.to;
    if (to !== 'plan' && to !== 'misc') {
      return { ok: false, error: 'line category must be plan or misc' };
    }
    const listOre = row.listOre;
    if (
      typeof listOre !== 'number' ||
      !Number.isInteger(listOre) ||
      listOre < 0 ||
      listOre > MAX_RECEIPT_ORE
    ) {
      return { ok: false, error: 'line listOre must be an integer in range' };
    }
    const discountOre = row.discountOre;
    if (
      typeof discountOre !== 'number' ||
      !Number.isInteger(discountOre) ||
      discountOre < 0 ||
      discountOre > listOre
    ) {
      return { ok: false, error: 'line discountOre must be an integer between 0 and listOre' };
    }
    const discountLabel = typeof row.discountLabel === 'string' ? row.discountLabel : '';
    if (discountLabel.length > MAX_DISCOUNT_LABEL_LENGTH) {
      return { ok: false, error: 'line discountLabel is too long' };
    }
    lines.push({ id, name, to, listOre, discountOre, discountLabel });
  }
  return { ok: true, lines };
}

export function parseReceiptLinesJson(json: string): ReceiptLine[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  const result = validateStoredReceiptLines(parsed);
  return result.ok ? result.lines : null;
}

export function validateReceiptInput(input: unknown): ValidatedReceipt {
  const fieldErrors: ReceiptFieldErrors = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, fieldErrors: { form: 'Bonen kunne ikke læses.' } };
  }
  const raw = input as Record<string, unknown>;
  const rawLines = raw.lines;
  const lines: ReceiptLine[] = [];
  const ids = new Set<string>();
  if (!Array.isArray(rawLines)) {
    fieldErrors.lines = 'Tilføj mindst én varelinje.';
  } else if (rawLines.length === 0) {
    fieldErrors.lines = 'Tilføj mindst én varelinje.';
  } else if (rawLines.length > MAX_RECEIPT_LINES) {
    fieldErrors.lines = 'Der er for mange varelinjer.';
  } else {
    for (let index = 0; index < rawLines.length; index++) {
      const item = rawLines[index];
      const prefix = `Linje ${index + 1}: `;
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        fieldErrors.lines ??= prefix + 'Linjen kunne ikke læses.';
        continue;
      }
      const row = item as Record<string, unknown>;
      const rawId = typeof row.id === 'string' ? row.id.trim() : '';
      const id = rawId ? rawId.slice(0, 100) : newLineId();
      if (ids.has(id)) {
        fieldErrors.lines ??= prefix + 'Linjen har et duplikeret id.';
      }
      ids.add(id);
      const name = typeof row.name === 'string' ? row.name.trim() : '';
      if (!name) fieldErrors.lines ??= prefix + 'Skriv et varenavn.';
      else if (name.length > MAX_LINE_NAME_LENGTH) {
        fieldErrors.lines ??= prefix + 'Varenavnet er for langt.';
      }
      const to = row.to;
      if (to !== 'plan' && to !== 'misc') {
        fieldErrors.lines ??= prefix + 'Vælg madplan eller diverse.';
      }
      const amountParse = parseDanishOre(row.amount);
      if (!amountParse.ok) {
        fieldErrors.lines ??= prefix + amountErrorMessage(amountParse);
      }
      let discountOre = 0;
      const discountRaw = row.discount;
      if (
        discountRaw !== undefined &&
        discountRaw !== null &&
        !(typeof discountRaw === 'string' && discountRaw.trim() === '')
      ) {
        const discountParse = parseDanishOre(discountRaw);
        if (!discountParse.ok) {
          fieldErrors.lines ??= prefix + discountErrorMessage(discountParse);
        } else {
          discountOre = discountParse.ore;
        }
      }
      if (amountParse.ok && discountOre > amountParse.ore) {
        fieldErrors.lines ??= prefix + 'Rabatten kan ikke være større end prisen.';
      }
      let discountLabel =
        typeof row.discountLabel === 'string' ? row.discountLabel.trim() : '';
      if (row.discountLabel !== undefined && typeof row.discountLabel !== 'string') {
        fieldErrors.lines ??= prefix + 'Rabatnavnet skal være tekst.';
      }
      if (discountLabel.length > MAX_DISCOUNT_LABEL_LENGTH) {
        fieldErrors.lines ??= prefix + 'Rabatnavnet er for langt.';
      }
      if (discountOre === 0) discountLabel = '';
      else if (!discountLabel) discountLabel = 'Rabat';

      if (
        name &&
        name.length <= MAX_LINE_NAME_LENGTH &&
        (to === 'plan' || to === 'misc') &&
        amountParse.ok &&
        discountOre <= amountParse.ore &&
        discountLabel.length <= MAX_DISCOUNT_LABEL_LENGTH
      ) {
        lines.push({
          id,
          name,
          to,
          listOre: amountParse.ore,
          discountOre,
          discountLabel,
        });
      }
    }
  }

  let totalOre: number | null = null;
  const totalParse = parseDanishOre(raw.total);
  if (totalParse.ok) totalOre = totalParse.ore;
  else fieldErrors.total ??= totalErrorMessage(totalParse);

  if (Object.keys(fieldErrors).length > 0 || totalOre === null) {
    return { ok: false, fieldErrors };
  }

  const reconciliation = reconcileReceipt(lines, totalOre);
  return {
    ok: true,
    totalOre,
    lines,
    totals: reconciliation.totals,
    status: reconciliation.status,
    differenceOre: reconciliation.differenceOre,
  };
}
