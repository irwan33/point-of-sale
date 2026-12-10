import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { createTenant } from '../src/lib/tenant-provisioning';
import { deleteTenants } from './helpers/delete-tenants';

describe('tagihan langganan per bulan di Tagihan & Langganan', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];
  let identityId = '';
  const staffByKey: Record<string, string> = {};
  const slugByKey: Record<string, string> = {};

  async function business(key: string, role: 'OWNER' | 'MANAGER', state: 'trial' | 'active' | 'trial-ended') {
    const slug = `tagih-${key}-${randomUUID().slice(0, 6)}`;
    const plan = await prismaAdmin.plan.findUniqueOrThrow({ where: { code: 'USAHA' } });
    const created = await prismaAdmin.$transaction((tx) => createTenant(tx, { name: `Usaha ${key}`, slug, ownerName: 'Pemilik', planId: plan.id }));
    tenantIds.push(created.tenant.id);
    if (state === 'active') await prismaAdmin.tenant.update({ where: { id: created.tenant.id }, data: { status: 'ACTIVE' } });
    if (state === 'trial-ended') await prismaAdmin.tenant.update({ where: { id: created.tenant.id }, data: { trialEndsAt: new Date(Date.now() - 60_000) } });
    const staffId =
      role === 'OWNER'
        ? created.ownerId
        : (await prismaAdmin.staff.create({ data: { tenantId: created.tenant.id, storeId: created.storeId, name: 'Manajer', role: 'MANAGER', pinHash: 'x' } })).id;
    await prismaAdmin.staffIdentity.create({ data: { tenantId: created.tenant.id, staffId, identityId } });
    staffByKey[key] = staffId;
    slugByKey[key] = slug;
  }

  async function request(key: string) {
    const staff = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: staffByKey[key]! } });
    const token = app.jwt.sign({ sub: staff.id, tenantId: staff.tenantId, storeId: staff.storeId, name: staff.name, role: staff.role, sv: staff.sessionVersion });
    return app.inject({ method: 'GET', url: '/api/v1/billing/overview', headers: { host: `${slugByKey[key]}.localhost`, authorization: `Bearer ${token}` } });
  }

  async function overview(key: string) {
    const res = await request(key);
    expect(res.statusCode).toBe(200);
    return res.json().data.subscriptionBill as { total: number; businesses: Array<{ slug: string; amount: number; trialEndsAt: string | null; current: boolean }> };
  }

  beforeAll(async () => {
    app = await buildApp();
    identityId = (await prismaAdmin.accountIdentity.create({ data: { email: `tagih-${randomUUID()}@example.com`, emailVerified: true, name: 'Pemilik' } })).id;
    await business('trial', 'OWNER', 'trial');
    await business('aktif', 'OWNER', 'active');
    await business('habis', 'OWNER', 'trial-ended');
    await business('manajer', 'MANAGER', 'active');
  });

  afterAll(async () => {
    await prismaAdmin.staffIdentity.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prismaAdmin.accountIdentity.deleteMany({ where: { id: identityId } });
    await deleteTenants({ id: { in: tenantIds } });
    await app.close();
  });

  it('pemilik: usaha trial Rp0, usaha aktif dan trial habis Rp50.000 per usaha; usaha tempat ia manajer tidak dihitung', async () => {
    const bill = await overview('trial');
    const amount = (key: string) => bill.businesses.find((item) => item.slug === slugByKey[key]);
    expect(bill.businesses).toHaveLength(3);
    expect(amount('trial')).toMatchObject({ current: true, amount: 0 });
    expect(amount('trial')!.trialEndsAt).not.toBeNull();
    expect(amount('aktif')).toMatchObject({ amount: 50_000, trialEndsAt: null });
    expect(amount('habis')).toMatchObject({ amount: 50_000, trialEndsAt: null });
    expect(amount('manajer')).toBeUndefined();
    expect(bill.total).toBe(100_000);
  });

  it('manajer tidak dapat membuka tagihan (khusus pemilik)', async () => {
    expect((await request('manajer')).statusCode).toBe(403);
  });
});
