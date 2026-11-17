import { z } from 'zod';

import { API_ERROR_CODES } from '../constants/api';
import type { ApiErrorCode } from '../constants/api';

const apiErrorCodeValues = Object.values(API_ERROR_CODES) as [ApiErrorCode, ...ApiErrorCode[]];

export const paginationMetaSchema = z.object({
  page: z.number().int().min(1),
  limit: z.number().int().min(1),
  total: z.number().int().min(0),
  totalPages: z.number().int().min(0),
});

export const apiErrorBodySchema = z.object({
  code: z.enum(apiErrorCodeValues),
  message: z.string().min(1),
  details: z.unknown().optional(),
});

export const apiSuccessSchema = <T extends z.ZodTypeAny>(data: T) =>
  z.object({
    success: z.literal(true),
    data,
    meta: paginationMetaSchema.optional(),
  });

export const apiFailureSchema = z.object({
  success: z.literal(false),
  error: apiErrorBodySchema,
});

export const apiResponseSchema = <T extends z.ZodTypeAny>(data: T) =>
  z.union([apiSuccessSchema(data), apiFailureSchema]);

export type PaginationMetaInput = z.infer<typeof paginationMetaSchema>;
export type ApiErrorBodyInput = z.infer<typeof apiErrorBodySchema>;
