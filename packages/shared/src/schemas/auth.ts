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

export const ownerPinSchema = pinSchema.refine(
  (pin) => !WEAK_PINS.includes(pin),
  'PIN terlalu lemah; gunakan PIN lain.',
);

export const ownerSetupSchema = z.object({
  token: z.string().trim().min(20).max(200),
  pin: ownerPinSchema,
});

export type StaffLoginInput = z.infer<typeof staffLoginSchema>;
export type ChangePinInput = z.infer<typeof changePinSchema>;

/** Username akun pemilik/manajer: 3–40 huruf kecil, angka, titik, garis bawah, atau strip; diawali huruf/angka. */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,39}$/, 'Username 3–40 karakter: huruf kecil, angka, titik, garis bawah, atau strip.');

/** bcrypt hanya memakai 72 byte pertama, jadi batas atas dihitung dalam byte. */
export const passwordSchema = z
  .string()
  .min(10, 'Password minimal 10 karakter.')
  .refine((value) => new TextEncoder().encode(value).length <= 72, 'Password maksimal 72 byte.')
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), 'Password harus memuat huruf dan angka.');

export const passwordLoginSchema = z
  .object({
    identifier: z.string().trim().min(3, 'Isi username atau email.').max(200),
    password: z.string().min(1, 'Isi password.').max(200),
  })
  .strict();

export const forgotPasswordSchema = z.object({ email: z.string().trim().toLowerCase().email('Email tidak valid.').max(200) }).strict();

export const resetPasswordSchema = z
  .object({ token: z.string().trim().min(20).max(128), password: passwordSchema })
  .strict();

export const accountTokenSchema = z.object({ token: z.string().trim().min(20).max(128) }).strict();

export const setAccountPasswordSchema = z
  .object({
    username: usernameSchema.optional(),
    email: z.string().trim().toLowerCase().email('Email tidak valid.').max(200).optional(),
    currentPassword: z.string().max(200).optional(),
    password: passwordSchema,
  })
  .strict();

/** Daftar akun baru dengan username/email + password (langkah 1 pendaftaran mandiri tanpa Google). */
export const registerAccountSchema = z
  .object({
    username: usernameSchema,
    email: z.string().trim().toLowerCase().email('Email tidak valid.').max(200),
    password: passwordSchema,
  })
  .strict();
