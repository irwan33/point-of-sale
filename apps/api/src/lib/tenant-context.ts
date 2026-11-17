import { AsyncLocalStorage } from 'node:async_hooks';

export interface TenantRequestContext {
  tenantId?: string;
  tenantSlug?: string;
  source?: 'host' | 'staff' | 'table' | 'public';
}

const storage = new AsyncLocalStorage<TenantRequestContext>();

export function setTenantContext(context: TenantRequestContext): void {
  storage.enterWith(context);
}

export function getTenantContext(): TenantRequestContext | undefined {
  return storage.getStore();
}

export function runWithTenantContext<T>(context: TenantRequestContext, callback: () => T): T {
  return storage.run(context, callback);
}
