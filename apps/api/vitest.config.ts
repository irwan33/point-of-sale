import { defineConfig } from 'vitest/config';

import { getTestDatabaseUrls } from './test/test-db-config';

export default defineConfig(() => {
  const { databaseUrl, appDatabaseUrl } = getTestDatabaseUrls();

  return {
    test: {
      environment: 'node',
      fileParallelism: false,
      globalSetup: ['test/global-setup.ts'],
      setupFiles: ['test/setup-env.ts'],
      include: ['test/**/*.test.ts'],
      globals: false,
      env: {
        NODE_ENV: 'test',
        DATABASE_URL: databaseUrl,
        APP_DATABASE_URL: appDatabaseUrl,
        JWT_SECRET: 'test-only-jwt-secret-at-least-32-characters',
        JWT_EXPIRES_IN: '1h',
        ADMIN_JWT_SECRET: 'test-only-admin-jwt-secret-at-least-32-chars',
        ADMIN_JWT_EXPIRES_IN: '15m',
        REFRESH_TOKEN_DAYS: '30',
        AUTH_RATE_LIMIT_MAX: '100',
        BASE_DOMAIN: process.env.BASE_DOMAIN ?? 'localhost',
        ADMIN_SUBDOMAIN: process.env.ADMIN_SUBDOMAIN ?? 'admin',
        TRUST_PROXY: 'false',
        CORS_ORIGIN: 'http://localhost:3000',
        PUBLIC_APP_URL: 'http://localhost:3000',
        LOG_LEVEL: 'silent',
        SELF_SIGNUP_ENABLED: 'true',
      },
    },
  };
});
