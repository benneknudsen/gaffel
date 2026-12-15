// Shared, conservative allergen policy (issue #27). Pure and client-safe:
// no database or Node imports, so both server actions/store and the recipe
// editor can run the exact same decision. It relies on structured ingredient
// status and declared allergens only — never on a name filter — and never
// removes or rewrites ingredients. A direct known conflict always wins over
// a contradictory free flag or an unknown ingredient; undeclared composite
// ingredients are unknown, never free. With no selected allergens nothing
// is blocked and no safety is promised.

export type AllergenStatus = 'indeholder' | 'fri' | 'ukendt';

export const ALLERGEN_STATUSES: readonly AllergenStatus[] = ['indeholder', 'fri', 'ukendt'];

export type AllergenDecision = 'none' | 'conflict' | 'unknown' | 'compatible';

export interface AllergenFinding {
  name: string;
  decision: 'conflict' | 'unknown' | 'compatible';
  reason: string;
  allergens: string[];
}

export interface AllergenAssessment {
  decision: AllergenDecision;
  selectedAllergens: string[];
  conflicts: AllergenFinding[];
  unknowns: AllergenFinding[];
  compatible: AllergenFinding[];
  blocked: boolean;
  requiresManualCheck: boolean;
  warning: string | null;
  summary: string;
}

/* Explicit allergen categories offered by /setup. Kept here so the policy
   and UI share display names without importing the DB-backed mapping. */
export const ALLERGEN_CATEGORIES = [
  'Mælk',
  'Æg',
  'Gluten',
  'Nødder',
  'Jordnødder',
  'Fisk',
  'Skaldyr',
  'Soja',
] as const;

type Rec = Record<string, unknown>;

function asRecord(value: unknown): Rec {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Rec)
    : {};
}

export function normalizeAllergenStatus(value: unknown): AllergenStatus {
  return value === 'indeholder' || value === 'fri' || value === 'ukendt' ? value : 'ukendt';
}

function hasOwn(obj: Rec, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function statusValueOf(ing: Rec): unknown {
  if (hasOwn(ing, 'allergenStatus')) return ing.allergenStatus;
  if (hasOwn(ing, 'allergen_status')) return ing.allergen_status;
  if (hasOwn(ing, 'status')) return ing.status;
  return undefined;
}

function normalizeAllergenKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function parseSelectedAllergens(raw: unknown): string[] {
  let values: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      const parsed: unknown = JSON.parse(trimmed);
      values = parsed;
    } catch {
      return [];
    }
  }
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const display = value.trim();
    if (!display) continue;
    const key = normalizeAllergenKey(display);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(display);
  }
  return out;
}

function selectedAllergenKeys(selected: readonly string[]): Map<string, string> {
  const keys = new Map<string, string>();
  for (const allergen of selected) keys.set(normalizeAllergenKey(allergen), allergen);
  return keys;
}

export function parseStoredIngredients(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function splitDeclaredStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 4) return;
  if (typeof value === 'string') {
    for (const part of value.split(/[,;/]|\s+og\s+/i)) {
      const trimmed = part.trim();
      if (trimmed) out.push(trimmed);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) splitDeclaredStrings(item, out, depth + 1);
  }
}

const DECLARED_KEYS = [
  'allergen',
  'allergens',
  'allergenNames',
  'declaredAllergens',
  'containsAllergens',
  'contains',
] as const;

function declaredAllergensOf(rec: Rec): string[] {
  const out: string[] = [];
  for (const key of DECLARED_KEYS) {
    if (hasOwn(rec, key)) splitDeclaredStrings(rec[key], out);
  }
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of out) {
    const key = normalizeAllergenKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(item.trim());
  }
  return unique;
}

const COMPONENT_KEYS = [
  'components',
  'parts',
  'subIngredients',
  'subingredients',
  'ingredients',
  'containsIngredients',
  'composition',
] as const;

const COMPOSITE_FLAG_KEYS = [
  'composite',
  'isComposite',
  'compound',
  'isCompound',
  'mixed',
] as const;

function componentValueOf(rec: Rec): { present: boolean; value: unknown; field: string } {
  for (const key of COMPONENT_KEYS) {
    if (hasOwn(rec, key) && rec[key] !== undefined && rec[key] !== null) {
      return { present: true, value: rec[key], field: key };
    }
  }
  return { present: false, value: undefined, field: '' };
}

function isCompositeFlagged(rec: Rec): boolean {
  for (const key of COMPOSITE_FLAG_KEYS) {
    const value = rec[key];
    if (value === true) return true;
    if (typeof value === 'string' && /^(true|ja|yes|1|komposit|sammensat)$/i.test(value.trim())) {
      return true;
    }
  }
  return false;
}

