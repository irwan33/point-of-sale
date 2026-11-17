import type { ModifierEffectMode } from '../constants/stock';

export interface RecipeComponent {
  ingredientId: string;
  quantity: number;
}

export interface ModifierEffectValue {
  mode: ModifierEffectMode;
  ingredientId: string;
  quantity: number;
  replacesIngredientId?: string;
}

export interface IngredientStock {
  ingredientId: string;
  available: number;
}

export interface LimitingIngredient {
  ingredientId: string;
  capacity: number;
  requiredPerUnit: number;
}

export type IngredientNeeds = Record<string, number>;
