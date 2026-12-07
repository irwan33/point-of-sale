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

/** 10-128 karakter tanpa aturan komposisi (NIST 800-63B); password umum ditolak di server. */
export const passwordSchema = z
  .string()
  .min(10, 'Password minimal 10 karakter.')
  .max(128, 'Password maksimal 128 karakter.');

export const passwordLoginSchema = z
  .object({
    identifier: z.string().trim().min(3, 'Isi username atau email.').max(200),
    password: z.string().min(1, 'Isi password.').max(200),
  })
  .strict();

export const forgotPasswordSchema = z.object({ email: z.string().trim().toLowerCase().email('Email tidak valid.').max(200) }).strict();

export const resetPasswordSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Email tidak valid.').max(200),
    code: z.string().trim().regex(/^\d{6}$/, 'Kode harus 6 digit angka.'),
    password: passwordSchema,
  })
  .strict();

/** Login pemilik/manajer: email + password, lalu kode 6 digit. */
export const emailLoginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Email tidak valid.').max(200),
    password: z.string().min(1, 'Isi password.').max(200),
  })
  .strict();

export const accountEmailSchema = z.string().trim().toLowerCase().email('Email tidak valid.').max(200);
export const verificationCodeSchema = z.string().trim().regex(/^\d{6}$/, 'Kode harus 6 digit angka.');

/** Minta kode ke email (verifikasi email akun, lupa password). */
export const emailCodeRequestSchema = z.object({ email: accountEmailSchema }).strict();
export const emailCodeConfirmSchema = z.object({ email: accountEmailSchema, code: verificationCodeSchema }).strict();

export const setAccountPasswordSchema = z
  .object({
    currentPassword: z.string().max(200).optional(),
    password: passwordSchema,
  })
  .strict();

/** Langkah 1 pendaftaran mandiri: email + password (akun baru dibuat di langkah akhir). */
export const registerStartSchema = z.object({ email: accountEmailSchema, password: passwordSchema }).strict();

export const CODE_PURPOSES = ['REGISTER', 'LOGIN', 'RESET'] as const;
export const resendCodeSchema = z.object({ email: accountEmailSchema, purpose: z.enum(CODE_PURPOSES) }).strict();
