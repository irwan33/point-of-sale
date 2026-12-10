import { PrismaClient } from '@prisma/client';

import { withConnectionLimit } from './pool';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

// Samakan dengan PostgreSQL (READ COMMITTED); bawaan InnoDB adalah REPEATABLE READ.
export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl: withConnectionLimit(process.env.DATABASE_URL),
    transactionOptions: { isolationLevel: 'ReadCommitted' },
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export * from '@prisma/client';

export * from './pool';
export * from './tenant';
export * from './ingredient-cost';
