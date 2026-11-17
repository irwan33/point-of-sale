import { getTestDatabaseUrls } from './test-db-config';

const { databaseUrl, appDatabaseUrl, databaseName } = getTestDatabaseUrls();
const actual = new URL(databaseUrl).pathname.replace(/^\//, '');

if (!actual.endsWith('_test') || actual !== databaseName) {
  throw new Error('Tes API menolak berjalan di database non-tes.');
}

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = databaseUrl;
process.env.APP_DATABASE_URL = appDatabaseUrl;
