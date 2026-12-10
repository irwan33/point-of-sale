import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { clearEntitlementsCache } from '../src/lib/entitlements';
import { prismaAdmin } from '../src/lib/prisma';
import { createTenant } from '../src/lib/tenant-provisioning';
import { deleteTenants } from './helpers/delete-tenants';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

describe('tenant tanpa subscription (data lama)', () => {
  let app: TestApp;
  let slug = '';
  let tenantId = '';
  let bearer = '';

  beforeAll(async () => {
    app = await buildApp();
    slug = `nosub-${randomUUID().slice(0, 8)}`;
    const plan = await prismaAdmin.plan.findUniqueOrThrow({ where: { code: 'USAHA' } });
    const created = await prismaAdmin.$transaction((tx) =>
      createTenant(tx, { name: 'Tanpa Sub', slug, ownerName: 'Pemilik', planId: plan.id }),
    );
    tenantId = created.tenant.id;
    await prismaAdmin.subscription.delete({ where: { tenantId } });
    clearEntitlementsCache(tenantId);
    const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: created.ownerId } });
    const { id, storeId, name, role, sessionVersion } = owner;
    bearer = `Bearer ${app.jwt.sign({ sub: id, tenantId, storeId, name, role, sv: sessionVersion })}`;
  });

  afterAll(async () => {
    await deleteTenants({ id: tenantId });
    await app.close();
  });

  it('POST /staff membalas 402 subscription_required, bukan 500', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/staff',
      headers: { host: `${slug}.localhost`, authorization: bearer },
      payload: { name: 'Kasir Baru', role: 'CASHIER', pin: '7395' },
    });
    expect(response.statusCode).toBe(402);
    expect(response.json().error.code).toBe('subscription_required');
    expect(await prismaAdmin.staff.count({ where: { tenantId } })).toBe(1);
  });

  it('laporan HPP produk membalas 402 subscription_required, bukan 500', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${randomUUID()}/hpp`,
      headers: { host: `${slug}.localhost`, authorization: bearer },
    });
    expect(response.statusCode).toBe(402);
    expect(response.json().error.code).toBe('subscription_required');
  });
});
