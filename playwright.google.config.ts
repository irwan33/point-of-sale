import { defineConfig, devices } from '@playwright/test';

import { CENTRAL, PORTS } from './e2e/google/stack/ports';

/**
 * E2E alur Google di browser: penyedia OIDC palsu, CAPTCHA palsu, pengirim email palsu.
 * SELF_SIGNUP_ENABLED hanya dinyalakan di env tes ini; instance web/landing kedua menjalankannya mati.
 * Prasyarat: `pnpm build` (web, landing) dan PostgreSQL dari DATABASE_URL di .env.
 */
const redirectUri = `${CENTRAL}/api/v1/auth/google/callback`;
const shared = { BASE_DOMAIN: 'localhost', NEXT_PUBLIC_BASE_DOMAIN: 'localhost', AUTH_CENTRAL_URL: CENTRAL };

const apiEnv = {
  ...shared,
  NODE_ENV: 'test',
  API_HOST: '0.0.0.0',
  API_PORT: String(PORTS.api),
  TRUST_PROXY: 'true',
  COOKIE_SECURE: 'false',
  CORS_ORIGIN: CENTRAL,
  PUBLIC_APP_URL: CENTRAL,
  GOOGLE_ISSUER: `http://127.0.0.1:${PORTS.oidc}`,
  GOOGLE_CLIENT_ID: 'fake-client',
  GOOGLE_CLIENT_SECRET: 'fake-secret',
  GOOGLE_REDIRECT_URI: redirectUri,
  FAKE_OIDC_PROVIDER: 'true',
  FAKE_EMAIL_SENDER: 'true',
  FAKE_CAPTCHA: 'true',
  SELF_SIGNUP_ENABLED: 'true',
  BILLING_JOB_ENABLED: 'false',
  // Rute dev hanya untuk membaca kotak keluar email palsu (tautan lupa password).
  ENABLE_DEV_ROUTES: 'true',
  AUTH_RATE_LIMIT_MAX: '100',
  RATE_LIMIT_MAX: '2000',
  LOG_LEVEL: 'warn',
};

const nextEnv = (port: number, signup: boolean, central = CENTRAL) => ({
  ...shared,
  AUTH_CENTRAL_URL: central,
  API_INTERNAL_URL: `http://localhost:${PORTS.api}`,
  SELF_SIGNUP_ENABLED: signup ? 'true' : 'false',
  FAKE_CAPTCHA: 'true',
  PORT: String(port),
});

export default defineConfig({
  testDir: './e2e/google',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: CENTRAL,
    launchOptions: { args: ['--host-resolver-rules=MAP *.localhost 127.0.0.1'] },
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: [
    {
      command: 'pnpm --filter @pos/api exec tsx test/oidc/serve.ts',
      url: `http://127.0.0.1:${PORTS.oidc}/.well-known/openid-configuration`,
      env: { FAKE_OIDC_PORT: String(PORTS.oidc), FAKE_OIDC_CONTROL_PORT: String(PORTS.oidcControl), GOOGLE_REDIRECT_URI: redirectUri },
      reuseExistingServer: false,
    },
    {
      command: 'pnpm --filter @pos/api exec tsx ../../e2e/google/stack/api.mts',
      url: `http://127.0.0.1:${PORTS.api}/health`,
      env: apiEnv,
      timeout: 180_000,
      reuseExistingServer: false,
    },
    { command: `pnpm --filter @pos/web exec next start -p ${PORTS.web}`, port: PORTS.web, env: nextEnv(PORTS.web, true), reuseExistingServer: false },
    {
      command: `pnpm --filter @pos/web exec next start -p ${PORTS.webSignupOff}`,
      port: PORTS.webSignupOff,
      env: nextEnv(PORTS.webSignupOff, false, `http://localhost:${PORTS.webSignupOff}`),
      reuseExistingServer: false,
    },
    { command: `pnpm --filter @pos/landing exec next start -p ${PORTS.landing}`, port: PORTS.landing, env: nextEnv(PORTS.landing, true), reuseExistingServer: false },
    {
      command: `pnpm --filter @pos/landing exec next start -p ${PORTS.landingSignupOff}`,
      port: PORTS.landingSignupOff,
      env: nextEnv(PORTS.landingSignupOff, false),
      reuseExistingServer: false,
    },
    {
      command: 'node scripts/dev-proxy.mjs',
      port: PORTS.proxy,
      env: {
        BASE_DOMAIN: 'localhost',
        PROXY_PORT: String(PORTS.proxy),
        API_PORT: String(PORTS.api),
        POS_WEB_PORT: String(PORTS.web),
        ADMIN_WEB_PORT: '3200',
      },
      reuseExistingServer: false,
    },
  ],
});