function declaredMatchesSelected(
  declared: readonly string[],
  selectedKeys: ReadonlyMap<string, string>,
): string[] {
  const hits: string[] = [];
  for (const token of declared) {
    const key = normalizeAllergenKey(token);
    const selectedDisplay = selectedKeys.get(key);
    if (selectedDisplay && !hits.includes(selectedDisplay)) hits.push(selectedDisplay);
  }
  return hits;
}

function evaluateOwnDeclaration(
  rec: Rec,
  selectedKeys: ReadonlyMap<string, string>,
): AllergenFinding {
  const name = typeof rec.name === 'string' ? rec.name.trim() : '';
  const declared = declaredAllergensOf(rec);
  const hits = declaredMatchesSelected(declared, selectedKeys);
  if (hits.length > 0) {
    return {
      name,
      decision: 'conflict',
      reason: 'declared-conflict',
      allergens: hits,
    };
  }
  const status = normalizeAllergenStatus(statusValueOf(rec));
  if (status === 'fri') {
    if (declared.length > 0) {
      return {
        name,
        decision: 'unknown',
        reason: 'contradictory-free',
        allergens: declared,
      };
    }
    return { name, decision: 'compatible', reason: 'declared-free', allergens: [] };
  }
  if (status === 'indeholder') {
    if (declared.length === 0) {
      return { name, decision: 'unknown', reason: 'unspecified-allergen', allergens: [] };
    }
    return { name, decision: 'compatible', reason: 'declared-other-allergen', allergens: declared };
  }
  return { name, decision: 'unknown', reason: 'unknown-status', allergens: declared };
}

function worstDecision(
  findings: readonly AllergenFinding[],
): 'conflict' | 'unknown' | 'compatible' {
  if (findings.some((f) => f.decision === 'conflict')) return 'conflict';
  if (findings.some((f) => f.decision === 'unknown')) return 'unknown';
  return 'compatible';
}

function evaluateIngredientNode(
  value: unknown,
  selectedKeys: ReadonlyMap<string, string>,
  depth: number,
  fallbackName: string,
): AllergenFinding {
  if (depth > 8) {
    return { name: fallbackName, decision: 'unknown', reason: 'nested-too-deep', allergens: [] };
  }
  const rec = asRecord(value);
  const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : fallbackName;
  const own = evaluateOwnDeclaration(rec, selectedKeys);
  const ownWithName = { ...own, name };
  const components = componentValueOf(rec);
  const flaggedComposite = isCompositeFlagged(rec);

  if (!components.present && !flaggedComposite) return ownWithName;

  let children: unknown[] = [];
  if (components.present) {
    const raw = components.value;
    if (Array.isArray(raw)) {
      children = raw;
    } else if (raw && typeof raw === 'object') {
      children = Object.values(raw as Rec);
    }
  }
  const componentsComplete = children.length > 0;
  const childFindings = children.map((child, index) =>
    evaluateIngredientNode(child, selectedKeys, depth + 1, `${name || 'ingrediens'} · del ${index + 1}`),
  );

  /* A direct known conflict on either the parent or any declared component
     trumps every unknown/incomplete declaration. */
  const combined = [...childFindings, ownWithName];
  if (combined.some((f) => f.decision === 'conflict')) {
    const conflictFindings = combined.filter((f) => f.decision === 'conflict');
    const allergens = [
      ...new Set(conflictFindings.flatMap((f) => f.allergens)),
    ];
    return {
      name,
      decision: 'conflict',
      reason: components.present ? 'composite-conflict' : 'declared-conflict',
      allergens,
    };
  }

  if (!componentsComplete) {
    return {
      name,
      decision: 'unknown',
      reason: components.present ? 'composite-incomplete' : 'composite-undeclared',
      allergens: [],
    };
  }

  /* With full component declarations, the parent's own structured status
     must not silently upgrade an unknown; explicit unknown/invalid or an
     unspecified 'indeholder' keeps the whole composite unknown. */
  const rawStatus = statusValueOf(rec);
  const explicitStatus = rawStatus !== undefined && rawStatus !== null && rawStatus !== '';
  if (ownWithName.decision === 'unknown' && (explicitStatus || !hasOwn(rec, 'allergenStatus'))) {
    /* Missing status on a fully declared composite is fine; an explicit
       non-free status still keeps it unknown. */
    const status = normalizeAllergenStatus(rawStatus);
    if (
      (explicitStatus && status !== 'fri' && status !== 'indeholder') ||
      (status === 'indeholder' && ownWithName.reason === 'unspecified-allergen') ||
      ownWithName.reason === 'contradictory-free'
    ) {
      return { name, decision: 'unknown', reason: ownWithName.reason, allergens: ownWithName.allergens };
    }
  }
  const worst = worstDecision(childFindings);
  if (worst === 'unknown') {
    return { name, decision: 'unknown', reason: 'composite-unknown', allergens: [] };
  }
  return { name, decision: 'compatible', reason: 'composite-compatible', allergens: [] };
}

