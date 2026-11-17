import { z } from 'zod';

import { EXPENSE_CATEGORIES, EXPENSE_PAYMENT_METHODS } from '../constants/expenses';
import { dateSchema, paginationQuerySchema, uuidSchema } from './common';

export const expenseCategorySchema = z.enum(EXPENSE_CATEGORIES);
export const expensePaymentMethodSchema = z.enum(EXPENSE_PAYMENT_METHODS);

export const expenseIdParamSchema = z.object({ id: uuidSchema });

export const createExpenseSchema = z.object({
  date: dateSchema,
  category: expenseCategorySchema,
  description: z.string().trim().max(200).default(''),
  amount: z.number().int().positive().max(1_000_000_000),
  paymentMethod: expensePaymentMethodSchema.default('TRANSFER'),
});

export const updateExpenseSchema = z
  .object({
    date: dateSchema.optional(),
    category: expenseCategorySchema.optional(),
    description: z.string().trim().max(200).optional(),
    amount: z.number().int().positive().max(1_000_000_000).optional(),
    paymentMethod: expensePaymentMethodSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

export const voidExpenseSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(500),
});

export const expenseListQuerySchema = paginationQuerySchema
  .extend({
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    category: expenseCategorySchema.optional(),
  })
  .refine(
    (value) => !value.from || !value.to || value.from <= value.to,
    'Rentang tanggal tidak valid',
  );

export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;
export type VoidExpenseInput = z.infer<typeof voidExpenseSchema>;
export type ExpenseListQueryInput = z.infer<typeof expenseListQuerySchema>;
