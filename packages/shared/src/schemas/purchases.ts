import { z } from 'zod';

import { PURCHASE_PAYMENT_METHODS, PURCHASE_STATUSES } from '../constants/purchases';
import {
  dateSchema,
  paginationQuerySchema,
  positiveMoneySchema,
  quantitySchema,
  uuidSchema,
} from './common';

export const purchaseStatusSchema = z.enum(PURCHASE_STATUSES);
export const purchasePaymentMethodSchema = z.enum(PURCHASE_PAYMENT_METHODS);

export const supplierIdParamSchema = z.object({ id: uuidSchema });
export const purchaseIdParamSchema = z.object({ id: uuidSchema });

export const createSupplierSchema = z.object({
  name: z.string().trim().min(2, 'Nama supplier minimal 2 karakter').max(120),
  contact: z.string().trim().max(120).default(''),
});

export const updateSupplierSchema = createSupplierSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

export const createPurchaseItemSchema = z.object({
  ingredientId: uuidSchema,
  quantity: quantitySchema,
  unit: z.string().trim().min(1).max(20),
  unitCost: positiveMoneySchema,
});

export const createPurchaseSchema = z.object({
  supplierId: uuidSchema,
  date: dateSchema,
  reference: z.string().trim().max(64).optional(),
  items: z.array(createPurchaseItemSchema).min(1, 'Minimal satu item pembelian').max(100),
  confirmPriceDeviation: z.boolean().default(false),
});

export const createPurchasePaymentSchema = z.object({
  date: dateSchema,
  amount: positiveMoneySchema,
  method: purchasePaymentMethodSchema.default('TRANSFER'),
});

export const purchaseListQuerySchema = paginationQuerySchema
  .extend({
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    supplierId: uuidSchema.optional(),
    status: purchaseStatusSchema.optional(),
  })
  .refine(
    (value) => !value.from || !value.to || value.from <= value.to,
    'Rentang tanggal tidak valid',
  );

export const createPurchaseRefundSchema = z.object({
  date: dateSchema,
  amount: positiveMoneySchema,
  method: purchasePaymentMethodSchema.default('TRANSFER'),
});

export const voidPurchaseSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(500),
});

export type CreateSupplierInput = z.infer<typeof createSupplierSchema>;
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;
export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;
export type CreatePurchasePaymentInput = z.infer<typeof createPurchasePaymentSchema>;
export type PurchaseListQueryInput = z.infer<typeof purchaseListQuerySchema>;
export type CreatePurchaseRefundInput = z.infer<typeof createPurchaseRefundSchema>;
export type VoidPurchaseInput = z.infer<typeof voidPurchaseSchema>;
export type PurchaseStatusValue = z.infer<typeof purchaseStatusSchema>;
export type PurchasePaymentMethodValue = z.infer<typeof purchasePaymentMethodSchema>;
