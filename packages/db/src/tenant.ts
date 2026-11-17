import { PrismaClient } from '@prisma/client';
import type { Prisma } from '@prisma/client';

const databaseUrl = process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL;
const globalForTenant = globalThis as unknown as {
  prismaTenant?: PrismaClient;
};

export const prismaTenant =
  globalForTenant.prismaTenant ??
  new PrismaClient({
    datasources: {
      db: { url: databaseUrl },
    },
  });

if (process.env.NODE_ENV !== 'production') {
  globalForTenant.prismaTenant = prismaTenant;
}

export async function withTenant<T>(
  tenantId: string,
  callback: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prismaTenant.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    return callback(tx);
  });
}
