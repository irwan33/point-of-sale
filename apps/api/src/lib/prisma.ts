import { Prisma, prisma as prismaAdminClient, prismaTenant } from '@pos/db';

import { invalidateTenantCache } from './tenant-cache';
import { getTenantContext } from './tenant-context';

type TenantTransactionOptions = {
  maxWait?: number;
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
};
type Args = Record<string, unknown>;

const TENANT_WRITE_OPS = new Set([
  'create',
  'createMany',
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
]);

/** Klien admin; tulis ke tabel tenants mengosongkan cache tenant (status/slug langsung berlaku). */
export const prismaAdmin = prismaAdminClient.$extends({
  query: {
    tenant: {
      async $allOperations({ operation, args, query }) {
        const result = await query(args);
        if (TENANT_WRITE_OPS.has(operation)) invalidateTenantCache();
        return result;
      },
    },
  },
  // Extension query tidak mengubah bentuk API; tipe asli dipertahankan agar TransactionClient tetap cocok.
}) as unknown as typeof prismaAdminClient;

/**
 * Pengganti Row Level Security PostgreSQL (MariaDB tidak punya RLS): tabel yang dulu punya
 * kebijakan `tenant_isolation`/`tenant_self` kini difilter di sini. Setiap query lewat client
 * tenant mendapat syarat `tenant_id = konteks` (atau `id = konteks` untuk `tenants`), dan
 * penulisan dengan tenant lain ditolak. Query mentah ($queryRaw) dan relasi lewat include
 * tidak difilter; relasi mengikuti foreign key dari baris yang sudah difilter.
 */
export const TENANT_TABLES = [
  'audit_logs',
  'cash_counts',
  'categories',
  'channel_syncs',
  'consent_records',
  'device_tokens',
  'expenses',
  'fixed_assets',
  'holidays',
  'ingredient_units',
  'ingredients',
  'invoice_payments',
  'invoice_proofs',
  'invoices',
  'loan_installments',
  'loan_payments',
  'loans',
  'modifier_effects',
  'modifier_groups',
  'modifiers',
  'order_ingredients',
  'order_item_modifiers',
  'order_items',
  'order_sequences',
  'order_status_history',
  'orders',
  'other_incomes',
  'owner_equity_entries',
  'payments',
  'period_closes',
  'product_channels',
  'product_modifiers',
  'products',
  'purchase_items',
  'purchase_payments',
  'purchase_refunds',
  'purchases',
  'receipt_settings',
  'recipe_items',
  'scheduled_plan_changes',
  'service_requests',
  'shipping_handovers',
  'staff',
  'staff_identities',
  'stock_movements',
  'store_hours',
  'store_settings',
  'stores',
  'subscriptions',
  'suppliers',
  'table_sessions',
  'table_tokens',
  'tables',
  'tenant_notifications',
  'tenants',
] as const;

const tableByModel = new Map(
  Prisma.dmmf.datamodel.models.map((model) => [model.name, model.dbName ?? model.name]),
);
const scopedModels = new Set(
  [...tableByModel]
    .filter(([, table]) => (TENANT_TABLES as readonly string[]).includes(table))
    .map(([model]) => model),
);
if (scopedModels.size !== TENANT_TABLES.length) {
  throw new Error('Daftar tabel tenant tidak cocok dengan skema Prisma.');
}

const WHERE_OPS = new Set([
  'findMany',
  'findFirst',
  'findFirstOrThrow',
  'findUnique',
  'findUniqueOrThrow',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
  'upsert',
]);

function scopeFor(model: string, tenantId: string): Args {
  return model === 'Tenant' ? { id: tenantId } : { tenantId };
}

function withScope(where: unknown, scope: Args): Args {
  const base = (where ?? {}) as Args;
  const and = base.AND === undefined ? [] : Array.isArray(base.AND) ? base.AND : [base.AND];
  return { ...base, AND: [...and, scope] };
}

/** Tolak penulisan yang menyebut tenant lain di mana pun dalam data (termasuk nested create). */
export function assertSameTenant(
  value: unknown,
  tenantId: string,
  model: string,
  key?: string,
): void {
  if (Array.isArray(value)) {
    for (const item of value) assertSameTenant(item, tenantId, model, key);
    return;
  }
  if (
    !value ||
    typeof value !== 'object' ||
    value instanceof Date ||
    Prisma.Decimal.isDecimal(value)
  ) {
    if (key === 'tenantId' && value !== undefined && value !== tenantId) {
      throw new Error(`Penulisan ${model} ke tenant lain ditolak.`);
    }
    return;
  }
  for (const [childKey, child] of Object.entries(value as Args)) {
    if (childKey === 'tenant' && child && typeof child === 'object') {
      const connectId = ((child as Args).connect as Args | undefined)?.id;
      if (connectId !== undefined && connectId !== tenantId)
        throw new Error(`Penulisan ${model} ke tenant lain ditolak.`);
    }
    assertSameTenant(child, tenantId, model, childKey);
  }
}

export function scopeTenantArgs(
  model: string,
  operation: string,
  args: Args | undefined,
  tenantId: string,
): Args {
  const next: Args = { ...(args ?? {}) };
  if (scopedModels.has(model) && WHERE_OPS.has(operation))
    next.where = withScope(next.where, scopeFor(model, tenantId));
  for (const key of ['data', 'create', 'update'] as const) {
    if (next[key] !== undefined) assertSameTenant(next[key], tenantId, model);
  }
  if (
    model === 'Tenant' &&
    (operation === 'create' || operation === 'createMany' || operation === 'createManyAndReturn')
  ) {
    throw new Error('Client tenant tidak boleh membuat tenant baru.');
  }
  return next;
}

const tenantClient = prismaTenant.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const tenantId = getTenantContext()?.tenantId;

        if (!tenantId) {
          throw new Error('Konteks tenant tidak tersedia untuk query database.');
        }

        return query(scopeTenantArgs(model, operation, args as Args, tenantId) as typeof args);
      },
    },
  },
});

export const prisma = new Proxy(tenantClient, {
  get(target, property, receiver) {
    if (property === '$transaction') {
      return async (callback: unknown, options?: TenantTransactionOptions) => {
        if (!getTenantContext()?.tenantId) {
          throw new Error('Konteks tenant tidak tersedia untuk transaksi database.');
        }

        if (typeof callback !== 'function') {
          throw new Error('Tenant client hanya mendukung transaksi callback.');
        }

        // tx dari client yang sudah di-extend, jadi filter tenant juga berlaku di dalam transaksi.
        return (tenantClient as unknown as typeof prismaTenant).$transaction(
          callback as (client: Prisma.TransactionClient) => Promise<unknown>,
          options,
        );
      };
    }

    return Reflect.get(target, property, receiver);
  },
}) as unknown as typeof prismaTenant;

export { Prisma };
