import { z } from 'zod';

import { INVOICE_STATUSES } from '../constants/billing';
import {
  dateSchema,
  moneySchema,
  paginationQuerySchema,
  searchQuerySchema,
  uuidSchema,
} from './common';

export const invoiceStatusSchema = z.enum(INVOICE_STATUSES);

export const invoiceIdParamSchema = z.object({
  id: uuidSchema,
});

export const invoiceProofParamSchema = z.object({
  id: uuidSchema,
  proofId: uuidSchema,
});

export const tenantInvoiceListQuerySchema = paginationQuerySchema.extend({
  status: invoiceStatusSchema.optional(),
});

export const adminInvoiceListQuerySchema = paginationQuerySchema.extend({
  q: searchQuerySchema,
  status: invoiceStatusSchema.optional(),
  tenantId: uuidSchema.optional(),
});

export const createInvoiceSchema = z.object({
  tenantId: uuidSchema,
  planId: uuidSchema.optional(),
  periodStart: dateSchema.optional(),
  periodEnd: dateSchema.optional(),
  dueDate: dateSchema.optional(),
  baseAmount: moneySchema.optional(),
});

export const verifyInvoiceSchema = z.object({
  amount: moneySchema.optional(),
  reference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(500).optional(),
  paidAt: dateSchema.optional(),
});

export const rejectInvoiceSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(500),
});

export const rejectPaymentProofSchema = rejectInvoiceSchema;

export const bankAccountSchema = z.object({
  bankName: z.string().trim().min(2, 'Nama bank minimal 2 karakter').max(80),
  accountNumber: z.string().trim().min(4, 'Nomor rekening minimal 4 karakter').max(40),
  accountHolderName: z.string().trim().min(2, 'Nama pemilik minimal 2 karakter').max(80),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).default(0),
});

export const updateBankAccountSchema = bankAccountSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

export const bankAccountIdParamSchema = z.object({
  id: uuidSchema,
});

export const notificationIdParamSchema = z.object({
  id: uuidSchema,
});

export const markNotificationsReadSchema = z.object({
  ids: z.array(uuidSchema).max(100).optional(),
});

export type InvoiceStatusInput = z.infer<typeof invoiceStatusSchema>;
export type TenantInvoiceListQueryInput = z.infer<typeof tenantInvoiceListQuerySchema>;
export type AdminInvoiceListQueryInput = z.infer<typeof adminInvoiceListQuerySchema>;
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export type VerifyInvoiceInput = z.infer<typeof verifyInvoiceSchema>;
export type RejectInvoiceInput = z.infer<typeof rejectInvoiceSchema>;
export type BankAccountInput = z.infer<typeof bankAccountSchema>;
export type UpdateBankAccountInput = z.infer<typeof updateBankAccountSchema>;
