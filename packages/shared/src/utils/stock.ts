import type {
  IngredientNeeds,
  LimitingIngredient,
  ModifierEffectValue,
  RecipeComponent,
} from '../types/stock';

function addNeed(needs: Map<string, number>, ingredientId: string, quantity: number): void {
  needs.set(ingredientId, (needs.get(ingredientId) ?? 0) + quantity);
}

export function computeIngredientNeeds(
  recipe: readonly RecipeComponent[],
  effects: readonly ModifierEffectValue[] = [],
): IngredientNeeds {
  const needs = new Map<string, number>();

  for (const component of recipe) {
    addNeed(needs, component.ingredientId, component.quantity);
  }

  for (const effect of effects) {
    if (effect.mode === 'REPLACE') {
      const sourceId = effect.replacesIngredientId;
      if (!sourceId) {
        continue;
      }

      const replacedQuantity = needs.get(sourceId) ?? 0;
      if (replacedQuantity <= 0) {
        continue;
      }

      needs.delete(sourceId);
      addNeed(needs, effect.ingredientId, replacedQuantity * effect.quantity);
      continue;
    }

    addNeed(needs, effect.ingredientId, effect.quantity);
  }

  return Object.fromEntries(needs);
}

export function multiplyNeeds(needs: IngredientNeeds, multiplier: number): IngredientNeeds {
  return Object.fromEntries(
    Object.entries(needs).map(([ingredientId, quantity]) => [ingredientId, quantity * multiplier]),
  );
}

export function mergeNeeds(target: IngredientNeeds, addition: IngredientNeeds): IngredientNeeds {
  const merged = new Map<string, number>(Object.entries(target));

  for (const [ingredientId, quantity] of Object.entries(addition)) {
    addNeed(merged, ingredientId, quantity);
  }

  return Object.fromEntries(merged);
}

export function computeCapacity(
  needs: IngredientNeeds,
  available: Readonly<Record<string, number>>,
): number {
  const entries = Object.entries(needs).filter(([, quantity]) => quantity > 0);

  if (entries.length === 0) {
    return Number.POSITIVE_INFINITY;
  }

  return Math.max(
    0,
    Math.min(
      ...entries.map(([ingredientId, requiredPerUnit]) =>
        Math.floor((available[ingredientId] ?? 0) / requiredPerUnit),
      ),
    ),
  );
}

export function findLimitingIngredient(
  needs: IngredientNeeds,
  available: Readonly<Record<string, number>>,
): LimitingIngredient | null {
  let limiting: LimitingIngredient | null = null;

  for (const [ingredientId, requiredPerUnit] of Object.entries(needs)) {
    if (requiredPerUnit <= 0) {
      continue;
    }

    const capacity = Math.floor((available[ingredientId] ?? 0) / requiredPerUnit);
    if (!limiting || capacity < limiting.capacity) {
      limiting = { ingredientId, capacity, requiredPerUnit };
    }
  }

  return limiting;
}

export function computeHpp(
  needs: IngredientNeeds,
  costPerUnit: Readonly<Record<string, number>>,
): number {
  return Object.entries(needs).reduce(
    (total, [ingredientId, quantity]) => total + quantity * (costPerUnit[ingredientId] ?? 0),
    0,
  );
}

export function availableStock(currentStock: number, reservedStock: number): number {
  return Math.max(0, currentStock - reservedStock);
}

export function ingredientStatus(available: number, minimum: number): 'SAFE' | 'LOW' | 'OUT' {
  if (available <= 0) {
    return 'OUT';
  }

  if (available <= minimum) {
    return 'LOW';
  }

  return 'SAFE';
}
