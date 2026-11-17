import { z } from 'zod';

import {
  OWNER_EQUITY_PAYMENT_METHODS,
  OWNER_EQUITY_TYPES,
} from '../constants/equity';
import { dateSchema, paginationQuerySchema, positiveMoneySchema, uuidSchema } from './common';

export const ownerEquityTypeSchema = z.enum(OWNER_EQUITY_TYPES);
export const ownerEquityPaymentMethodSchema = z.enum(OWNER_EQUITY_PAYMENT_METHODS);

export const createOwnerEquityEntrySchema = z.object({
  date: dateSchema,
  type: ownerEquityTypeSchema,
  amount: positiveMoneySchema,
  paymentMethod: ownerEquityPaymentMethodSchema.default('TRANSFER'),
  description: z.string().trim().max(200).default(''),
});

export const voidOwnerEquityEntrySchema = z.object({
  reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(500),
});

export const ownerEquityIdParamSchema = z.object({ id: uuidSchema });

export const ownerEquityListQuerySchema = paginationQuerySchema
  .extend({
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    type: ownerEquityTypeSchema.optional(),
  })
  .refine(
    (value) => !value.from || !value.to || value.from <= value.to,
    'Rentang tanggal tidak valid',
  );

export type CreateOwnerEquityEntryInput = z.infer<typeof createOwnerEquityEntrySchema>;
export type VoidOwnerEquityEntryInput = z.infer<typeof voidOwnerEquityEntrySchema>;
export type OwnerEquityListQueryInput = z.infer<typeof ownerEquityListQuerySchema>;
