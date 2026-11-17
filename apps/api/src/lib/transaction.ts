import { Prisma } from '@pos/db';

import { prisma } from './prisma';

export async function withSerializableRetry<T>(
  callback: (tx: Prisma.TransactionClient) => Promise<T>,
  retries = 3,
): Promise<T> {
  let lastError: unknown = null;

  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      return await prisma.$transaction(callback, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 15_000,
        maxWait: 5_000,
      });
    } catch (error) {
      lastError = error;

      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2034') {
        throw error;
      }
    }
  }

  throw lastError ?? new Error('Transaksi gagal setelah beberapa percobaan.');
}

export async function lockIngredients(
  tx: Prisma.TransactionClient,
  ingredientIds: readonly string[],
): Promise<void> {
  if (ingredientIds.length === 0) {
    return;
  }

  const ids = [...ingredientIds].sort();
  const fragments = ids.map((id) => Prisma.sql`${id}::uuid`);

  await tx.$queryRaw(
    Prisma.sql`SELECT "id" FROM "ingredients" WHERE "id" IN (${Prisma.join(fragments)}) FOR UPDATE`,
  );
}

export async function withTenantLimitLock<T>(
  tenantId: string,
  callback: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return withSerializableRetry(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "tenants" WHERE "id" = ${tenantId}::uuid FOR UPDATE`;
    return callback(tx);
  });
}
