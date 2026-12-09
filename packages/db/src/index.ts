import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

// Samakan dengan PostgreSQL (READ COMMITTED); bawaan InnoDB adalah REPEATABLE READ.
export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({ transactionOptions: { isolationLevel: 'ReadCommitted' } });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export * from '@prisma/client';

export * from './tenant';
export * from './ingredient-cost';
