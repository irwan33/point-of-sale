import { describe, expect, it } from 'vitest';

import {
  availableStock,
  computeCapacity,
  computeHpp,
  computeIngredientNeeds,
  findLimitingIngredient,
  ingredientStatus,
  mergeNeeds,
  multiplyNeeds,
} from './stock';

describe('computeIngredientNeeds', () => {
  const recipe = [
    { ingredientId: 'kopi', quantity: 18 },
    { ingredientId: 'susu', quantity: 150 },
    { ingredientId: 'cup', quantity: 1 },
  ];

  it('uses the base recipe when no modifier is selected', () => {
    expect(computeIngredientNeeds(recipe)).toEqual({
      kopi: 18,
      susu: 150,
      cup: 1,
    });
  });

  it('adds extra ingredients for ADD modifiers', () => {
    expect(
      computeIngredientNeeds(recipe, [{ mode: 'ADD', ingredientId: 'kopi', quantity: 18 }]),
    ).toEqual({
      kopi: 36,
      susu: 150,
      cup: 1,
    });
  });

  it('replaces the source ingredient for REPLACE modifiers', () => {
    expect(
      computeIngredientNeeds(recipe, [
        {
          mode: 'REPLACE',
          ingredientId: 'oat',
          quantity: 1,
          replacesIngredientId: 'susu',
        },
      ]),
    ).toEqual({
      kopi: 18,
      cup: 1,
      oat: 150,
    });
  });
});

describe('capacity helpers', () => {
  const needs = { kopi: 18, susu: 150, cup: 1 };
  const available = { kopi: 100, susu: 1_000, cup: 10 };

  it('returns the smallest ingredient capacity', () => {
    expect(computeCapacity(needs, available)).toBe(5);
  });

  it('returns infinity for an untracked recipe', () => {
    expect(computeCapacity({}, available)).toBe(Number.POSITIVE_INFINITY);
  });

  it('finds the limiting ingredient', () => {
    expect(findLimitingIngredient(needs, available)).toEqual({
      ingredientId: 'kopi',
      capacity: 5,
      requiredPerUnit: 18,
    });
  });

  it('merges and multiplies needs', () => {
    expect(multiplyNeeds(needs, 2)).toEqual({ kopi: 36, susu: 300, cup: 2 });
    expect(mergeNeeds({ kopi: 18 }, { kopi: 18, cup: 1 })).toEqual({ kopi: 36, cup: 1 });
  });
});

describe('stock helpers', () => {
  it('computes available stock and status', () => {
    expect(availableStock(10, 3)).toBe(7);
    expect(availableStock(2, 3)).toBe(0);
    expect(ingredientStatus(0, 3)).toBe('OUT');
    expect(ingredientStatus(3, 3)).toBe('LOW');
    expect(ingredientStatus(10, 3)).toBe('SAFE');
  });

  it('computes HPP from ingredient costs', () => {
    expect(computeHpp({ kopi: 18, susu: 150, cup: 1 }, { kopi: 250, susu: 18, cup: 1_400 })).toBe(
      8_600,
    );
  });
});
