import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { Prisma } from '@pos/db';

import { getTestDatabaseUrls } from './test-db-config';

const prismaBin = fileURLToPath(
  new URL('../../../packages/db/node_modules/.bin/prisma', import.meta.url),
);
const tsxBin = fileURLToPath(
  new URL('../../../packages/db/node_modules/.bin/tsx', import.meta.url),
);
const dbDir = fileURLToPath(new URL('../../../packages/db/', import.meta.url));

/**
 * Kosongkan database tes tanpa DROP/CREATE DATABASE (hosting cPanel tidak mengizinkan membuat
 * database lewat SQL): hapus semua tabel skema dan riwayat migrasi dalam satu sesi.
 */
function resetScript(): string {
  const tables = Prisma.dmmf.datamodel.models.map((model) => model.dbName ?? model.name);
  const drops = [...tables, '_prisma_migrations'].map(
    (table) => `DROP TABLE IF EXISTS \`${table}\`;`,
  );
  return ['SET FOREIGN_KEY_CHECKS = 0;', ...drops, 'SET FOREIGN_KEY_CHECKS = 1;'].join('\n');
}

export default function setup(): void {
  const { databaseUrl, appDatabaseUrl, databaseName } = getTestDatabaseUrls();

  if (!databaseName.endsWith('_test')) {
    throw new Error('Reset database tes dibatalkan: nama database bukan _test.');
  }

  const env = {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    APP_DATABASE_URL: appDatabaseUrl,
  };

  execFileSync(prismaBin, ['db', 'execute', '--stdin', '--url', databaseUrl], {
    cwd: dbDir,
    env,
    input: resetScript(),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  execFileSync(prismaBin, ['migrate', 'deploy'], { cwd: dbDir, env, stdio: 'pipe' });
  execFileSync(tsxBin, ['prisma/seed.ts'], { cwd: dbDir, env, stdio: 'inherit' });
  process.stdout.write(`Database tes ${databaseName} siap.\n`);
}
