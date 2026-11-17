import { z } from 'zod';

import {
  CASH_COUNT_SOURCES,
  FIXED_ASSET_FUNDING_SOURCES,
  FIXED_ASSET_STATUSES,
  LOAN_INSTALLMENT_METHODS,
  LOAN_STATUSES,
} from '../constants/assets';
import { PURCHASE_PAYMENT_METHODS } from '../constants/purchases';
import {
  dateSchema,
  nonNegativeQuantitySchema,
  paginationQuerySchema,
  positiveMoneySchema,
  uuidSchema,
} from './common';

export const fixedAssetFundingSourceSchema = z.enum(FIXED_ASSET_FUNDING_SOURCES);
export const fixedAssetStatusSchema = z.enum(FIXED_ASSET_STATUSES);
export const loanStatusSchema = z.enum(LOAN_STATUSES);
export const loanPaymentMethodSchema = z.enum(PURCHASE_PAYMENT_METHODS);
export const loanInstallmentMethodSchema = z.enum(LOAN_INSTALLMENT_METHODS);
export const cashCountSourceSchema = z.enum(CASH_COUNT_SOURCES);
export const cashCountIdParamSchema = z.object({ id: uuidSchema });
export const loanInstallmentIdParamSchema = z.object({ id: uuidSchema, installmentId: uuidSchema });

export const fixedAssetIdParamSchema = z.object({ id: uuidSchema });
export const loanIdParamSchema = z.object({ id: uuidSchema });

export const createFixedAssetSchema = z.object({
  name: z.string().trim().min(2, 'Nama aset minimal 2 karakter').max(120),
  acquisitionDate: dateSchema,
  cost: positiveMoneySchema,
  usefulLifeMonths: z.number().int().positive().max(600),
  salvageValue: nonNegativeQuantitySchema.default(0),
  fundingSource: fixedAssetFundingSourceSchema,
  loanId: uuidSchema.optional(),
});

export const voidFixedAssetSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(500),
});

export const fixedAssetListQuerySchema = paginationQuerySchema.extend({
  status: fixedAssetStatusSchema.optional(),
});

export const createLoanSchema = z.object({
  lender: z.string().trim().min(2, 'Nama pemberi pinjaman minimal 2 karakter').max(120),
  principal: positiveMoneySchema,
  disbursementDate: dateSchema,
  annualRatePercent: z.number().finite().min(0).max(100).default(0),
  tenorMonths: z.number().int().positive().max(600),
  installmentMethod: loanInstallmentMethodSchema.default('POKOK_TETAP'),
  accrueInterest: z.boolean().default(false),
});

export const voidLoanSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(500),
});

export const createLoanPaymentSchema = z
  .object({
    date: dateSchema,
    principalAmount: z.number().finite().min(0).max(1_000_000_000_000).default(0),
    interestAmount: z.number().finite().min(0).max(1_000_000_000_000).default(0),
    method: loanPaymentMethodSchema.default('TRANSFER'),
    installmentId: uuidSchema.optional(),
  })
  .refine(
    (value) => value.principalAmount + value.interestAmount > 0,
    'Nominal pokok atau bunga harus lebih dari 0',
  );

export const updateLoanInstallmentsSchema = z.object({
  installments: z
    .array(
      z.object({
        dueDate: dateSchema,
        principalAmount: z.number().finite().min(0).max(1_000_000_000_000),
        interestAmount: z.number().finite().min(0).max(1_000_000_000_000),
      }),
    )
    .min(1)
    .max(600),
});

export const loanListQuerySchema = paginationQuerySchema.extend({
  status: loanStatusSchema.optional(),
});

export type CreateFixedAssetInput = z.infer<typeof createFixedAssetSchema>;
export type CreateLoanInput = z.infer<typeof createLoanSchema>;
export type CreateLoanPaymentInput = z.infer<typeof createLoanPaymentSchema>;
export type FixedAssetListQueryInput = z.infer<typeof fixedAssetListQuerySchema>;
export type LoanListQueryInput = z.infer<typeof loanListQuerySchema>;
export type UpdateLoanInstallmentsInput = z.infer<typeof updateLoanInstallmentsSchema>;

export const createCashCountSchema = z.object({
  date: dateSchema,
  source: cashCountSourceSchema,
  countedAmount: z.number().finite().min(0).max(1_000_000_000_000),
  note: z.string().trim().max(300).default(''),
});

export const voidCashCountSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(500),
});

export const cashCountAdjustmentSchema = z.object({
  note: z.string().trim().min(3, 'Keterangan minimal 3 karakter').max(300),
});

export type CreateCashCountInput = z.infer<typeof createCashCountSchema>;
