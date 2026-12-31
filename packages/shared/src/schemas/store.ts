import { z } from 'zod';

import {
  MAX_ETA_STEP_MINUTES,
  MAX_PENDING_PER_TABLE,
  MAX_QRIS_DATA_URL_LENGTH,
  MAX_RESERVATION_MINUTES,
  MAX_SERVICE_RATE,
  MAX_TAX_RATE,
} from '../constants/limits';
import {
  PAPER_WIDTHS,
  QR_PAYMENT_MODES,
  ROUNDING_OPTIONS,
  TAX_NAMES,
  TIMEZONE_CODES,
} from '../constants/settings';
import {
  dateSchema,
  emailSchema,
  logoDataUrlSchema,
  phoneNumberSchema,
  slugSchema,
  timeSchema,
} from './common';

export const storeProfileSchema = z.object({
  name: z.string().trim().min(2, 'Nama toko minimal 2 karakter').max(40, 'Nama toko maksimal 40 karakter'),
  tagline: z.string().trim().max(80, 'Tagline maksimal 80 karakter').default(''),
  address: z.string().trim().max(160, 'Alamat maksimal 160 karakter').default(''),
  city: z.string().trim().max(80, 'Kota maksimal 80 karakter').default(''),
  phone: z.union([phoneNumberSchema, z.literal('')]).optional(),
  email: z.union([emailSchema, z.literal('')]).optional(),
  slug: slugSchema,
  timezone: z.enum(TIMEZONE_CODES),
  logoUrl: z.string().trim().max(2048).nullable().optional(),
});

export const updateStoreSchema = storeProfileSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

export const storeHourSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    isOpen: z.boolean(),
    openTime: timeSchema,
    closeTime: timeSchema,
  })
  .superRefine((value, context) => {
    if (value.isOpen && value.openTime === value.closeTime) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Jam buka dan tutup tidak boleh sama',
        path: ['closeTime'],
      });
    }
  });

export const storeHoursSchema = z
  .array(storeHourSchema)
  .length(7, 'Harus berisi 7 hari')
  .superRefine((hours, context) => {
    const daySet = new Set(hours.map((hour) => hour.dayOfWeek));
    for (let day = 0; day < 7; day += 1) {
      if (!daySet.has(day)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Hari ke-${day} belum diisi`,
        });
      }
    }
  });

export const holidaySchema = z.object({
  date: dateSchema,
  note: z.string().trim().max(120).default(''),
});

export const openTimeRangeSchema = z.object({
  useOperatingHours: z.boolean(),
  from: timeSchema,
  to: timeSchema,
});

export const roundingSchema = z
  .number()
  .int()
  .refine(
    (value) => (ROUNDING_OPTIONS as readonly number[]).includes(value),
    'Pembulatan tidak valid',
  );

export const storeSettingsSchema = z.object({
  taxName: z.enum(TAX_NAMES),
  taxRate: z.number().finite().min(0).max(MAX_TAX_RATE),
  serviceRate: z.number().finite().min(0).max(MAX_SERVICE_RATE),
  rounding: roundingSchema,
  reservationMinutes: z.number().int().min(1).max(MAX_RESERVATION_MINUTES),
  qrPaymentMode: z.enum(QR_PAYMENT_MODES),
  autoConfirmQr: z.boolean(),
  maxPendingPerTable: z.number().int().min(1).max(MAX_PENDING_PER_TABLE),
  etaStepMinutes: z.number().int().min(0).max(MAX_ETA_STEP_MINUTES),
  showEta: z.boolean(),
  soundOnNewOrder: z.boolean(),
  webEnabled: z.boolean(),
  qrEnabled: z.boolean(),
  hoursEnabled: z.boolean(),
  paymentMethods: z.object({
    CASH: z.boolean(),
    QRIS: z.boolean(),
    CARD: z.boolean(),
    UNPAID: z.boolean(),
    COMPLIMENT: z.boolean().default(false),
  }),
});

export const outletStatusSchema = z.object({ open: z.boolean() });

export const updateStoreSettingsSchema = storeSettingsSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

export const receiptSettingsSchema = z.object({
  header: z.string().trim().max(200).default(''),
  footer: z.string().trim().max(200).default(''),
  showLogo: z.boolean(),
  showAddress: z.boolean(),
  showPhone: z.boolean(),
  paperWidth: z.enum(PAPER_WIDTHS),
});

export const updateReceiptSettingsSchema = receiptSettingsSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Tidak ada perubahan');

export const logoUploadSchema = z.object({
  dataUrl: logoDataUrlSchema,
});

export const qrisImageUploadSchema = z.object({
  dataUrl: z
    .string()
    .regex(/^data:image\/(png|jpeg|jpg|webp);base64,/, 'Foto QRIS harus berupa PNG, JPG, atau WebP')
    .max(MAX_QRIS_DATA_URL_LENGTH, 'Ukuran foto QRIS terlalu besar'),
});

export type StoreProfileInput = z.infer<typeof storeProfileSchema>;
export type UpdateStoreInput = z.infer<typeof updateStoreSchema>;
export type StoreHourInput = z.infer<typeof storeHourSchema>;
export type StoreHoursInput = z.infer<typeof storeHoursSchema>;
export type HolidayInput = z.infer<typeof holidaySchema>;
export type StoreSettingsInput = z.infer<typeof storeSettingsSchema>;
export type UpdateStoreSettingsInput = z.infer<typeof updateStoreSettingsSchema>;
export type ReceiptSettingsInput = z.infer<typeof receiptSettingsSchema>;
export type UpdateReceiptSettingsInput = z.infer<typeof updateReceiptSettingsSchema>;
