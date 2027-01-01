import { z } from 'zod';

import { paginationQuerySchema, searchQuerySchema, uuidSchema } from './common';

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'Nama kategori wajib diisi').max(40),
  sortOrder: z.number().int().min(0).optional(),
});

export const updateCategorySchema = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    sortOrder: z.number().int().min(0).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

/** Urutan seluruh kategori toko; server memeriksa himpunan id sama persis dengan isi toko. */
export const reorderCategoriesSchema = z.object({
  ids: z.array(uuidSchema).min(1).max(500),
});

export const categoryListQuerySchema = paginationQuerySchema.extend({
  q: searchQuerySchema,
});

export const categoryIdParamSchema = z.object({
  id: uuidSchema,
});

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CategoryListQueryInput = z.infer<typeof categoryListQuerySchema>;
