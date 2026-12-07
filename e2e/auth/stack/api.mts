/**
 * API untuk E2E login email: reset database `pos_e2e_test` (migrasi, RLS, seed) lalu jalankan server.
 * Dijalankan oleh webServer di playwright.auth.config.ts; env lengkap diatur di sana.
 */
process.env.TEST_DB_NAME = 'pos_e2e_test';

const { getTestDatabaseUrls } = await import('../../../apps/api/test/test-db-config');
const { default: resetDatabase } = await import('../../../apps/api/test/global-setup');

const { databaseUrl, appDatabaseUrl } = getTestDatabaseUrls();
resetDatabase();
process.env.DATABASE_URL = databaseUrl;
process.env.APP_DATABASE_URL = appDatabaseUrl;
await import('../../../apps/api/src/server');
