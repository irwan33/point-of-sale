import { z } from 'zod';

import {
  INGREDIENT_FILTER_STATUSES,
  STOCK_MOVEMENT_TYPES,
  WASTE_REASONS,
} from '../constants/stock';
import {
  dateSchema,
  moneySchema,
  nonNegativeQuantitySchema,
  optionalBooleanQuerySchema,
  paginationQuerySchema,
  quantitySchema,
  searchQuerySchema,
  uuidSchema,
} from './common';

export const purchaseUnitSchema = z.object({
  name: z.string().trim().min(1, 'Nama satuan wajib diisi').max(20),
  conversionFactor: quantitySchema,
});

export const createIngredientSchema = z.object({
  name: z.string().trim().min(1, 'Nama bahan wajib diisi').max(80),
  baseUnit: z.string().trim().min(1, 'Satuan dasar wajib diisi').max(16),
  costPerBaseUnit: moneySchema.default(0),
  minCostPerBaseUnit: moneySchema.nullable().optional(),
  maxCostPerBaseUnit: moneySchema.nullable().optional(),
  minStock: nonNegativeQuantitySchema.default(0),
  initialStock: nonNegativeQuantitySchema.default(0),
  purchaseUnits: z.array(purchaseUnitSchema).max(20).default([]),
});

export const updateIngredientSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    baseUnit: z.string().trim().min(1).max(16).optional(),
    costPerBaseUnit: moneySchema.optional(),
    minCostPerBaseUnit: moneySchema.nullable().optional(),
    maxCostPerBaseUnit: moneySchema.nullable().optional(),
    minStock: nonNegativeQuantitySchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

export const restockIngredientSchema = z.object({
  quantity: quantitySchema,
  unitId: uuidSchema.optional(),
  unitFactor: quantitySchema.optional(),
  purchasePrice: moneySchema.optional(),
  note: z.string().trim().max(200).default('Stok masuk'),
});

export const adjustmentIngredientSchema = z.object({
  newPhysicalStock: nonNegativeQuantitySchema,
  reason: z.string().trim().min(1, 'Alasan wajib diisi').max(200),
});

export const wasteIngredientSchema = z.object({
  quantity: quantitySchema,
  reason: z.enum(WASTE_REASONS),
  note: z.string().trim().max(200).default(''),
});

export const createIngredientUnitSchema = z.object({
  name: z.string().trim().min(1, 'Nama satuan wajib diisi').max(20),
  conversionFactor: quantitySchema,
});

export const ingredientListQuerySchema = paginationQuerySchema.extend({
  q: searchQuerySchema,
  status: z.enum(INGREDIENT_FILTER_STATUSES).default('ALL'),
  active: optionalBooleanQuerySchema,
});

export const stockMovementListQuerySchema = paginationQuerySchema.extend({
  ingredientId: uuidSchema.optional(),
  type: z.enum(STOCK_MOVEMENT_TYPES).optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});

export const ingredientIdParamSchema = z.object({
  id: uuidSchema,
});

export const ingredientUnitParamSchema = z.object({
  id: uuidSchema,
  unitId: uuidSchema,
});

export type PurchaseUnitInput = z.infer<typeof purchaseUnitSchema>;
export type CreateIngredientInput = z.infer<typeof createIngredientSchema>;
export type UpdateIngredientInput = z.infer<typeof updateIngredientSchema>;
export type RestockIngredientInput = z.infer<typeof restockIngredientSchema>;
export type AdjustmentIngredientInput = z.infer<typeof adjustmentIngredientSchema>;
export type WasteIngredientInput = z.infer<typeof wasteIngredientSchema>;
export type IngredientListQueryInput = z.infer<typeof ingredientListQuerySchema>;
export type StockMovementListQueryInput = z.infer<typeof stockMovementListQuerySchema>;