function uniqueNames(findings: readonly AllergenFinding[]): string[] {
  const out: string[] = [];
  for (const f of findings) {
    const name = f.name || 'uden navn';
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

function listDa(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} og ${items[items.length - 1]}`;
}

export function assessRecipeAllergens(
  ingredients: unknown,
  selectedAllergens: unknown,
): AllergenAssessment {
  const list =
    ingredients && typeof ingredients === 'object' && !Array.isArray(ingredients)
      ? parseStoredIngredients((ingredients as Rec).ingredients ?? (ingredients as Rec).ingredients_json)
      : parseStoredIngredients(ingredients);
  const selected = parseSelectedAllergens(selectedAllergens);
  const selectedKeys = selectedAllergenKeys(selected);

  if (selectedKeys.size === 0) {
    return {
      decision: 'none',
      selectedAllergens: [],
      conflicts: [],
      unknowns: [],
      compatible: [],
      blocked: false,
      requiresManualCheck: false,
      warning: null,
      summary: '',
    };
  }

  const findings = list.map((entry, index) =>
    evaluateIngredientNode(entry, selectedKeys, 0, `ingrediens ${index + 1}`),
  );
  const conflicts = findings.filter((f) => f.decision === 'conflict');
  const unknowns = findings.filter((f) => f.decision === 'unknown');
  const compatible = findings.filter((f) => f.decision === 'compatible');

  if (conflicts.length > 0) {
    const allergens = [...new Set(conflicts.flatMap((f) => f.allergens))];
    const names = uniqueNames(conflicts);
    const allergenText = allergens.length ? listDa(allergens) : listDa(selected);
    return {
      decision: 'conflict',
      selectedAllergens: selected,
      conflicts,
      unknowns,
      compatible,
      blocked: true,
      requiresManualCheck: false,
      warning:
        `Retten indeholder valgt allergen (${allergenText}) i ${listDa(names)}. ` +
        'Den kan gemmes med advarsel, men kan ikke vælges, byttes ind, låses eller opdateres i indkøbslisten, før du fjerner eller erstatter ingrediensen.',
      summary:
        `Kendt konflikt med husstandens valgte allergen (${allergenText}). ` +
        'Kontrollér varedeklaration og risiko for krydskontaminering.',
    };
  }

  if (unknowns.length > 0 || findings.length === 0) {
    const names = unknowns.length ? uniqueNames(unknowns) : ['retten'];
    return {
      decision: 'unknown',
      selectedAllergens: selected,
      conflicts: [],
      unknowns: findings.length === 0
        ? [{ name: 'retten', decision: 'unknown', reason: 'no-ingredients', allergens: [] }]
        : unknowns,
      compatible,
      blocked: false,
      requiresManualCheck: true,
      warning:
        `Ukendt eller ufuldstændig allergenstatus for ${listDa(names)}. ` +
        'Retten kan planlægges, men kræver manuel kontrol af ingredienser og varedeklaration, før ugen låses eller indkøbslisten opdateres.',
      summary:
        'Ukendt eller ufuldstændig deklaration — det kan ikke afgøres sikkert ud fra data. ' +
        'Kontrollér varedeklaration og risiko for krydskontaminering.',
    };
  }

  return {
    decision: 'compatible',
    selectedAllergens: selected,
    conflicts: [],
    unknowns: [],
    compatible,
    blocked: false,
    requiresManualCheck: false,
    warning: null,
    summary:
      'Ingen kendt konflikt med husstandens valgte allergener. Det er ikke en garanti — ' +
      'kontrollér altid varedeklaration og risiko for krydskontaminering.',
  };
}

export function assessIngredientAllergen(
  ingredient: unknown,
  selectedAllergens: unknown,
): AllergenFinding {
  const selected = parseSelectedAllergens(selectedAllergens);
  const selectedKeys = selectedAllergenKeys(selected);
  if (selectedKeys.size === 0) {
    return { name: '', decision: 'compatible', reason: 'no-selected-allergens', allergens: [] };
  }
  const rec = asRecord(ingredient);
  const fallback = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : 'ingrediens';
  return evaluateIngredientNode(ingredient, selectedKeys, 0, fallback);
}
