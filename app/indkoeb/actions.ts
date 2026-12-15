// Server-side manual receipt read/write (#28). Every read and write goes
// through lib/db with the server-validated household id and an explicit ISO
// year/week; the client never supplies household authority. Invalid totals
// and invalid lines are rejected before any transaction starts, while a
// valid total that differs from the line sum is stored as not reconciled.

import {
  OwnershipError,
  getDb,
  getHousehold,
  migrate,
  withHousehold,
  type ReceiptRecord,
} from '../../lib/db';
import { isValidIsoWeek } from '../../lib/live-plan';
import {
  parseReceiptLinesJson,
  validateReceiptInput,
  type ReceiptFieldErrors,
  type ReceiptLine,
  type ReceiptMutationResult,
  type ReceiptView,
  type SaveReceiptInput,
} from '../../lib/manual-receipt';

const HOUSEHOLD_NOT_FOUND = 'Husstanden blev ikke fundet.';
const WEEK_INVALID = 'Vælg en gyldig uge.';
const RECEIPT_NOT_FOUND = 'Bonen blev ikke fundet.';

function fail(field: keyof ReceiptFieldErrors, message: string): ReceiptMutationResult {
  return { ok: false, fieldErrors: { [field]: message } };
}

function receiptView(row: ReceiptRecord): ReceiptView {
  const lines = parseReceiptLinesJson(row.lines_json);
  if (!lines) throw new Error(`Stored receipt ${row.id} has invalid lines_json`);
  return {
    id: row.id,
    year: row.year,
    week: row.week_number,
    totalOre: row.total_ore,
    lines,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function hasClientHousehold(input: unknown): boolean {
  if (!input || typeof input !== 'object') return false;
  const record = input as Record<string, unknown>;
  return (
    Object.prototype.hasOwnProperty.call(record, 'householdId') ||
    Object.prototype.hasOwnProperty.call(record, 'household_id')
  );
}

function readStoredLineExtras(linesJson: string): Map<string, Record<string, unknown>> {
  const byId = new Map<string, Record<string, unknown>>();
  try {
    const parsed: unknown = JSON.parse(linesJson);
    if (!Array.isArray(parsed)) return byId;
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const record = item as Record<string, unknown>;
      if (typeof record.id === 'string' && record.id.trim()) {
        byId.set(record.id, record);
      }
    }
  } catch {
    // Invalid stored JSON is rejected by the repository on the next write.
  }
  return byId;
}

/* Keep unknown/nested fields attached to the same stable line id when a
   receipt is edited or its lines are reordered. Known canonical fields
   always come from the freshly validated input. */
function mergeLineExtras(existingJson: string, incoming: ReceiptLine[]): unknown[] {
  const existing = readStoredLineExtras(existingJson);
  return incoming.map((line) => {
    const previous = existing.get(line.id);
    return previous ? { ...previous, ...line } : { ...line };
  });
}

export function listReceiptsForHousehold(
  householdId: string,
  year: number,
  week: number,
): ReceiptView[] {
  migrate();
  if (typeof householdId !== 'string' || !householdId.trim()) return [];
  if (!getHousehold(householdId)) return [];
  if (!isValidIsoWeek(year, week)) return [];
  return withHousehold(householdId)
    .receipts.listByWeek(year, week)
    .map(receiptView);
}

export async function saveReceiptBound(
  householdId: string,
  input: SaveReceiptInput,
): Promise<ReceiptMutationResult> {
  migrate();
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return fail('form', 'Bonen kunne ikke læses.');
  }
  if (hasClientHousehold(input)) {
    return fail('household', HOUSEHOLD_NOT_FOUND);
  }
  if (
    typeof householdId !== 'string' ||
    !householdId.trim() ||
    !getHousehold(householdId)
  ) {
    return fail('household', HOUSEHOLD_NOT_FOUND);
  }
  if (!isValidIsoWeek(input.year, input.week)) {
    return fail('week', WEEK_INVALID);
  }

  const validated = validateReceiptInput(input);
  if (!validated.ok) return { ok: false, fieldErrors: validated.fieldErrors };

  const requestedId =
    typeof input.id === 'string' && input.id.trim() ? input.id.trim() : '';
  let failure: ReceiptMutationResult | null = null;
  let savedId = '';

  try {
    const scope = withHousehold(householdId);
    getDb()
      .$client.transaction(() => {
        if (requestedId) {
          const existing = scope.receipts.getById(requestedId);
          if (!existing) {
            failure = fail('receipt', RECEIPT_NOT_FOUND);
            return;
          }
          if (
            existing.year !== input.year ||
            existing.week_number !== input.week
          ) {
            failure = fail('week', 'Bonen hører til en anden uge.');
            return;
          }
          const mergedLines = mergeLineExtras(existing.lines_json, validated.lines);
          const updated = scope.receipts.update(existing.id, {
            total_ore: validated.totalOre,
            lines_json: JSON.stringify(mergedLines),
          });
          savedId = updated.id;
          return;
        }
        const created = scope.receipts.create({
          year: input.year,
          week_number: input.week,
          total_ore: validated.totalOre,
          lines_json: JSON.stringify(validated.lines),
          payload: '{}',
        });
        savedId = created.id;
      })
      .immediate();
  } catch (err) {
    if (err instanceof OwnershipError) {
      return fail('receipt', RECEIPT_NOT_FOUND);
    }
    throw err;
  }

  if (failure) return failure;
  if (!savedId) return fail('form', 'Bonen kunne ikke gemmes. Prøv igen.');

  const receipts = listReceiptsForHousehold(householdId, input.year, input.week);
  return { ok: true, savedId, receipts };
}
