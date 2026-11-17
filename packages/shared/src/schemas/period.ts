import { z } from 'zod';

import { pinSchema } from './auth';
import { uuidSchema } from './common';

export const periodCloseSchema = z.object({
  yearMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Format bulan harus YYYY-MM'),
  note: z.string().trim().max(500).default(''),
  skipCashCountReason: z.string().trim().min(3).max(500).optional(),
  skipPendingOrdersReason: z.string().trim().min(3).max(500).optional(),
});

export const reopenPeriodSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(500),
  pin: pinSchema,
});

export const periodCloseIdParamSchema = z.object({ id: uuidSchema });

export type PeriodCloseInput = z.infer<typeof periodCloseSchema>;
