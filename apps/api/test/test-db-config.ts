import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

export interface TestDatabaseUrls {
  adminUrl: string;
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

  const databaseName = process.env.TEST_DB_NAME ?? 'pos_test';
  if (!databaseName.endsWith('_test')) {
    throw new Error('Database tes wajib berakhiran _test.');
  }

  const databaseUrl = process.env.TEST_DATABASE_URL ?? withDatabaseName(sourceUrl, databaseName);
  const appSource = process.env.TEST_APP_DATABASE_URL ?? process.env.APP_DATABASE_URL ?? databaseUrl;
  const appDatabaseUrl =
    process.env.TEST_APP_DATABASE_URL ?? withDatabaseName(appSource, databaseName);
  const actualName = new URL(databaseUrl).pathname.replace(/^\//, '');

  if (actualName !== databaseName) {
    throw new Error(`Database tes tidak sesuai: ${actualName} != ${databaseName}.`);
  }

  return {
    adminUrl: new URL(sourceUrl).toString().split('?')[0]!,
    databaseUrl,
    appDatabaseUrl,
    databaseName,
  };
}
