import { Prisma, prisma as prismaAdminClient, prismaTenant } from '@pos/db';

import { getTenantContext } from './tenant-context';

type ModelDelegate = Record<string, (args: unknown) => Promise<unknown>>;

type TenantTransactionOptions = {
  maxWait?: number;
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
};

export const prismaAdmin = prismaAdminClient;

const tenantClient = prismaTenant.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, operation, args }) {
        const tenantId = getTenantContext()?.tenantId;

        if (!tenantId) {
          throw new Error('Konteks tenant tidak tersedia untuk query database.');
        }

        return prismaTenant.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
          const delegate = (tx as unknown as Record<string, ModelDelegate>)[model];
          const handler = delegate?.[operation];

          if (!handler) {
            throw new Error(`Operasi Prisma tidak dikenal: ${model}.${operation}`);
          }

          return handler(args);
        });
      },
    },
  },
});

export const prisma = new Proxy(tenantClient, {
  get(target, property, receiver) {
    if (property === '$transaction') {
      return async (callback: unknown, options?: TenantTransactionOptions) => {
        const tenantId = getTenantContext()?.tenantId;

        if (!tenantId) {
          throw new Error('Konteks tenant tidak tersedia untuk transaksi database.');
        }

        if (typeof callback !== 'function') {
          throw new Error('Tenant client hanya mendukung transaksi callback.');
        }

        return prismaTenant.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
          return (callback as (client: Prisma.TransactionClient) => Promise<unknown>)(tx);
        }, options);
      };
    }

    return Reflect.get(target, property, receiver);
  },
}) as unknown as typeof prismaTenant;

export { Prisma };
