import { z } from 'zod';

import { uuidSchema } from './common';

export const pinSchema = z
  .string()
  .trim()
  .regex(/^\d{4}$/, 'PIN harus 4 digit angka');

export const staffLoginSchema = z.object({
  staffId: uuidSchema,
  pin: pinSchema,
});

export const changePinSchema = z.object({
  pin: pinSchema,
});

const WEAK_PINS = ['0000', '1111', '1234', '2468', '9999'];

export const ownerSetupSchema = z
  .object({
    token: z.string().trim().min(20).max(200),
    pin: pinSchema,
  })
  .refine((value) => !WEAK_PINS.includes(value.pin), 'PIN terlalu lemah; gunakan PIN lain.');

export type StaffLoginInput = z.infer<typeof staffLoginSchema>;
export type ChangePinInput = z.infer<typeof changePinSchema>;
