// Setup server action (#23): validates the /setup form and stores the
// household server-side via lib/db (the only DB entry point). No API keys
// are accepted or stored here, and allergen choices are saved as household
// preferences only — never presented as a safety guarantee.

'use server';

import { randomUUID } from 'node:crypto';
import {
  OwnershipError,
  createHousehold,
  ensureHousehold,
  getHousehold,
  migrate,
  withHousehold,
  type Household,
  type SetupRecord,
  type UpdateSetup,
} from '../../lib/db';
import { isValidPostnummer } from '../../lib/gaffel-weekflow';

/* Fixed allergen categories offered in the setup UI (components/setup-view.tsx
   keeps the same list for rendering; validation canonicalises case). */
const ALLERGEN_CATEGORIES = [
  'Mælk',
  'Æg',
  'Gluten',
  'Nødder',
  'Jordnødder',
  'Fisk',
  'Skaldyr',
  'Soja',
] as const;

const ALLERGEN_BY_LOWER = new Map(ALLERGEN_CATEGORIES.map((c) => [c.toLowerCase(), c]));

export interface SetupInput {
  householdId?: string;
  householdName?: string;
  adults?: number;
  kids?: number;
  kidName?: string;
  filters?: string[];
  /* Canonical field name is `zip` (DB column / Setup); `postnummer` is
     accepted as an alias because the UI and field errors use that word. */
  zip?: string;
  postnummer?: string;
  shops?: string[];
  protein?: string;
  avoid?: string[];
  allergens?: string[];
}

export type SetupFieldKey =
  | 'adults'
  | 'kids'
  | 'kidName'
  | 'postnummer'
  | 'shops'
  | 'allergens'
  | 'filters'
  | 'avoid'
  | 'protein'
  | 'household'
  | 'form';

export type SetupFieldErrors = Partial<Record<SetupFieldKey, string>>;

/* Setup row as it may leave the server: household_id is stripped (lib/db
   README rule 6) so ownership internals never reach the client. */
export type SavedSetup = Omit<SetupRecord, 'household_id'>;

export interface SavedHousehold extends Household {
  setup: SavedSetup;
}

export type SaveSetupResult =
  | { ok: true; household: SavedHousehold; setup: SavedSetup }
  | { ok: false; fieldErrors: SetupFieldErrors };

function cleanStringList(value: unknown): string[] | null {
  if (value == null) return [];
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    const trimmed = item.trim();
    if (trimmed && !out.includes(trimmed)) out.push(trimmed);
  }
  return out;
}

function inRange(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

export async function saveSetup(input: SetupInput): Promise<SaveSetupResult> {
  const fieldErrors: SetupFieldErrors = {};

  if (!input || typeof input !== 'object') {
    return { ok: false, fieldErrors: { form: 'Opsætningen kunne ikke gemmes. Prøv igen.' } };
  }

  const adults = input.adults;
  if (!inRange(adults, 1, 6)) {
    fieldErrors.adults = 'Vælg mellem 1 og 6 voksne.';
  }

  const kids = input.kids;
  if (!inRange(kids, 0, 6)) {
    fieldErrors.kids = 'Vælg mellem 0 og 6 børn.';
  }

  const postnummerRaw =
    typeof input.postnummer === 'string' ? input.postnummer : typeof input.zip === 'string' ? input.zip : '';
  const postnummer = postnummerRaw.trim();
  if (!isValidPostnummer(postnummer)) {
    fieldErrors.postnummer = 'Et dansk postnummer har fire cifre, fx 8600.';
  }

  const shops = cleanStringList(input.shops);
  if (shops === null || shops.length === 0) {
    fieldErrors.shops = 'Vælg mindst én butik.';
  }

  const allergensRaw = cleanStringList(input.allergens);
  const allergens: string[] = [];
  if (allergensRaw === null) {
    fieldErrors.allergens = 'Vælg allergener blandt de faste kategorier.';
  } else {
    for (const value of allergensRaw) {
      const hit = ALLERGEN_BY_LOWER.get(value.toLowerCase());
      if (!hit) {
        fieldErrors.allergens = 'Vælg allergener blandt de faste kategorier.';
        break;
      }
      if (!allergens.includes(hit)) allergens.push(hit);
    }
  }

  const filters = cleanStringList(input.filters);
  if (filters === null) fieldErrors.filters = 'Vælg børnefiltre blandt mulighederne.';

  const avoid = cleanStringList(input.avoid);
  if (avoid === null) fieldErrors.avoid = 'Vælg, hvad forslagene skal undgå.';

  let protein = 'ingen præference';
  if (input.protein != null && typeof input.protein !== 'string') {
    fieldErrors.protein = 'Vælg en proteinpræference.';
  } else if (typeof input.protein === 'string' && input.protein.trim()) {
    protein = input.protein.trim();
  }

  let kidName = '';
  if (input.kidName != null && typeof input.kidName !== 'string') {
    fieldErrors.kidName = 'Skriv barnets navn som tekst.';
  } else if (typeof input.kidName === 'string') {
    kidName = input.kidName.trim();
  }

  /* Validate everything before touching the database: an invalid submit
     writes nothing — no household row, no setup row. */
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  const data: UpdateSetup = {
    adults: adults as number,
    kids: kids as number,
    kid_name: kidName,
    filters: JSON.stringify(kids === 0 ? [] : (filters as string[])),
    zip: postnummer,
    shops: JSON.stringify(shops as string[]),
    ai: '',
    week_stores: null,
    protein,
    avoid: JSON.stringify(avoid as string[]),
    allergens: JSON.stringify(allergens),
  };

  try {
    migrate();

    const wantedId = typeof input.householdId === 'string' ? input.householdId.trim() : '';
    const wantedName = typeof input.householdName === 'string' ? input.householdName.trim() : '';

    let household: Household;
    if (wantedId) {
      const found = getHousehold(wantedId);
      if (!found) {
        return { ok: false, fieldErrors: { household: 'Husstanden blev ikke fundet.' } };
      }
      household = found;
    } else if (wantedName) {
      household = ensureHousehold(wantedName);
    } else {
      /* Neutral generated name for unnamed households: createHousehold()
         rejects empty names by contract, so the action supplies this
         neutral default itself — never a demo or person name. */
      household = createHousehold(`Husstand ${randomUUID().slice(0, 8)}`);
    }

    const saved = withHousehold(household.id).setups.upsert(data);
    const { household_id: _stripped, ...setup } = saved;

    return { ok: true, household: { ...household, setup }, setup };
  } catch (err) {
    if (err instanceof OwnershipError) {
      /* Map ownership failures to a generic message: no household ids,
         error text or ownership details are serialized to the client. */
      return { ok: false, fieldErrors: { form: 'Husstanden kunne ikke åbnes. Prøv igen.' } };
    }
    throw err;
  }
}
