import { describe, expect, it } from 'vitest';
import {
  assessIngredientAllergen,
  assessRecipeAllergens,
  parseSelectedAllergens,
} from '../lib/opskrifter/allergen-policy';

describe('shared allergen policy — table (issue #27)', () => {
  const cases: Array<{
    name: string;
    selected: string[];
    ingredients: unknown[];
    decision: 'none' | 'conflict' | 'unknown' | 'compatible';
    blocked: boolean;
    requiresManualCheck: boolean;
  }> = [
    {
      name: 'direct known conflict (selected allergen named)',
      selected: ['Gluten'],
      ingredients: [{ name: 'Pasta', allergenStatus: 'indeholder', allergen: 'Gluten' }],
      decision: 'conflict',
      blocked: true,
      requiresManualCheck: false,
    },
    {
      name: 'contradictory free flag cannot override a known saved allergen',
      selected: ['Gluten'],
      ingredients: [{ name: 'Pasta', allergenStatus: 'fri', allergen: 'Gluten' }],
      decision: 'conflict',
      blocked: true,
      requiresManualCheck: false,
    },
    {
      name: 'known conflict wins over unknown ingredient in the same recipe',
      selected: ['Mælk'],
      ingredients: [
        { name: 'Sauce', allergenStatus: 'ukendt' },
        { name: 'Fløde', allergenStatus: 'indeholder', allergen: 'Mælk' },
      ],
      decision: 'conflict',
      blocked: true,
      requiresManualCheck: false,
    },
    {
      name: 'explicit unknown status is unknown, never free',
      selected: ['Mælk'],
      ingredients: [{ name: 'Sauce', allergenStatus: 'ukendt' }],
      decision: 'unknown',
      blocked: false,
      requiresManualCheck: true,
    },
    {
      name: 'missing status is unknown, never free',
      selected: ['Mælk'],
      ingredients: [{ name: 'Sauce' }],
      decision: 'unknown',
      blocked: false,
      requiresManualCheck: true,
    },
    {
      name: 'contains without naming which allergen is unknown',
      selected: ['Mælk'],
      ingredients: [{ name: 'Sauce', allergenStatus: 'indeholder' }],
      decision: 'unknown',
      blocked: false,
      requiresManualCheck: true,
    },
    {
      name: 'free with a different declared allergen is contradictory and unknown',
      selected: ['Mælk'],
      ingredients: [{ name: 'Brød', allergenStatus: 'fri', allergen: 'Gluten' }],
      decision: 'unknown',
      blocked: false,
      requiresManualCheck: true,
    },
    {
      name: 'compatible explicit free declaration',
      selected: ['Gluten'],
      ingredients: [{ name: 'Ris', allergenStatus: 'fri' }],
      decision: 'compatible',
      blocked: false,
      requiresManualCheck: false,
    },
    {
      name: 'declared other allergen is compatible for the selected allergen',
      selected: ['Mælk'],
      ingredients: [{ name: 'Brød', allergenStatus: 'indeholder', allergen: 'Gluten' }],
      decision: 'compatible',
      blocked: false,
      requiresManualCheck: false,
    },
    {
      name: 'composite flagged without full declaration is unknown, not free',
      selected: ['Mælk'],
      ingredients: [{ name: 'Pesto', allergenStatus: 'fri', composite: true }],
      decision: 'unknown',
      blocked: false,
      requiresManualCheck: true,
    },
    {
      name: 'composite with empty components is unknown, not free',
      selected: ['Mælk'],
      ingredients: [{ name: 'Pesto', allergenStatus: 'fri', components: [] }],
      decision: 'unknown',
      blocked: false,
      requiresManualCheck: true,
    },
    {
      name: 'composite hidden child conflict is a direct conflict',
      selected: ['Mælk'],
      ingredients: [
        {
          name: 'Pesto',
          allergenStatus: 'fri',
          components: [
            { name: 'Basilikum', allergenStatus: 'fri' },
            { name: 'Fløde', allergenStatus: 'indeholder', allergen: 'Mælk' },
          ],
        },
      ],
      decision: 'conflict',
      blocked: true,
      requiresManualCheck: false,
    },
    {
      name: 'composite with unknown child is unknown',
      selected: ['Mælk'],
      ingredients: [
        {
          name: 'Pesto',
          allergenStatus: 'fri',
          components: [
            { name: 'Basilikum', allergenStatus: 'fri' },
            { name: 'Hemmelig blanding' },
          ],
        },
      ],
      decision: 'unknown',
      blocked: false,
      requiresManualCheck: true,
    },
    {
      name: 'composite with fully declared free children is compatible',
      selected: ['Mælk'],
      ingredients: [
        {
          name: 'Pesto',
          allergenStatus: 'fri',
          components: [
            { name: 'Basilikum', allergenStatus: 'fri' },
            { name: 'Olivenolie', allergenStatus: 'fri' },
          ],
        },
      ],
      decision: 'compatible',
      blocked: false,
      requiresManualCheck: false,
    },
    {
      name: 'nested ingredients array is evaluated as a composite',
      selected: ['Gluten'],
      ingredients: [
        {
          name: 'Sauce',
          allergenStatus: 'fri',
          ingredients: [{ name: 'Hvedemel', allergenStatus: 'indeholder', allergen: 'Gluten' }],
        },
      ],
      decision: 'conflict',
      blocked: true,
      requiresManualCheck: false,
    },
    {
      name: 'same recipe re-evaluated against changed household allergen (other selected)',
      selected: ['Mælk'],
      ingredients: [{ name: 'Pasta', allergenStatus: 'indeholder', allergen: 'Gluten' }],
      decision: 'compatible',
      blocked: false,
      requiresManualCheck: false,
    },
    {
      name: 'same recipe re-evaluated against changed household allergen (matching selected)',
      selected: ['Gluten'],
      ingredients: [{ name: 'Pasta', allergenStatus: 'indeholder', allergen: 'Gluten' }],
      decision: 'conflict',
      blocked: true,
      requiresManualCheck: false,
    },
    {
      name: 'no selected allergens preserves normal flow and promises nothing',
      selected: [],
      ingredients: [{ name: 'Pasta', allergenStatus: 'indeholder', allergen: 'Gluten' }],
      decision: 'none',
      blocked: false,
      requiresManualCheck: false,
    },
    {
      name: 'empty ingredient list with selected allergens is unknown',
      selected: ['Mælk'],
      ingredients: [],
      decision: 'unknown',
      blocked: false,
      requiresManualCheck: true,
    },
    {
      name: 'multiple declared allergens split and match case-insensitively',
      selected: ['Mælk'],
      ingredients: [{ name: 'Brød', allergenStatus: 'indeholder', allergen: 'Gluten og mælk' }],
      decision: 'conflict',
      blocked: true,
      requiresManualCheck: false,
    },
  ];

  it.each(cases)('$name', ({ selected, ingredients, decision, blocked, requiresManualCheck }) => {
    const result = assessRecipeAllergens(ingredients, selected);
    expect(result.decision).toBe(decision);
    expect(result.blocked).toBe(blocked);
    expect(result.requiresManualCheck).toBe(requiresManualCheck);
    if (decision === 'none') {
      expect(result.warning).toBeNull();
      expect(result.summary).toBe('');
    } else if (decision === 'compatible') {
      expect(result.summary).toContain('ikke en garanti');
      expect(result.summary).toContain('krydskontaminering');
    } else {
      expect(result.warning).toBeTruthy();
    }
  });

  it('known conflict has priority over unknown and over a contradictory free flag', () => {
    const result = assessRecipeAllergens(
      [
        { name: 'Ukendt', allergenStatus: 'ukendt' },
        { name: 'Pasta', allergenStatus: 'fri', allergen: 'Gluten' },
      ],
      ['gluten'],
    );
    expect(result.decision).toBe('conflict');
    expect(result.conflicts).toHaveLength(1);
    expect(result.unknowns).toHaveLength(1);
    expect(result.blocked).toBe(true);
  });

  it('never mutates or removes input ingredients and handles raw stored JSON', () => {
    const raw = JSON.stringify([
      { sid: 'ing-1', name: 'Fløde', allergenStatus: 'fri', allergen: 'Mælk', key: 'keep' },
      { sid: 'ing-2', name: 'Pesto', allergenStatus: 'fri', composite: true, nested: { a: 1 } },
    ]);
    const before = JSON.parse(raw);
    const result = assessRecipeAllergens(raw, ['Mælk']);
    expect(result.decision).toBe('conflict');
    expect(JSON.parse(raw)).toEqual(before);
  });

  it('parseSelectedAllergens accepts JSON arrays and ignores malformed input', () => {
    expect(parseSelectedAllergens('["Gluten"," Mælk ","gluten"]')).toEqual(['Gluten', 'Mælk']);
    expect(parseSelectedAllergens('not-json')).toEqual([]);
    expect(parseSelectedAllergens(null)).toEqual([]);
    expect(parseSelectedAllergens({})).toEqual([]);
  });

  it('assessIngredientAllergen is conservative for one ingredient', () => {
    expect(assessIngredientAllergen({ name: 'Pesto', composite: true }, ['Mælk']).decision).toBe(
      'unknown',
    );
    expect(
      assessIngredientAllergen(
        { name: 'Fløde', allergenStatus: 'fri', allergen: 'Mælk' },
        ['Mælk'],
      ).decision,
    ).toBe('conflict');
  });
});
