import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { getCachedTenant, invalidateTenantCache, setCachedTenant } from '../src/lib/tenant-cache';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

type App = Awaited<ReturnType<typeof buildApp>>;

describe('cache tenant per slug', () => {
  let app: App;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  it('entri kedaluwarsa setelah TTL dan bisa diinvalidasi', () => {
    const tenant = { id: 'x', slug: 'cache-uji', status: 'ACTIVE' };
    setCachedTenant(tenant, 0);
    expect(getCachedTenant('cache-uji', 1_000)).toEqual(tenant);
    expect(getCachedTenant('cache-uji', 31_000)).toBeUndefined();
    setCachedTenant(tenant);
    invalidateTenantCache('cache-uji');
    expect(getCachedTenant('cache-uji')).toBeUndefined();
  });

  it('toko yang tidak ada -> 404 "tidak ditemukan" dan tidak di-cache', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/public/store',
      headers: { host: 'toko-tidak-ada-xyz.localhost' },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json<{ error: { message: string } }>().error.message).toContain('tidak ditemukan');
    expect(getCachedTenant('toko-tidak-ada-xyz')).toBeUndefined();
  });

  it('perubahan status lewat prismaAdmin langsung berlaku walau tenant sudah di-cache', async () => {
    const { slug, tenantId, call } = await tenantOnPlan(app, 'USAHA', tenantIds);
    expect((await call('GET', '/public/store')).status).toBe(200);
    expect(getCachedTenant(slug)?.status).toBe('ACTIVE');

    await prismaAdmin.tenant.update({ where: { id: tenantId }, data: { status: 'SUSPENDED' } });
    expect(getCachedTenant(slug)).toBeUndefined();
    expect((await call('GET', '/public/store')).status).toBe(403);

    await prismaAdmin.tenant.update({ where: { id: tenantId }, data: { status: 'ACTIVE' } });
    expect((await call('GET', '/public/store')).status).toBe(200);
  });
});
