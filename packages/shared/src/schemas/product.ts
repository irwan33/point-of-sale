import { z } from 'zod';

import { PRODUCT_CHANNELS } from '../constants/channels';
import { MODIFIER_EFFECT_MODES } from '../constants/stock';
import {
  moneySchema,
  optionalBooleanQuerySchema,
  paginationQuerySchema,
  positiveMoneySchema,
  quantitySchema,
  searchQuerySchema,
  uuidSchema,
} from './common';
import { displayOrderSchema } from './modifier-group';

export const productChannelSchema = z.enum(PRODUCT_CHANNELS);

/** HPP manual: Rupiah bulat >= 0, null = belum diisi. */
export const costPriceSchema = z.number().int('HPP harus Rupiah bulat').min(0, 'HPP tidak boleh negatif').max(1_000_000_000).nullable();

/** Stok jual produk (paket tanpa Inventori). null = belum diisi, dianggap habis. */
export const stockQtySchema = z
  .number()
  .int('QTY harus bilangan bulat')
  .min(0, 'QTY tidak boleh negatif')
  .max(1_000_000)
  .nullable();

export const recipeItemSchema = z.object({
  ingredientId: uuidSchema,
  quantity: quantitySchema,
});

export const createProductSchema = z.object({
  name: z.string().trim().min(1, 'Nama produk wajib diisi').max(80),
  description: z.string().trim().max(200).default(''),
  categoryId: uuidSchema,
  extraCategoryIds: z.array(uuidSchema).max(10).default([]),
  price: positiveMoneySchema,
  imageUrl: z.string().trim().max(2048).default(''),
  isTracked: z.boolean().default(true),
  costPrice: costPriceSchema.optional(),
  stockQty: stockQtySchema.optional(),
  publishedChannels: z.array(productChannelSchema).max(3).default([...PRODUCT_CHANNELS]),
  recipe: z.array(recipeItemSchema).max(100).default([]),
});

export const updateProductSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(200).optional(),
    categoryId: uuidSchema.optional(),
    extraCategoryIds: z.array(uuidSchema).max(10).optional(),
    price: positiveMoneySchema.optional(),
    imageUrl: z.string().trim().max(2048).optional(),
    isTracked: z.boolean().optional(),
    isActive: z.boolean().optional(),
    costPrice: costPriceSchema.optional(),
    stockQty: stockQtySchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

export const recipeSchema = z
  .object({
    isTracked: z.boolean(),
    items: z.array(recipeItemSchema).max(100).default([]),
  })
  .superRefine((value, context) => {
    if (value.isTracked && value.items.length === 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Produk yang dilacak stok harus memiliki minimal satu bahan',
        path: ['items'],
      });
    }

    const ingredientIds = value.items.map((item) => item.ingredientId);
    if (new Set(ingredientIds).size !== ingredientIds.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Bahan yang sama tidak boleh muncul lebih dari sekali',
        path: ['items'],
      });
    }
  });

export const productChannelsSchema = z.object({
  channels: z.array(productChannelSchema).max(3),
});

export const modifierEffectSchema = z
  .object({
    mode: z.enum(MODIFIER_EFFECT_MODES),
    ingredientId: uuidSchema,
    quantity: quantitySchema,
    replacesIngredientId: uuidSchema.optional(),
  })
  .superRefine((value, context) => {
    if (value.mode === 'REPLACE') {
      if (!value.replacesIngredientId) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Mode REPLACE membutuhkan bahan yang digantikan',
          path: ['replacesIngredientId'],
        });
      }

      if (value.replacesIngredientId === value.ingredientId) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Bahan pengganti tidak boleh sama dengan bahan asal',
          path: ['replacesIngredientId'],
        });
      }
    }
  });

export const createModifierSchema = z.object({
  name: z.string().trim().min(1, 'Nama modifier wajib diisi').max(60),
  price: moneySchema.int('Harga tambahan harus Rupiah bulat.').default(0),
  effects: z.array(modifierEffectSchema).max(50).default([]),
  isActive: z.boolean().default(true),
  /** Grup pilihan di outlet yang sama; null/kosong = tanpa grup. */
  groupId: uuidSchema.nullable().optional(),
  sortOrder: displayOrderSchema.default(0),
});

export const updateModifierSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    price: moneySchema.int('Harga tambahan harus Rupiah bulat.').optional(),
    effects: z.array(modifierEffectSchema).max(50).optional(),
    isActive: z.boolean().optional(),
    /** null = lepas dari grup. */
    groupId: uuidSchema.nullable().optional(),
    sortOrder: displayOrderSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

export const productModifierLinkSchema = z.object({
  modifierIds: z.array(uuidSchema).max(100),
});

export const productListQuerySchema = paginationQuerySchema.extend({
  categoryId: uuidSchema.optional(),
  channel: productChannelSchema.optional(),
  available: optionalBooleanQuerySchema,
  includeInactive: optionalBooleanQuerySchema,
  q: searchQuerySchema,
});

export const modifierListQuerySchema = paginationQuerySchema.extend({
  q: searchQuerySchema,
  active: optionalBooleanQuerySchema,
});

export const productIdParamSchema = z.object({
  id: uuidSchema,
});

export const modifierIdParamSchema = z.object({
  id: uuidSchema,
});

export type ProductChannelInput = z.infer<typeof productChannelSchema>;
export type RecipeItemInput = z.infer<typeof recipeItemSchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type RecipeInput = z.infer<typeof recipeSchema>;
export type ProductChannelsInput = z.infer<typeof productChannelsSchema>;
export type ModifierEffectInput = z.infer<typeof modifierEffectSchema>;
export type CreateModifierInput = z.infer<typeof createModifierSchema>;
export type UpdateModifierInput = z.infer<typeof updateModifierSchema>;
export type ProductListQueryInput = z.infer<typeof productListQuerySchema>;
export type ModifierListQueryInput = z.infer<typeof modifierListQuerySchema>;
