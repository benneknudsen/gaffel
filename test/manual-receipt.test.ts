import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import IndkoebPage from '../app/indkoeb/page';
import { listReceiptsForHousehold, saveReceiptBound } from '../app/indkoeb/actions';
import {
  MAX_RECEIPT_ORE,
  calcReceiptTotals,
  evaluateReceiptDraft,
  formatOreInput,
  parseDanishOre,
  reconcileReceipt,
  validateReceiptInput,
  type ReceiptLine,
  type ReceiptLineDraft,
  type ReceiptLineInput,
  type SaveReceiptInput,
} from '../lib/manual-receipt';
import {
  OwnershipError,
  createHousehold,
  getDb,
  migrate,
  withHousehold,
} from '../lib/db';
import type { ShoppingActions } from '../lib/live-actions';

const REPO_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGINAL_CWD = process.cwd();
const tempDirs: string[] = [];

function freshWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gaffel-manual-receipt-test-'));
  tempDirs.push(dir);
  const srcDir = path.join(REPO_ROOT, 'db', 'migrations');
  const destDir = path.join(dir, 'db', 'migrations');
  fs.mkdirSync(destDir, { recursive: true });
  for (const file of fs.readdirSync(srcDir)) {
    if (!file.endsWith('.sql')) continue;
    fs.copyFileSync(path.join(srcDir, file), path.join(destDir, file));
  }
  return dir;
}

beforeEach(() => {
  const dir = freshWorkspace();
  process.chdir(dir);
  process.env.GFAFFEL_DB_PATH = path.join(dir, 'test.db');
});

afterEach(() => {
  try {
    const db = getDb();
    if (db.$client.open) db.close();
  } catch {
    // No connection opened.
  }
  process.chdir(ORIGINAL_CWD);
  delete process.env.GFAFFEL_DB_PATH;
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function line(overrides: Partial<ReceiptLineInput> = {}): ReceiptLineInput {
  return {
    id: 'line-1',
    name: 'Kaffe',
    amount: '50,00',
    discount: '',
    discountLabel: '',
    to: 'plan',
    ...overrides,
  };
}

function draftLine(overrides: Partial<ReceiptLineDraft> = {}): ReceiptLineDraft {
  return {
    id: 'line-1',
    name: 'Kaffe',
    amount: '50,00',
    discount: '',
    discountLabel: '',
    to: 'plan',
    ...overrides,
  };
}

function canonicalLine(overrides: Partial<ReceiptLine> = {}): ReceiptLine {
  return {
    id: 'line-1',
    name: 'Kaffe',
    to: 'plan',
    listOre: 5000,
    discountOre: 0,
    discountLabel: '',
    ...overrides,
  };
}

function lineToInput(l: ReceiptLine): ReceiptLineInput {
  return {
    id: l.id,
    name: l.name,
    amount: formatOreInput(l.listOre),
    discount: l.discountOre > 0 ? formatOreInput(l.discountOre) : '',
    discountLabel: l.discountLabel,
    to: l.to,
  };
}

function findActions(node: unknown): Partial<ShoppingActions> | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findActions(child);
      if (found) return found;
    }
    return null;
  }
  const el = node as { props?: Record<string, unknown> };
  if (!el.props) return null;
  if (el.props.actions && typeof el.props.actions === 'object') {
    return el.props.actions as Partial<ShoppingActions>;
  }
  if ('children' in el.props) return findActions(el.props.children);
  return null;
}

function findProp(node: unknown, key: string): unknown {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findProp(child, key);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  const el = node as { props?: Record<string, unknown> };
  if (!el.props) return undefined;
  if (key in el.props) return el.props[key];
  if ('children' in el.props) return findProp(el.props.children, key);
  return undefined;
}

async function pageFor(householdId: string, year: number, week: number) {
  return IndkoebPage({
    searchParams: Promise.resolve({
      husstand: householdId,
      aar: String(year),
      uge: String(week),
    }),
  });
}

async function receiptActions(
  householdId: string,
  year: number,
  week: number,
): Promise<ShoppingActions> {
  const page = await pageFor(householdId, year, week);
  const actions = findActions(page);
  if (!actions || typeof actions.saveReceipt !== 'function') {
    throw new Error('missing bound saveReceipt action');
  }
  return actions as ShoppingActions;
}

