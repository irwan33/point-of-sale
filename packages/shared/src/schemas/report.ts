import { z } from 'zod';

import { dateSchema } from './common';
import { orderChannelSchema } from './order';

const dateRangeFields = {
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  channel: orderChannelSchema.optional(),
};

function hasValidDateRange(value: { from?: string; to?: string }): boolean {
  return !value.from || !value.to || value.from <= value.to;
}

export const dateRangeQuerySchema = z
  .object(dateRangeFields)
  .refine(hasValidDateRange, 'Rentang tanggal tidak valid');

export const salesReportQuerySchema = dateRangeQuerySchema;

export const financialReportQuerySchema = z
  .object({
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    asOf: dateSchema.optional(),
  })
  .refine(hasValidDateRange, 'Rentang tanggal tidak valid');

export const topProductsQuerySchema = z
  .object({
    ...dateRangeFields,
    limit: z.coerce.number().int().min(1).max(50).default(8),
  })
  .refine(hasValidDateRange, 'Rentang tanggal tidak valid');

export type DateRangeQueryInput = z.infer<typeof dateRangeQuerySchema>;
export type SalesReportQueryInput = z.infer<typeof salesReportQuerySchema>;
export type TopProductsQueryInput = z.infer<typeof topProductsQuerySchema>;
export type FinancialReportQueryInput = z.infer<typeof financialReportQuerySchema>;

export const dailyClosingQuerySchema = z.object({ date: dateSchema.optional() });
export type DailyClosingQueryInput = z.infer<typeof dailyClosingQuerySchema>;
