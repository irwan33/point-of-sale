import { PrismaClient } from '@prisma/client';

import { withConnectionLimit } from './pool';

const databaseUrl = withConnectionLimit(process.env.APP_DATABASE_URL || process.env.DATABASE_URL);
const globalForTenant = globalThis as unknown as {
  prismaTenant?: PrismaClient;
};

/** Client untuk query tenant; filter tenant dipasang di apps/api/src/lib/prisma.ts (pengganti RLS). */
export const prismaTenant =
  globalForTenant.prismaTenant ??
  new PrismaClient({
    datasources: {
      db: { url: databaseUrl },
    },
    // Samakan dengan PostgreSQL (READ COMMITTED); bawaan InnoDB adalah REPEATABLE READ.
    transactionOptions: { isolationLevel: 'ReadCommitted' },
  });

if (process.env.NODE_ENV !== 'production') {
  globalForTenant.prismaTenant = prismaTenant;
}
