import { parseDomainConfig, type DomainConfig } from '@pos/shared';
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().min(1).default('0.0.0.0'),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(4_000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET minimal 32 karakter'),
  JWT_EXPIRES_IN: z.string().min(1).default('12h'),
  ADMIN_JWT_SECRET: z.string().min(32, 'ADMIN_JWT_SECRET minimal 32 karakter'),
  ADMIN_JWT_EXPIRES_IN: z.string().min(1).default('15m'),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  CORS_ORIGIN: z.string().default(''),
  AUTH_CENTRAL_URL: z.string().url().default('http://localhost:3000'),
  FAKE_EMAIL_SENDER: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  // SMTP: wajib di produksi (divalidasi saat start); di dev/tes kosong = kotak keluar palsu di memori.
  SMTP_HOST: z.string().trim().default(''),
  SMTP_PORT: z.coerce.number().int().min(1).max(65_535).default(587),
  SMTP_SECURE: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  SMTP_FROM: z.string().trim().default(''),
  // Kunci HMAC kode verifikasi. Wajib di produksi; dev/tes memakai turunan JWT_SECRET bila kosong.
  VERIFICATION_CODE_KEY: z.string().default(''),
  FAKE_CAPTCHA: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  CAPTCHA_SECRET: z.string().default(''),
  CAPTCHA_SITEVERIFY_URL: z.string().url().default('https://challenges.cloudflare.com/turnstile/v0/siteverify'),
  // Kosong = hostname dari AUTH_CENTRAL_URL. Kunci uji Cloudflare selalu membalas hostname "example.com".
  CAPTCHA_HOSTNAME: z.string().trim().default(''),
  // Harus sama dengan data-action widget di /daftar/usaha. Kosong (hanya di luar produksi) melewati cek action.
  CAPTCHA_ACTION: z.string().trim().default('register'),
  CAPTCHA_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(5_000),
  SELF_SIGNUP_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(300),
  RATE_LIMIT_WINDOW: z.string().min(1).default('1 minute'),
  JSON_BODY_LIMIT_BYTES: z.coerce.number().int().min(1024).max(5_000_000).default(2_500_000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(5),
  STORAGE_DIR: z.string().trim().min(1).default('storage'),
  BILLING_JOB_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  // Token header x-token untuk POST /internal/run-billing (Cron Job); kosong = rute mati.
  BILLING_CRON_TOKEN: z
    .string()
    .trim()
    .default('')
    .refine((value) => value === '' || value.length >= 32, 'BILLING_CRON_TOKEN minimal 32 karakter'),
  BILLING_JOB_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(60),
  INVOICE_DUE_DAYS: z.coerce.number().int().min(1).max(60).default(7),
  INVOICE_PERIOD_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  // Path file JSON service account Firebase (di luar repo). Kosong: push mati di produksi, palsu di dev/tes.
  FCM_SERVICE_ACCOUNT_PATH: z.string().trim().default(''),
  ENABLE_DEV_ROUTES: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

export type Env = z.infer<typeof envSchema> & { domain: DomainConfig };

let cachedEnv: Env | null = null;

export function assertNoFakeProviders(env: { NODE_ENV: string; FAKE_EMAIL_SENDER: boolean }): void {
  if (env.NODE_ENV === 'production' && env.FAKE_EMAIL_SENDER) {
    throw new Error('Penyedia palsu tidak boleh diaktifkan di produksi.');
  }
}

export function assertCaptchaConfiguration(env: {
  NODE_ENV: string;
  FAKE_CAPTCHA: boolean;
  CAPTCHA_SECRET: string;
  CAPTCHA_ACTION: string;
}): void {
  if (env.NODE_ENV !== 'production') return;
  if (env.FAKE_CAPTCHA) {
    throw new Error('CAPTCHA palsu tidak boleh diaktifkan di produksi.');
  }
  if (!env.CAPTCHA_SECRET.trim()) {
    throw new Error('CAPTCHA_SECRET wajib diisi untuk Cloudflare Turnstile di produksi.');
  }
  if (!env.CAPTCHA_ACTION) {
    throw new Error('CAPTCHA_ACTION wajib diisi di produksi.');
  }
}

/** Produksi: SMTP lengkap dan kunci HMAC kode verifikasi terpisah wajib ada sebelum API menerima permintaan. */
export function assertEmailConfiguration(env: {
  NODE_ENV: string;
  SMTP_HOST: string;
  SMTP_FROM: string;
  SMTP_USER: string;
  SMTP_PASS: string;
  VERIFICATION_CODE_KEY: string;
}): void {
  if (env.NODE_ENV !== 'production') return;
  const missing = (['SMTP_HOST', 'SMTP_FROM'] as const).filter((name) => !env[name]);
  if (missing.length > 0) throw new Error(`Konfigurasi SMTP produksi kosong: ${missing.join(', ')}.`);
  if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASS)) throw new Error('SMTP_USER dan SMTP_PASS harus diisi berdua.');
  if (env.VERIFICATION_CODE_KEY.length < 32) throw new Error('VERIFICATION_CODE_KEY minimal 32 karakter di produksi.');
}

export function getEnv(): Env {
  if (!cachedEnv) {
    const parsed = envSchema.parse(process.env);
    assertNoFakeProviders(parsed);
    assertCaptchaConfiguration(parsed);
    assertEmailConfiguration(parsed);
    cachedEnv = {
      ...parsed,
      domain: parseDomainConfig(process.env),
    };
  }

  return cachedEnv;
}

export function getDomainConfig(): DomainConfig {
  return getEnv().domain;
}

export function getCorsOrigins(): string[] {
  return getEnv()
    .CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => Boolean(origin) && origin !== '*');
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
