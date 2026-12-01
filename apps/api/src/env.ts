import { parseDomainConfig, type DomainConfig } from '@pos/shared';
import { z } from 'zod';

import { createCaptchaVerifier } from './lib/captcha';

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
  GOOGLE_ISSUER: z.string().url().default('https://accounts.google.com'),
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_REDIRECT_URI: z.string().url().default('http://localhost:3000/api/v1/auth/google/callback'),
  AUTH_CENTRAL_URL: z.string().url().default('http://localhost:3000'),
  FAKE_OIDC_PROVIDER: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  FAKE_EMAIL_SENDER: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  FAKE_CAPTCHA: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  CAPTCHA_SECRET: z.string().default(''),
  CAPTCHA_SITEVERIFY_URL: z.string().url().default('https://challenges.cloudflare.com/turnstile/v0/siteverify'),
  // Kosong = hostname dari AUTH_CENTRAL_URL. Kunci uji Cloudflare selalu membalas hostname "example.com".
  CAPTCHA_HOSTNAME: z.string().trim().default(''),
  // Harus sama dengan data-action widget di /daftar/usaha. Kosong (hanya di luar produksi) melewati cek action.
  CAPTCHA_ACTION: z.string().trim().default('register'),
  CAPTCHA_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(5_000),
  SELF_SIGNUP_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  GOOGLE_LOGIN_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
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
  BILLING_JOB_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(60),
  INVOICE_DUE_DAYS: z.coerce.number().int().min(1).max(60).default(7),
  INVOICE_PERIOD_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  ENABLE_DEV_ROUTES: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

export type Env = z.infer<typeof envSchema> & { domain: DomainConfig };

let cachedEnv: Env | null = null;

export function assertNoFakeProviders(env: { NODE_ENV: string; FAKE_OIDC_PROVIDER: boolean; FAKE_EMAIL_SENDER: boolean }): void {
  if (env.NODE_ENV === 'production' && (env.FAKE_OIDC_PROVIDER || env.FAKE_EMAIL_SENDER)) {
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

export const GOOGLE_PRODUCTION_VARIABLES = [
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REDIRECT_URI',
  'AUTH_CENTRAL_URL',
  'BASE_DOMAIN',
] as const;

/** Di produksi login Google hanya hidup bila GOOGLE_LOGIN_ENABLED=true; dev dan tes selalu hidup. */
export function isGoogleLoginEnabled(env: { NODE_ENV: string; GOOGLE_LOGIN_ENABLED: boolean }): boolean {
  return env.NODE_ENV !== 'production' || env.GOOGLE_LOGIN_ENABLED;
}

/** Validasi saat start: produksi dengan login Google aktif wajib punya konfigurasi lengkap dan CAPTCHA sungguhan. */
export function assertGoogleLoginConfiguration(
  env: Parameters<typeof createCaptchaVerifier>[0] & { GOOGLE_LOGIN_ENABLED: boolean },
  raw: Record<string, string | undefined>,
): void {
  if (env.NODE_ENV !== 'production' || !env.GOOGLE_LOGIN_ENABLED) return;
  // Nilai default dev (localhost) tidak dihitung: variabel harus diisi eksplisit.
  const missing = GOOGLE_PRODUCTION_VARIABLES.filter((name) => !raw[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`Login Google aktif di produksi tetapi variabel kosong: ${missing.join(', ')}.`);
  }
  createCaptchaVerifier(env);
}

export function getEnv(): Env {
  if (!cachedEnv) {
    const parsed = envSchema.parse(process.env);
    assertNoFakeProviders(parsed);
    assertCaptchaConfiguration(parsed);
    assertGoogleLoginConfiguration(parsed, process.env);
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
