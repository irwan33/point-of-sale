import { z } from 'zod';

import { STAFF_ROLES } from '../constants/roles';
import { pinSchema } from './auth';
import {
  optionalBooleanQuerySchema,
  paginationQuerySchema,
  searchQuerySchema,
  uuidSchema,
} from './common';

export const staffRoleSchema = z.enum(STAFF_ROLES);

export const createStaffSchema = z
  .object({
    name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(60),
    role: staffRoleSchema,
    pin: pinSchema,
    // Hanya MANAGER: email login dashboard; manajer mengatur password lewat kode di /lupa-password.
    email: z.string().trim().toLowerCase().email('Email tidak valid.').max(200).optional(),
  })
  .refine((value) => !value.email || value.role === 'MANAGER', { message: 'Email login hanya untuk manajer.', path: ['email'] });

export const updateStaffSchema = z
  .object({
    name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(60).optional(),
    role: staffRoleSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

export const staffListQuerySchema = paginationQuerySchema.extend({
  role: staffRoleSchema.optional(),
  active: optionalBooleanQuerySchema,
  q: searchQuerySchema,
});

export const setStaffStatusSchema = z.object({
  isActive: z.boolean(),
});

export const staffIdParamSchema = z.object({
  id: uuidSchema,
});

export type CreateStaffInput = z.infer<typeof createStaffSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
export type StaffListQueryInput = z.infer<typeof staffListQuerySchema>;
export type SetStaffStatusInput = z.infer<typeof setStaffStatusSchema>;
