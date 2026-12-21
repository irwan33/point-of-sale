import { z } from 'zod';

import {
  ADMIN_ROLES,
  FEATURE_CODES,
  RESERVED_TENANT_SLUGS,
  TENANT_STATUSES,
} from '../constants/saas';
import { SIGNUP_PLAN_CODES } from '../constants/plans';
import {
  dateSchema,
  emailSchema,
  paginationQuerySchema,
  searchQuerySchema,
  slugSchema,
  uuidSchema,
} from './common';

export const adminRoleSchema = z.enum(ADMIN_ROLES);
export const tenantStatusSchema = z.enum(TENANT_STATUSES);
export const featureCodeSchema = z.enum(FEATURE_CODES);
export const refreshTokenSchema = z.string().trim().min(32).max(256);

export const tenantSlugSchema = slugSchema
  .refine((value) => !value.includes('--'), 'Slug tidak boleh mengandung --')
  .refine(
    (value) => !(RESERVED_TENANT_SLUGS as readonly string[]).includes(value),
    'Slug ini tidak diizinkan',
  );

export const adminLoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(8, 'Password minimal 8 karakter').max(200),
});

export const adminRefreshSchema = z.object({
  refreshToken: refreshTokenSchema,
});

export const adminLogoutSchema = adminRefreshSchema;

export const staffRefreshSchema = z.object({
  refreshToken: refreshTokenSchema,
});

export const createTenantSchema = z.object({
  name: z.string().trim().min(2, 'Nama tenant minimal 2 karakter').max(120),
  slug: z.string().trim().max(200).optional(),
  ownerName: z.string().trim().max(80).default(''),
  // Opsional: email pemilik untuk login email; pemilik mengatur password lewat kode di /lupa-password.
  ownerEmail: z.string().trim().toLowerCase().email('Email pemilik tidak valid.').max(200).optional(),
  planId: uuidSchema,
  trialDays: z.number().int().min(1).max(90).default(14),
  notes: z.string().trim().max(2000).default(''),
});

export const updateTenantSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    ownerName: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

export const updateTenantStatusSchema = z.object({
  status: tenantStatusSchema,
  reason: z.string().trim().max(500).default(''),
});

export const updateTenantFeaturesSchema = z.object({
  qr: z.boolean(),
});

export const changeTenantPlanSchema = z.object({
  planId: uuidSchema,
});

/** Ganti paket oleh OWNER di Tagihan: hanya antar paket pendaftaran (BASIC dan USAHA/Expert). */
export const changeOwnPlanSchema = z.object({
  plan: z.enum(SIGNUP_PLAN_CODES),
});

export const extendTenantSchema = z.object({
  days: z.number().int().min(1).max(365).default(30),
});

export const tenantListQuerySchema = paginationQuerySchema.extend({
  q: searchQuerySchema,
  status: tenantStatusSchema.optional(),
  planId: uuidSchema.optional(),
});

export const tenantIdParamSchema = z.object({
  id: uuidSchema,
});

export const deleteTenantSchema = z.object({
  confirmSlug: z.string().trim().min(1, 'Ketik slug tenant untuk konfirmasi').max(80),
});

export const planIdParamSchema = z.object({
  id: uuidSchema,
});

export const updatePlanSchema = z
  .object({
    name: z.string().trim().min(2).max(40).optional(),
    price: z.number().finite().min(0).optional(),
    maxOutlets: z.number().int().min(1).max(100).optional(),
    maxStaff: z.number().int().min(0).max(100_000).nullable().optional(),
    maxProducts: z.number().int().min(0).max(1_000_000).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

export const updatePlanFeaturesSchema = z.object({
  features: z
    .array(featureCodeSchema)
    .max(100)
    .refine((features) => new Set(features).size === features.length, 'Fitur tidak boleh duplikat'),
});

export const scheduledPlanChangeSchema = z.object({
  planId: uuidSchema,
  effectiveAt: dateSchema,
});

export type AdminLoginInput = z.infer<typeof adminLoginSchema>;
export type AdminRefreshInput = z.infer<typeof adminRefreshSchema>;
export type StaffRefreshInput = z.infer<typeof staffRefreshSchema>;
export type CreateTenantInput = z.infer<typeof createTenantSchema>;
export type UpdateTenantInput = z.infer<typeof updateTenantSchema>;
export type UpdateTenantStatusInput = z.infer<typeof updateTenantStatusSchema>;
export type UpdateTenantFeaturesInput = z.infer<typeof updateTenantFeaturesSchema>;
export type ChangeTenantPlanInput = z.infer<typeof changeTenantPlanSchema>;
export type ExtendTenantInput = z.infer<typeof extendTenantSchema>;
export type TenantListQueryInput = z.infer<typeof tenantListQuerySchema>;
export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;
export type UpdatePlanFeaturesInput = z.infer<typeof updatePlanFeaturesSchema>;
