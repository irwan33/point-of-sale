import { z } from 'zod';

import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  MAX_IMAGE_DATA_URL_LENGTH,
  MAX_INGREDIENT_QUANTITY,
  MAX_MONEY_VALUE,
  MAX_PAGE_SIZE,
} from '../constants/limits';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function isValidIsoDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }

  const [yearPart, monthPart, dayPart] = value.split('-');
  if (!yearPart || !monthPart || !dayPart) {
    return false;
  }

  const year = Number(yearPart);
  const month = Number(monthPart);
  const day = Number(dayPart);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export const uuidSchema = z.string().uuid('ID tidak valid');

export const idParamSchema = z.object({
  id: uuidSchema,
});

export const orderNoParamSchema = z.object({
  orderNo: z.string().trim().min(3).max(32),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(DEFAULT_PAGE),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

export const searchQuerySchema = z.string().trim().max(120).optional();

export const sortOrderSchema = z.enum(['asc', 'desc']).default('desc');

export const booleanQuerySchema = z.enum(['true', 'false']).transform((value) => value === 'true');

export const optionalBooleanQuerySchema = booleanQuerySchema.optional();

export const dateSchema = z
  .string()
  .regex(DATE_PATTERN, 'Format tanggal harus YYYY-MM-DD')
  .refine(isValidIsoDate, 'Tanggal tidak valid');

export const timeSchema = z.string().regex(TIME_PATTERN, 'Format jam harus HH:mm');

export const emailSchema = z.string().trim().email('Email tidak valid').max(120);

export const phoneNumberSchema = z
  .string()
  .trim()
  .regex(/^[0-9+() -]{8,20}$/, 'Nomor telepon tidak valid');

export const customerPhoneSchema = z
  .string()
  .trim()
  .regex(/^[0-9+ -]{8,}$/, 'Nomor telepon tidak valid');

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Slug minimal 3 karakter')
  .max(30, 'Slug maksimal 30 karakter')
  .regex(/^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/, 'Slug hanya boleh huruf kecil, angka, dan strip');

export const moneySchema = z.number().finite().min(0).max(MAX_MONEY_VALUE);

export const positiveMoneySchema = z.number().finite().positive().max(MAX_MONEY_VALUE);

export const quantitySchema = z.number().finite().positive().max(MAX_INGREDIENT_QUANTITY);

export const nonNegativeQuantitySchema = z.number().finite().min(0).max(MAX_INGREDIENT_QUANTITY);

export const percentageSchema = z.number().finite().min(0).max(100);

export const idempotencyKeySchema = z.string().trim().min(8).max(64);

export const logoDataUrlSchema = z
  .string()
  .regex(
    /^data:image\/(png|jpeg|jpg|webp);base64,/,
    'Logo harus berupa data URL PNG, JPG, atau WebP',
  )
  .max(MAX_IMAGE_DATA_URL_LENGTH, 'Ukuran logo terlalu besar');

export type UuidInput = z.infer<typeof uuidSchema>;
export type PaginationQueryInput = z.infer<typeof paginationQuerySchema>;
export type DateInput = z.infer<typeof dateSchema>;
export type TimeInput = z.infer<typeof timeSchema>;
