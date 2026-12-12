// Shopping basket and receipt reconciliation: pure functions ported verbatim
// from the inline script in design/reference/shopping.html (lines 112-318).
// No DOM, no storage — the client island owns state and calls these.

import { ITEMS, STORES, round2, type Item, type StoreKey, type StringRecord } from './gaffel-data';
import { fmt, type ShopExtra } from './gaffel-state';

export type ShopItem = Item | ShopExtra;

export interface BonDiscount {
  list: number;
  label: string;
  amount: number;
}

export interface BonLine {
  name: string;
  price: number;
  to: 'plan' | 'misc';
  disc: BonDiscount | null;
}

export interface BonPaint {
  plan: number;
  misc: number;
  sum: number;
  pct: number;
  miscPct: number;
  gross: number;
  disc: number;
  discN: number;
  planFlex: string;
  miscFlex: string;
  ariaLabel: string;
  summary: string;
}

export interface ShopGroup {
  key: string;
  title: string;
  items: ShopItem[];
  pantryNames?: string[];
}

/* Cheaper store wins; a tie stays with Lidl, as in the prototype's storeOf. */
export function storeOfPrice(lidl: number, rema: number): 'lidl' | 'rema' {
  return rema < lidl ? 'rema' : 'lidl';
}

function storeOfItem(it: ShopItem): string {
  if (it.custom) {
    const at = (it as ShopExtra).at;
    return at || 'lidl';
  }
  const item = it as Item;
  return storeOfPrice(item.lidl, item.rema);
}

/* Groups for the basket: by department, or by store when kombi is chosen.
   The pantry rides along as a last group when names are passed. */
export function groupsFor(
  store: StoreKey,
  items: ShopItem[],
  depts: StringRecord,
  pantry: string[] = [],
): ShopGroup[] {
  let groups: ShopGroup[];
  if (store === 'kombi') {
    groups = (['lidl', 'rema'] as const).map((k) => ({
      key: k,
      title: STORES[k].full,
      items: items.filter((it) => storeOfItem(it) === k),
    }));
  } else {
    groups = Object.keys(depts).map((k) => ({
      key: k,
      title: depts[k],
      items: items.filter((it) => it.dept === k),
    }));
  }
  if (pantry.length) {
    groups.push({ key: 'pantry', title: 'Har hjemme', items: [], pantryNames: pantry.slice() });
  }
  return groups;
}

/* ───────── Example receipt (the prototype's LINES, built from ITEMS) ───────── */

export const DISCOUNTS: Record<string, BonDiscount> = {
  bryst: { list: 34.95, label: 'Lidl Plus', amount: 5.0 },
  bacon: { list: 13.95, label: 'Avisrabat', amount: 2.0 },
};

export const planIds: string[] = [
  'kartofler',
  'porrer',
  'mango',
  'kylling',
  'bryst',
  'salsiccia',
  'bacon',
  'floede',
  'grana',
];

export function exampleLines(): BonLine[] {
  const plan: BonLine[] = planIds.map((id) => {
    const it = ITEMS.filter((x) => x.id === id)[0];
    return { name: it.name, price: it.lidl, to: 'plan', disc: DISCOUNTS[id] || null };
  });
  return plan.concat([
    { name: 'Kaffe, formalet', price: 34.95, to: 'misc', disc: null },
    {
      name: 'Opvasketabs',
      price: 19.95,
      to: 'misc',
      disc: { list: 24.95, label: 'Lidl Plus', amount: 5.0 },
    },
    { name: 'Havregryn', price: 7.95, to: 'misc', disc: null },
    { name: 'Bananer', price: 4.75, to: 'misc', disc: null },
    { name: 'Bærepose', price: 2.95, to: 'misc', disc: null },
  ]);
}

/* paintBon from the prototype: plan/misc sums, percentages, flex shares,
   the arithmetic line and the split-bar label. */
export function bonPaint(lines: BonLine[]): BonPaint {
  let plan = 0;
  let misc = 0;
  lines.forEach((l) => {
    if (l.to === 'plan') plan += l.price;
    else misc += l.price;
  });
  plan = round2(plan);
  misc = round2(misc);
  const sum = round2(plan + misc);
  const pct = sum ? Math.round((plan / sum) * 100) : 0;
  let gross = 0;
  let disc = 0;
  let discN = 0;
  lines.forEach((l) => {
    gross += l.disc ? l.disc.list : l.price;
    if (l.disc) {
      disc += l.disc.amount;
      discN++;
    }
  });
  gross = round2(gross);
  disc = round2(disc);
  return {
    plan,
    misc,
    sum,
    pct,
    miscPct: sum ? 100 - pct : 0,
    gross,
    disc,
    discN,
    planFlex: plan + ' 1 0',
    miscFlex: misc + ' 1 0',
    ariaLabel: 'Madplan ' + fmt(plan) + ' kr, diverse ' + fmt(misc) + ' kr',
    summary:
      'Varer ' + fmt(gross) + ' kr − rabatter ' + fmt(disc) + ' kr (' + discN + ' linjer) = ' + fmt(sum) + ' kr',
  };
}

/* The prototype's total parsing: Danish thousands dots stripped, comma to dot. */
export function parseTotal(raw: string): number {
  return parseFloat(raw.replace(/\./g, '').replace(',', '.'));
}

/* Reconciliation chip: validated within half an øre, otherwise the deviation. */
export function chipFor(bonTotal: number, sum: number): { tone: 'sage' | 'clay'; text: string } {
  const off = round2(bonTotal - sum);
  if (Math.abs(off) < 0.005) return { tone: 'sage', text: 'Sum valideret · ' + fmt(sum) + ' kr' };
  return { tone: 'clay', text: 'Afvigelse ' + fmt(Math.abs(off)) + ' kr' };
}
