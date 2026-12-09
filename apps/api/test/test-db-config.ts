import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

export interface TestDatabaseUrls {
  databaseUrl: string;
  appDatabaseUrl: string;
  databaseName: string;
}

function withDatabaseName(url: string, databaseName: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${databaseName}`;
  return parsed.toString();
}

export function getTestDatabaseUrls(): TestDatabaseUrls {
  const sourceUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!sourceUrl) {
    throw new Error('TEST_DATABASE_URL atau DATABASE_URL wajib diisi untuk tes API.');
  }

  // Hosting cPanel memberi awalan nama database (mis. akun_postest): ambil dari TEST_DATABASE_URL bila ada.
  const urlName = process.env.TEST_DATABASE_URL
    ? new URL(process.env.TEST_DATABASE_URL).pathname.replace(/^\//, '')
    : undefined;
  const databaseName = process.env.TEST_DB_NAME ?? urlName ?? 'pos_test';
  if (!databaseName.endsWith('_test')) {
    throw new Error('Database tes wajib berakhiran _test.');
  }

  const databaseUrl = process.env.TEST_DATABASE_URL ?? withDatabaseName(sourceUrl, databaseName);
  const appDatabaseUrl = process.env.TEST_APP_DATABASE_URL || databaseUrl;
  const actualName = new URL(databaseUrl).pathname.replace(/^\//, '');

  if (actualName !== databaseName) {
    throw new Error(`Database tes tidak sesuai: ${actualName} != ${databaseName}.`);
  }

  return {
    databaseUrl,
    appDatabaseUrl,
    databaseName,
  };
}
