import { z } from 'zod';

import { MAX_MONEY_VALUE } from '../constants/limits';
import { dateSchema, paginationQuerySchema } from './common';

const HANDOVER_AMOUNT_MESSAGE = 'Jumlah serah ongkir harus Rupiah bulat lebih dari 0';

export const createShippingHandoverSchema = z.object({
  date: dateSchema,
  amount: z
    .number({ invalid_type_error: HANDOVER_AMOUNT_MESSAGE, required_error: HANDOVER_AMOUNT_MESSAGE })
    .int(HANDOVER_AMOUNT_MESSAGE)
    .positive(HANDOVER_AMOUNT_MESSAGE)
    .max(MAX_MONEY_VALUE, HANDOVER_AMOUNT_MESSAGE),
  note: z.string().trim().max(120, 'Catatan maksimal 120 karakter').default(''),
});

export const voidShippingHandoverSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(500),
});

const rangeFields = { from: dateSchema.optional(), to: dateSchema.optional() };
const validRange = (value: { from?: string; to?: string }) => !value.from || !value.to || value.from <= value.to;

export const shippingHandoverListQuerySchema = paginationQuerySchema
  .extend(rangeFields)
  .refine(validRange, 'Rentang tanggal tidak valid');

export const shippingReportQuerySchema = z.object(rangeFields).refine(validRange, 'Rentang tanggal tidak valid');

export type CreateShippingHandoverInput = z.infer<typeof createShippingHandoverSchema>;
export type VoidShippingHandoverInput = z.infer<typeof voidShippingHandoverSchema>;
export type ShippingHandoverListQueryInput = z.infer<typeof shippingHandoverListQuerySchema>;
export type ShippingReportQueryInput = z.infer<typeof shippingReportQuerySchema>;