describe('strict Danish amount parsing in integer øre', () => {
  it('parses commas, optional thousand dots, one or two decimals and explicit zero', () => {
    expect(parseDanishOre('247,00')).toEqual({ ok: true, ore: 24700 });
    expect(parseDanishOre('247,5')).toEqual({ ok: true, ore: 24750 });
    expect(parseDanishOre('1.234,56')).toEqual({ ok: true, ore: 123456 });
    expect(parseDanishOre('1.234')).toEqual({ ok: true, ore: 123400 });
    expect(parseDanishOre('0')).toEqual({ ok: true, ore: 0 });
    expect(parseDanishOre('0,00')).toEqual({ ok: true, ore: 0 });
    expect(parseDanishOre('  19,99  ')).toEqual({ ok: true, ore: 1999 });
  });

  it('separates an empty field from an explicit zero', () => {
    expect(parseDanishOre('')).toEqual({ ok: false, reason: 'empty' });
    expect(parseDanishOre('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(parseDanishOre('0')).toEqual({ ok: true, ore: 0 });
  });

  it('rejects text after the amount, malformed separators and negatives', () => {
    for (const raw of [
      '247 kr',
      '247,00,-',
      'abc',
      '247,001',
      '1.23',
      '247.',
      ',50',
      '-5,00',
      '+5,00',
      '1 234,56',
      '247,00\nkr',
    ]) {
      expect(parseDanishOre(raw), raw).toEqual({ ok: false, reason: 'invalid' });
    }
  });

  it('enforces the øre ceiling at exactly MAX_RECEIPT_ORE and rejects one øre over', () => {
    expect(MAX_RECEIPT_ORE).toBe(10_000_000);
    expect(parseDanishOre('100.000,00')).toEqual({ ok: true, ore: MAX_RECEIPT_ORE });
    expect(parseDanishOre('100.000,01')).toEqual({ ok: false, reason: 'range' });
    expect(parseDanishOre('9.999.999,99')).toEqual({ ok: false, reason: 'range' });
    expect(parseDanishOre('999999999999999999999')).toEqual({ ok: false, reason: 'range' });
  });

  it('formats integer øre back into a Danish input value', () => {
    expect(formatOreInput(24700)).toBe('247,00');
    expect(formatOreInput(123456)).toBe('1.234,56');
    expect(formatOreInput(0)).toBe('0,00');
  });
});

describe('receipt arithmetic, discounts and reconciliation in integer øre', () => {
  it('subtracts each discount exactly once: varer − rabatter = total', () => {
    const lines = [
      canonicalLine({ id: 'a', listOre: 5000, discountOre: 500, discountLabel: 'Lidl Plus' }),
      canonicalLine({ id: 'b', to: 'misc', listOre: 3000, discountOre: 0 }),
    ];
    const totals = calcReceiptTotals(lines);
    expect(totals).toEqual({
      grossOre: 8000,
      discountOre: 500,
      discountLineCount: 1,
      netOre: 7500,
      planOre: 4500,
      miscOre: 3000,
      planPct: 60,
      miscPct: 40,
    });
    expect(reconcileReceipt(lines, 7500)).toMatchObject({
      status: 'reconciled',
      tone: 'sage',
      differenceOre: 0,
      chipText: 'Sum valideret · 75,00 kr',
    });
    // A double deduction would make 70,00 reconcile; it must not.
    expect(reconcileReceipt(lines, 7000)).toMatchObject({
      status: 'difference',
      tone: 'clay',
      differenceOre: -500,
      chipText: 'Afvigelse 5,00 kr',
    });
  });

  it('accepts total 0 and exact zero-øre sums, and reports ±1 øre exactly', () => {
    const zeroLines = [canonicalLine({ listOre: 0, discountOre: 0 })];
    expect(calcReceiptTotals(zeroLines).netOre).toBe(0);
    expect(reconcileReceipt(zeroLines, 0)).toMatchObject({
      status: 'reconciled',
      tone: 'sage',
      chipText: 'Sum valideret · 0,00 kr',
    });

    const lines = [canonicalLine({ listOre: 10000, discountOre: 0 })];
    expect(reconcileReceipt(lines, 10000).status).toBe('reconciled');
    expect(reconcileReceipt(lines, 10001)).toMatchObject({
      status: 'difference',
      tone: 'clay',
      differenceOre: 1,
      chipText: 'Afvigelse 0,01 kr',
    });
    expect(reconcileReceipt(lines, 9999)).toMatchObject({
      status: 'difference',
      tone: 'clay',
      differenceOre: -1,
      chipText: 'Afvigelse 0,01 kr',
    });
  });

  it('keeps empty total invalid and non-green while a 1-øre difference is still savable', () => {
    const lines = [draftLine({ amount: '100,00' })];
    const missing = evaluateReceiptDraft(lines, '');
    expect(missing.status).toBe('invalid');
    expect(missing.tone).toBe('clay');
    expect(missing.chipText).toBe('Mangler total');
    expect(missing.totalError).toBeTruthy();
    expect(missing.canSave).toBe(false);

    const invalid = evaluateReceiptDraft(lines, '100 kr');
    expect(invalid.status).toBe('invalid');
    expect(invalid.tone).toBe('clay');
    expect(invalid.canSave).toBe(false);

    const difference = evaluateReceiptDraft(lines, '100,01');
    expect(difference.status).toBe('difference');
    expect(difference.tone).toBe('clay');
    expect(difference.differenceOre).toBe(1);
    expect(difference.canSave).toBe(true);
  });

  it('changes status immediately when a validated line is edited', () => {
    const before = evaluateReceiptDraft([draftLine({ amount: '50,00' })], '50,00');
    expect(before.status).toBe('reconciled');
    expect(before.tone).toBe('sage');
    const after = evaluateReceiptDraft([draftLine({ amount: '50,01' })], '50,00');
    expect(after.status).toBe('difference');
    expect(after.tone).toBe('clay');
    expect(after.chipText).toBe('Afvigelse 0,01 kr');
  });

  it('rejects empty line fields, malformed amounts, discount above price and blank names', () => {
    const draft = evaluateReceiptDraft(
      [
        draftLine({ id: 'a', name: '', amount: '10,00' }),
        draftLine({ id: 'b', amount: '' }),
        draftLine({ id: 'c', amount: '10 kr' }),
        draftLine({ id: 'd', amount: '10,00', discount: '10,01' }),
      ],
      '10,00',
    );
    expect(draft.status).toBe('invalid');
    expect(draft.tone).toBe('clay');
    expect(draft.canSave).toBe(false);
    expect(draft.lineErrors.a.name).toBeTruthy();
    expect(draft.lineErrors.b.amount).toBeTruthy();
    expect(draft.lineErrors.c.amount).toBeTruthy();
    expect(draft.lineErrors.d.discount).toBeTruthy();
    expect(draft.tone).not.toBe('sage');
  });

  it('handles Danish decimal comma discounts without floating point drift', () => {
    const lines = [
      {
        id: 'a',
        name: 'Tilbud',
        to: 'plan' as const,
        listOre: parseDanishOre('19,99').ok ? 1999 : -1,
        discountOre: parseDanishOre('0,10').ok ? 10 : -1,
        discountLabel: 'Rabat',
      },
      {
        id: 'b',
        name: 'Tilbud 2',
        to: 'misc' as const,
        listOre: parseDanishOre('0,20').ok ? 20 : -1,
        discountOre: parseDanishOre('0,01').ok ? 1 : -1,
        discountLabel: 'Rabat',
      },
    ];
    const totals = calcReceiptTotals(lines);
    expect(totals.grossOre).toBe(2019);
    expect(totals.discountOre).toBe(11);
    expect(totals.netOre).toBe(2008);
  });
});

describe('server validation contract', () => {
  it('normalizes valid input, allows difference and total 0, and rejects invalid totals/lines', () => {
    const valid = validateReceiptInput({
      year: 2026,
      week: 1,
      total: '75,00',
      lines: [
        line({ id: 'a', amount: '50,00', discount: '5,00', discountLabel: 'Lidl Plus' }),
        line({ id: 'b', name: 'Tabs', amount: '30,00', to: 'misc' }),
      ],
    });
    expect(valid.ok).toBe(true);
    if (!valid.ok) throw new Error('expected ok');
    expect(valid.totalOre).toBe(7500);
    expect(valid.lines).toEqual([
      {
        id: 'a',
        name: 'Kaffe',
        to: 'plan',
        listOre: 5000,
        discountOre: 500,
        discountLabel: 'Lidl Plus',
      },
      {
        id: 'b',
        name: 'Tabs',
        to: 'misc',
        listOre: 3000,
        discountOre: 0,
        discountLabel: '',
      },
    ]);
    expect(valid.status).toBe('reconciled');

    const difference = validateReceiptInput({
      year: 2026,
      week: 1,
      total: '75,01',
      lines: [line({ id: 'a', amount: '75,00' })],
    });
    expect(difference.ok).toBe(true);
    if (difference.ok) {
      expect(difference.status).toBe('difference');
      expect(difference.differenceOre).toBe(1);
    }

    const zero = validateReceiptInput({
      year: 2026,
      week: 1,
      total: '0',
      lines: [line({ id: 'z', amount: '0,00' })],
    });
    expect(zero.ok).toBe(true);

    const badTotal = validateReceiptInput({
      year: 2026,
      week: 1,
      total: '',
      lines: [line()],
    });
    expect(badTotal.ok).toBe(false);
    if (!badTotal.ok) expect(badTotal.fieldErrors.total).toBeTruthy();

    const withHousehold = validateReceiptInput({
      year: 2026,
      week: 1,
      total: '50,00',
      lines: [line()],
      householdId: 'forged',
    } as unknown as SaveReceiptInput);
    // The pure validator only validates its own shape; household rejection is
    // the bound server action's job (tested below).
    expect(withHousehold.ok).toBe(true);

    for (const badLine of [
      line({ name: '' }),
      line({ amount: '' }),
      line({ amount: '50 kr' }),
      line({ discount: '50,01' }),
      line({ to: 'other' as unknown as 'plan' }),
    ]) {
      const result = validateReceiptInput({
        year: 2026,
        week: 1,
        total: '50,00',
        lines: [badLine],
      });
      expect(result.ok).toBe(false);
    }

    const noLines = validateReceiptInput({ year: 2026, week: 1, total: '0', lines: [] });
    expect(noLines.ok).toBe(false);
    const duplicateIds = validateReceiptInput({
      year: 2026,
      week: 1,
      total: '100,00',
      lines: [line({ id: 'same' }), line({ id: 'same', name: 'Anden' })],
    });
    expect(duplicateIds.ok).toBe(false);
  });
});

describe('durable manual receipts: multiple per week, stable ids, reopen and isolation', () => {
  it('saves two receipts, swaps and edits lines by stable id, reopens the DB and keeps both intact', async () => {
    migrate();
    const a = createHousehold('Bon-husstand A');
    const actions = await receiptActions(a.id, 2026, 1);

    const save1 = await actions.saveReceipt({
      year: 2026,
      week: 1,
      total: '75,00',
      lines: [
        {
          id: 'line-coffee',
          name: 'Kaffe',
          amount: '50,00',
          discount: '5,00',
          discountLabel: 'Lidl Plus',
          to: 'plan',
        },
        { id: 'line-tabs', name: 'Opvasketabs', amount: '30,00', to: 'misc' },
      ],
    });
    expect(save1.ok).toBe(true);
    if (!save1.ok) throw new Error('expected ok');
    expect(save1.receipts).toHaveLength(1);
    const first = save1.receipts[0];
    expect(first.id).toBe(save1.savedId);
    expect(first.lines.map((l) => l.id)).toEqual(['line-coffee', 'line-tabs']);
    expect(reconcileReceipt(first.lines, first.totalOre)).toMatchObject({
      status: 'reconciled',
      tone: 'sage',
      differenceOre: 0,
    });

    const save2 = await actions.saveReceipt({
      year: 2026,
      week: 1,
      total: '40,01',
      lines: [{ id: 'line-bread', name: 'Brød', amount: '40,00', to: 'misc' }],
    });
    expect(save2.ok).toBe(true);
    if (!save2.ok) throw new Error('expected ok');
    expect(save2.receipts).toHaveLength(2);
    const secondId = save2.savedId;
    expect(secondId).not.toBe(first.id);
    const secondBefore = save2.receipts.find((r) => r.id === secondId);
    expect(secondBefore).toBeDefined();
    expect(reconcileReceipt(secondBefore!.lines, secondBefore!.totalOre)).toMatchObject({
      status: 'difference',
      tone: 'clay',
      differenceOre: 1,
      chipText: 'Afvigelse 0,01 kr',
    });

    // Swap the two lines and edit one line via its stable id.
    const swapped = [lineToInput(first.lines[1]), lineToInput(first.lines[0])];
    const edited = swapped.map((l) =>
      l.id === 'line-coffee'
        ? {
            ...l,
            amount: '60,00',
            discount: '10,00',
            discountLabel: 'Avisrabat',
            to: 'plan' as const,
          }
        : { ...l, to: 'misc' as const },
    );
    const resave = await actions.saveReceipt({
      id: first.id,
      year: 2026,
      week: 1,
      total: '80,00',
      lines: edited,
    });
    expect(resave.ok).toBe(true);
    if (!resave.ok) throw new Error('expected ok');
    expect(resave.savedId).toBe(first.id);
    expect(resave.receipts).toHaveLength(2);
    const othersDuringEdit = resave.receipts.find((r) => r.id === secondId);
    expect(othersDuringEdit).toEqual(secondBefore);

    getDb().close();
    const reloaded = listReceiptsForHousehold(a.id, 2026, 1);
    expect(reloaded).toHaveLength(2);
    const reopened = reloaded.find((r) => r.id === first.id);
    expect(reopened).toBeDefined();
    expect(reopened!.lines.map((l) => l.id)).toEqual(['line-tabs', 'line-coffee']);
    expect(reopened!.lines).toEqual([
      {
        id: 'line-tabs',
        name: 'Opvasketabs',
        to: 'misc',
        listOre: 3000,
        discountOre: 0,
        discountLabel: '',
      },
      {
        id: 'line-coffee',
        name: 'Kaffe',
        to: 'plan',
        listOre: 6000,
        discountOre: 1000,
        discountLabel: 'Avisrabat',
      },
    ]);
    expect(reopened!.totalOre).toBe(8000);
    const reopenedTotals = calcReceiptTotals(reopened!.lines);
    expect(reopenedTotals).toMatchObject({
      grossOre: 9000,
      discountOre: 1000,
      netOre: 8000,
      planOre: 5000,
      miscOre: 3000,
    });

    const reopenedSecond = reloaded.find((r) => r.id === secondId);
    expect(reopenedSecond).toEqual(secondBefore);
    expect(reconcileReceipt(reopenedSecond!.lines, reopenedSecond!.totalOre)).toMatchObject({
      status: 'difference',
      differenceOre: 1,
      tone: 'clay',
    });
    // No prototype example rows ever entered the stored receipt.
    expect(reopened!.lines.some((l) => l.name === 'Kyllingebryst')).toBe(false);
    expect(reopened!.lines.some((l) => l.name === 'Bærepose')).toBe(false);
  });

  it('keeps receipts separated by household, ISO year and week across navigation', async () => {
    migrate();
    const a = createHousehold('Uge-husstand A');
    const b = createHousehold('Uge-husstand B');
    const actionsA1 = await receiptActions(a.id, 2026, 1);
    const saveA1 = await actionsA1.saveReceipt({
      year: 2026,
      week: 1,
      total: '10,00',
      lines: [line({ id: 'a-w1', amount: '10,00' })],
    });
    expect(saveA1.ok).toBe(true);
    if (!saveA1.ok) throw new Error('expected ok');
    const a1Id = saveA1.savedId;

    const saveA2 = await actionsA1.saveReceipt({
      year: 2026,
      week: 2,
      total: '20,00',
      lines: [line({ id: 'a-w2', amount: '20,00' })],
    });
    expect(saveA2.ok).toBe(true);
    if (!saveA2.ok) throw new Error('expected ok');
    const a2Id = saveA2.savedId;

    const saveAYear = await actionsA1.saveReceipt({
      year: 2025,
      week: 1,
      total: '30,00',
      lines: [line({ id: 'a-2025', amount: '30,00' })],
    });
    expect(saveAYear.ok).toBe(true);
    if (!saveAYear.ok) throw new Error('expected ok');
    const aYearId = saveAYear.savedId;

    const actionsB = await receiptActions(b.id, 2026, 1);
    const saveB = await actionsB.saveReceipt({
      year: 2026,
      week: 1,
      total: '40,00',
      lines: [line({ id: 'b-w1', amount: '40,00' })],
    });
    expect(saveB.ok).toBe(true);
    if (!saveB.ok) throw new Error('expected ok');
    const bId = saveB.savedId;

    expect(listReceiptsForHousehold(a.id, 2026, 1).map((r) => r.id)).toEqual([a1Id]);
    expect(listReceiptsForHousehold(a.id, 2026, 2).map((r) => r.id)).toEqual([a2Id]);
    expect(listReceiptsForHousehold(a.id, 2025, 1).map((r) => r.id)).toEqual([aYearId]);
    expect(listReceiptsForHousehold(b.id, 2026, 1).map((r) => r.id)).toEqual([bId]);
    expect(listReceiptsForHousehold(b.id, 2026, 2)).toEqual([]);

    // Render the page for each week and back: only that week's receipts are props.
    const pageW1 = await pageFor(a.id, 2026, 1);
    const pageW2 = await pageFor(a.id, 2026, 2);
    const pageBack = await pageFor(a.id, 2026, 1);
    const receiptsW1 = findProp(pageW1, 'initialReceipts') as Array<{ id: string }>;
    const receiptsW2 = findProp(pageW2, 'initialReceipts') as Array<{ id: string }>;
    const receiptsBack = findProp(pageBack, 'initialReceipts') as Array<{ id: string }>;
    expect(receiptsW1.map((r) => r.id)).toEqual([a1Id]);
    expect(receiptsW2.map((r) => r.id)).toEqual([a2Id]);
    expect(receiptsBack.map((r) => r.id)).toEqual([a1Id]);

    // Household B cannot read or edit A's receipt, directly or through its bound action.
    const scopeB = withHousehold(b.id);
    expect(() => scopeB.receipts.getById(a1Id)).toThrow(OwnershipError);
    expect(() => scopeB.receipts.update(a1Id, { total_ore: 1 })).toThrow(OwnershipError);
    expect(scopeB.receipts.listByWeek(2026, 1).map((r) => r.id)).toEqual([bId]);

    const aBefore = listReceiptsForHousehold(a.id, 2026, 1);
    const bEditForeign = await actionsB.saveReceipt({
      id: a1Id,
      year: 2026,
      week: 1,
      total: '1,00',
      lines: [line({ id: 'hijack', name: 'Stjålet', amount: '1,00' })],
    });
    expect(bEditForeign.ok).toBe(false);
    expect(listReceiptsForHousehold(a.id, 2026, 1)).toEqual(aBefore);
    expect(listReceiptsForHousehold(b.id, 2026, 1).map((r) => r.id)).toEqual([bId]);

    // A action cannot edit B's receipt either, and cannot move a receipt across weeks.
    const aEditForeign = await actionsA1.saveReceipt({
      id: bId,
      year: 2026,
      week: 1,
      total: '1,00',
      lines: [line({ id: 'hijack', amount: '1,00' })],
    });
    expect(aEditForeign.ok).toBe(false);
    const wrongWeek = await actionsA1.saveReceipt({
      id: a1Id,
      year: 2026,
      week: 2,
      total: '1,00',
      lines: [line({ id: 'move', amount: '1,00' })],
    });
    expect(wrongWeek.ok).toBe(false);
    expect(listReceiptsForHousehold(a.id, 2026, 1)).toEqual(aBefore);
    expect(listReceiptsForHousehold(a.id, 2026, 2).map((r) => r.id)).toEqual([a2Id]);

    // Forged household authority in the payload is rejected without writes.
    const forged = await saveReceiptBound(b.id, {
      householdId: a.id,
      year: 2026,
      week: 1,
      total: '5,00',
      lines: [line({ id: 'forged', amount: '5,00' })],
    } as unknown as SaveReceiptInput);
    expect(forged.ok).toBe(false);
    if (!forged.ok) expect(forged.fieldErrors.household).toBeTruthy();
    const unknownHousehold = await saveReceiptBound('findes-ikke', {
      year: 2026,
      week: 1,
      total: '5,00',
      lines: [line({ id: 'unknown', amount: '5,00' })],
    });
    expect(unknownHousehold.ok).toBe(false);
    if (!unknownHousehold.ok) expect(unknownHousehold.fieldErrors.household).toBeTruthy();
    expect(listReceiptsForHousehold(a.id, 2026, 1)).toEqual(aBefore);
  });

  it('validates complex invalid writes without changing rows and preserves settings, payloads and unknown nested line fields', async () => {
    migrate();
    const a = createHousehold('Bevar-husstand');
    const scope = withHousehold(a.id);
    scope.setups.upsert({
      adults: 3,
      kids: 2,
      kid_name: 'Test',
      filters: JSON.stringify(['Mild krydring']),
      zip: '8000',
      shops: JSON.stringify(['REMA 1000']),
      protein: 'mere vegetar',
      avoid: JSON.stringify(['suppe']),
      allergens: JSON.stringify(['Mælk']),
      week_stores: JSON.stringify(['rema']),
    });
    const week = scope.weeks.create({ year: 2026, week_number: 1, status: 'draft' });
    const keptItem = scope.weekItems.create({
      week_id: week.id,
      kind: 'extra',
      slot: 0,
      position: 0,
      item_id: 'keep-item',
      payload: JSON.stringify({
        id: 'keep-item',
        name: 'Beholdes',
        nested: { keep: true, list: [1, 2] },
      }),
    });
    const actions = await receiptActions(a.id, 2026, 1);

    const saved = await actions.saveReceipt({
      year: 2026,
      week: 1,
      total: '75,00',
      lines: [
        { id: 'keep-line', name: 'Kaffe', amount: '50,00', discount: '5,00', to: 'plan' },
        { id: 'other-line', name: 'Brød', amount: '30,00', to: 'misc' },
      ],
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error('expected ok');
    const receiptId = saved.savedId;

    // Inject forward-compatible unknown nested fields into the stored receipt and line.
    const db = getDb();
    const row = db.$client
      .prepare('SELECT lines_json, payload FROM receipts WHERE id = ?')
      .get(receiptId) as { lines_json: string; payload: string };
    const storedLines = JSON.parse(row.lines_json) as Array<Record<string, unknown>>;
    storedLines[0] = {
      ...storedLines[0],
      future: { nested: { keep: ['a', 'b'] } },
    };
    db.$client
      .prepare('UPDATE receipts SET lines_json = ?, payload = ? WHERE id = ?')
      .run(
        JSON.stringify(storedLines),
        JSON.stringify({ futureReceipt: { nested: [true, null, { deep: 'ok' }] } }),
        receiptId,
      );

    const setupBefore = JSON.stringify(scope.setups.get());
    const weekBefore = JSON.stringify(scope.weeks.list());
    const itemBefore = JSON.stringify(scope.weekItems.list());

    const edited = await actions.saveReceipt({
      id: receiptId,
      year: 2026,
      week: 1,
      total: '80,00',
      lines: [
        { id: 'other-line', name: 'Brød', amount: '30,00', to: 'misc' },
        {
          id: 'keep-line',
          name: 'Kaffe',
          amount: '60,00',
          discount: '10,00',
          discountLabel: 'Rabat',
          to: 'plan',
        },
      ],
    });
    expect(edited.ok).toBe(true);
    expect(JSON.stringify(scope.setups.get())).toBe(setupBefore);
    expect(JSON.stringify(scope.weeks.list())).toBe(weekBefore);
    expect(JSON.stringify(scope.weekItems.list())).toBe(itemBefore);
    expect(scope.weekItems.getById(keptItem.id)?.payload).toContain('"keep":true');

    const reopenedRow = db.$client
      .prepare('SELECT lines_json, payload FROM receipts WHERE id = ?')
      .get(receiptId) as { lines_json: string; payload: string };
    const reopenedLines = JSON.parse(reopenedRow.lines_json) as Array<
      Record<string, unknown>
    >;
    const keptLine = reopenedLines.find((l) => l.id === 'keep-line');
    expect(keptLine?.future).toEqual({ nested: { keep: ['a', 'b'] } });
    expect(JSON.parse(reopenedRow.payload)).toEqual({
      futureReceipt: { nested: [true, null, { deep: 'ok' }] },
    });

    // Invalid updates leave the stored rows byte-for-byte unchanged.
    const snapshotDb = () =>
      JSON.stringify({
        receipts: db.$client.prepare('SELECT * FROM receipts ORDER BY id').all(),
        setup: scope.setups.get(),
        weeks: scope.weeks.list(),
        items: scope.weekItems.list(),
      });
    const beforeInvalid = snapshotDb();
    const validLines = [line({ id: 'line-1', amount: '60,00', discount: '10,00' })];
    const invalidInputs: SaveReceiptInput[] = [
      { id: receiptId, year: 2026, week: 1, total: '', lines: validLines },
      { id: receiptId, year: 2026, week: 1, total: 'abc', lines: validLines },
      { id: receiptId, year: 2026, week: 1, total: '50 kr', lines: validLines },
      {
        id: receiptId,
        year: 2026,
        week: 1,
        total: '100.000,01',
        lines: validLines,
      },
      {
        id: receiptId,
        year: 2026,
        week: 1,
        total: '50,00',
        lines: [line({ id: 'line-1', amount: '', to: 'plan' })],
      },
      {
        id: receiptId,
        year: 2026,
        week: 1,
        total: '50,00',
        lines: [line({ id: 'line-1', amount: '50 kr', to: 'plan' })],
      },
      {
        id: receiptId,
        year: 2026,
        week: 1,
        total: '50,00',
        lines: [
          line({ id: 'line-1', amount: '50,00', discount: '50,01', to: 'plan' }),
        ],
      },
      {
        id: receiptId,
        year: 2026,
        week: 1,
        total: '50,00',
        lines: [line({ id: 'line-1', name: '', amount: '50,00', to: 'plan' })],
      },
      {
        id: receiptId,
        year: 2026,
        week: 1,
        total: '50,00',
        lines: [line({ id: 'line-1', amount: '50,00', to: 'other' as 'plan' })],
      },
      { id: receiptId, year: 2026, week: 1, total: '0', lines: [] },
      { id: receiptId, year: 2026, week: 54, total: '50,00', lines: validLines },
      { id: receiptId, year: 1969, week: 1, total: '50,00', lines: validLines },
      { id: 'unknown-receipt', year: 2026, week: 1, total: '50,00', lines: validLines },
    ];
    for (const input of invalidInputs) {
      const result = await actions.saveReceipt(input);
      expect(result.ok, `${input.total} ${input.week}`).toBe(false);
    }
    expect(snapshotDb()).toBe(beforeInvalid);

    // Valid total 0 and valid difference still save.
    const zero = await actions.saveReceipt({
      year: 2026,
      week: 1,
      total: '0',
      lines: [line({ id: 'zero-line', name: 'Gratis', amount: '0,00' })],
    });
    expect(zero.ok).toBe(true);
    const diff = await actions.saveReceipt({
      year: 2026,
      week: 1,
      total: '50,01',
      lines: [line({ id: 'diff-line', amount: '50,00' })],
    });
    expect(diff.ok).toBe(true);
    if (diff.ok) {
      const savedDiff = diff.receipts.find((r) => r.id === diff.savedId);
      expect(reconcileReceipt(savedDiff!.lines, savedDiff!.totalOre)).toMatchObject({
        status: 'difference',
        differenceOre: 1,
      });
    }
  });

  it('rejects invalid scope rows and raw SQL check violations; GET creates no rows', async () => {
    migrate();
    const a = createHousehold('DB-husstand A');
    expect(
      getDb()
        .$client.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='receipts'")
        .get(),
    ).toBeTruthy();
    const scope = withHousehold(a.id);
    const direct = scope.receipts.create({
      year: 2026,
      week_number: 1,
      total_ore: 100,
      lines_json: JSON.stringify([
        canonicalLine({ id: 'direct-line', listOre: 100, discountOre: 0 }),
      ]),
    });
    expect(scope.receipts.getById(direct.id)).toEqual(direct);
    expect(scope.receipts.listByWeek(2026, 1).map((r) => r.id)).toEqual([direct.id]);
    expect(() => scope.receipts.getById('findes-ikke')).not.toThrow();
    expect(scope.receipts.getById('findes-ikke')).toBeNull();

    const preserved = scope.receipts.update(direct.id, { total_ore: 101 });
    expect(preserved.total_ore).toBe(101);
    expect(preserved.payload).toBe('{}');
    expect(preserved.lines_json).toBe(direct.lines_json);

    expect(() =>
      scope.receipts.create({ year: 2026, week_number: 1, total_ore: -1 }),
    ).toThrow();
    expect(() =>
      scope.receipts.create({ year: 2026, week_number: 1, total_ore: MAX_RECEIPT_ORE + 1 }),
    ).toThrow();
    expect(() =>
      scope.receipts.create({
        year: 2026,
        week_number: 1,
        total_ore: 100,
        lines_json: JSON.stringify([
          canonicalLine({ listOre: 100, discountOre: 101 }),
        ]),
      }),
    ).toThrow();

    const sqlite = getDb().$client;
    expect(() =>
      sqlite
        .prepare(
          `INSERT INTO receipts (id, household_id, year, week_number, total_ore, lines_json, payload, created_at, updated_at)
           VALUES ('raw-bad', ?, 2026, 1, -5, '[]', '{}', 'x', 'x')`,
        )
        .run(a.id),
    ).toThrow();

    // GET on /indkoeb with a household but no weeks/receipts creates nothing.
    const counts = () => ({
      weeks: (sqlite.prepare('SELECT COUNT(*) AS c FROM weeks').get() as { c: number }).c,
      items: (sqlite.prepare('SELECT COUNT(*) AS c FROM week_items').get() as { c: number }).c,
      receipts: (sqlite.prepare('SELECT COUNT(*) AS c FROM receipts').get() as { c: number })
        .c,
      households: (
        sqlite.prepare('SELECT COUNT(*) AS c FROM households').get() as { c: number }
      ).c,
    });
    const before = counts();
    await pageFor(a.id, 2026, 1);
    expect(counts()).toEqual(before);
  });
});
