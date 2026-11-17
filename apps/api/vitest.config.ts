import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    fileParallelism: false,
    include: ['test/**/*.test.ts'],
    globals: false,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://pos:pos@localhost:5432/pos?schema=public',
      JWT_SECRET: 'test-only-jwt-secret-at-least-32-characters',
      JWT_EXPIRES_IN: '1h',
      ADMIN_JWT_SECRET: 'test-only-admin-jwt-secret-at-least-32-chars',
      ADMIN_JWT_EXPIRES_IN: '15m',
      REFRESH_TOKEN_DAYS: '30',
      BASE_DOMAIN: process.env.BASE_DOMAIN ?? 'localhost',
      ADMIN_SUBDOMAIN: process.env.ADMIN_SUBDOMAIN ?? 'admin',
      TRUST_PROXY: 'false',
      CORS_ORIGIN: 'http://localhost:3000',
      PUBLIC_APP_URL: 'http://localhost:3000',
      LOG_LEVEL: 'silent',
    },
  },
});
