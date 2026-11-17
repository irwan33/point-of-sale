import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { getTestDatabaseUrls } from './test-db-config';

const prismaBin = fileURLToPath(
  new URL('../../../packages/db/node_modules/.bin/prisma', import.meta.url),
);
const tsxBin = fileURLToPath(
  new URL('../../../packages/db/node_modules/.bin/tsx', import.meta.url),
);
const dbDir = fileURLToPath(new URL('../../../packages/db/', import.meta.url));

export default function setup(): void {
  const { adminUrl, databaseUrl, appDatabaseUrl, databaseName } = getTestDatabaseUrls();

  if (!databaseName.endsWith('_test')) {
    throw new Error('Reset database tes dibatalkan: nama database bukan _test.');
  }

  execFileSync('psql', [
    adminUrl,
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${databaseName}' AND pid <> pg_backend_pid()`,
  ]);
  execFileSync('psql', [
    adminUrl,
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    `DROP DATABASE IF EXISTS ${databaseName}`,
  ]);
  execFileSync('psql', [
    adminUrl,
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    `CREATE DATABASE ${databaseName}`,
  ]);

  const env = {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    APP_DATABASE_URL: appDatabaseUrl,
    POSTGRES_DB: databaseName,
  };

  execFileSync(prismaBin, ['migrate', 'deploy'], { cwd: dbDir, env, stdio: 'pipe' });
  execFileSync(tsxBin, ['prisma/setup-rls.ts'], { cwd: dbDir, env, stdio: 'pipe' });
  execFileSync(tsxBin, ['prisma/seed.ts'], { cwd: dbDir, env, stdio: 'inherit' });
  process.stdout.write(`Database tes ${databaseName} siap.\n`);
}
