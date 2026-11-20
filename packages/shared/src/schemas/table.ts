import { z } from 'zod';

import { TABLE_AREAS } from '../constants/settings';
import {
  optionalBooleanQuerySchema,
  paginationQuerySchema,
  searchQuerySchema,
  uuidSchema,
} from './common';

export const tableAreaSchema = z.enum(TABLE_AREAS);

export const createTableSchema = z.object({
  name: z.string().trim().min(1, 'Nama meja wajib diisi').max(40),
  area: tableAreaSchema,
  isActive: z.boolean().default(true),
});

export const updateTableSchema = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    area: tableAreaSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

export const tableListQuerySchema = paginationQuerySchema.extend({
  active: optionalBooleanQuerySchema,
  area: tableAreaSchema.optional(),
  q: searchQuerySchema,
});

export const serveTableRequestsSchema = z.object({
  requestIds: z.array(uuidSchema).max(100).optional(),
});

export const tableIdParamSchema = z.object({
  id: uuidSchema,
});

export type CreateTableInput = z.infer<typeof createTableSchema>;
export type UpdateTableInput = z.infer<typeof updateTableSchema>;
export type TableListQueryInput = z.infer<typeof tableListQuerySchema>;
export type ServeTableRequestsInput = z.infer<typeof serveTableRequestsSchema>;
