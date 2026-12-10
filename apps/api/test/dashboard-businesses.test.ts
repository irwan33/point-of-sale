import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { createTenant } from '../src/lib/tenant-provisioning';
import { deleteTenants } from './helpers/delete-tenants';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

describe('omset semua usaha milik pemilik (beranda)', () => {
  let app: TestApp;
  const tenantIds: string[] = [];
  let identityId = '';
  const owners: Record<string, { staffId: string; storeId: string; slug: string; tenantId: string }> = {};

  async function business(key: string, role: 'OWNER' | 'MANAGER' | null, revenue: number[]) {
    const slug = `omset-${key}-${randomUUID().slice(0, 6)}`;
    const plan = await prismaAdmin.plan.findUniqueOrThrow({ where: { code: 'USAHA' } });
    const created = await prismaAdmin.$transaction((tx) => createTenant(tx, { name: `Usaha ${key}`, slug, ownerName: 'Pemilik', planId: plan.id }));
    tenantIds.push(created.tenant.id);
    let staffId = created.ownerId;
    if (role === 'MANAGER') {
      staffId = (await prismaAdmin.staff.create({ data: { tenantId: created.tenant.id, storeId: created.storeId, name: 'Manajer', role: 'MANAGER', pinHash: 'x' } })).id;
    }
    if (role) await prismaAdmin.staffIdentity.create({ data: { tenantId: created.tenant.id, staffId, identityId } });
    for (const [index, total] of revenue.entries()) {
      // Semua pesanan lunas dibuat sekarang (masuk hari ini dan bulan ini); pesanan batal di bawah tidak dihitung.
      const createdAt = new Date();
      await prismaAdmin.order.create({
        data: {
          tenantId: created.tenant.id,
          storeId: created.storeId,
          orderNo: `OMS-${key}-${index}-${randomUUID().slice(0, 4)}`,
          idempotencyKey: `IDEM-${randomUUID()}`,
          channel: 'POS',
          type: 'TAKEAWAY',
          subtotal: total,
          total,
          hppAmount: 0,
          status: 'CONFIRMED',
          paymentStatus: 'PAID',
          createdAt,
        },
      });
    }
    await prismaAdmin.order.create({
      data: {
        tenantId: created.tenant.id,
        storeId: created.storeId,
        orderNo: `OMS-${key}-X-${randomUUID().slice(0, 4)}`,
        idempotencyKey: `IDEM-${randomUUID()}`,
        channel: 'POS',
        type: 'TAKEAWAY',
        subtotal: 999_000,
        total: 999_000,
        hppAmount: 0,
        status: 'CANCELLED',
        paymentStatus: 'PAID',
      },
    });
    owners[key] = { staffId, storeId: created.storeId, slug, tenantId: created.tenant.id };
  }

  async function get(key: string) {
    const { staffId, slug } = owners[key]!;
    const { tenantId, storeId, name, role, sessionVersion } = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: staffId } });
    const token = app.jwt.sign({ sub: staffId, tenantId, storeId, name, role, sv: sessionVersion });
    return app.inject({ method: 'GET', url: '/api/v1/dashboard/businesses', headers: { host: `${slug}.localhost`, authorization: `Bearer ${token}` } });
  }

  beforeAll(async () => {
    app = await buildApp();
    identityId = (await prismaAdmin.accountIdentity.create({ data: { email: `omset-${randomUUID()}@example.com`, emailVerified: true, name: 'Pemilik' } })).id;
    await business('a', 'OWNER', [100_000, 20_000]);
    await business('b', 'OWNER', [50_000]);
    await business('m', 'MANAGER', [700_000]);
    identityId = (await prismaAdmin.accountIdentity.create({ data: { email: `omset-${randomUUID()}@example.com`, emailVerified: true, name: 'Lain' } })).id;
    await business('lain', 'OWNER', [300_000]);
  });

  afterAll(async () => {
    const links = await prismaAdmin.staffIdentity.findMany({ where: { tenantId: { in: tenantIds } }, select: { identityId: true } });
    await prismaAdmin.staffIdentity.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prismaAdmin.accountIdentity.deleteMany({ where: { id: { in: links.map((link) => link.identityId) } } });
    await prismaAdmin.order.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await deleteTenants({ id: { in: tenantIds } });
    await app.close();
  });

  it('pemilik melihat total dan per usaha hanya untuk usaha yang ia miliki (bukan usaha tempat ia manajer atau milik orang lain)', async () => {
    const response = await get('a');
    expect(response.statusCode).toBe(200);
    const data = response.json().data;
    expect(data.businesses.map((item: { slug: string }) => item.slug)).toEqual([owners.a!.slug, owners.b!.slug]);
    expect(data.businesses[0]).toMatchObject({ current: true, revenueToday: 120_000, revenueMonth: 120_000, paidToday: 2, outlets: 1 });
    expect(data.businesses[1]).toMatchObject({ current: false, revenueToday: 50_000, revenueMonth: 50_000 });
    expect(data.totalToday).toBe(170_000);
    expect(data.totalMonth).toBe(170_000);
  });

  it('manajer ditolak 403; pemilik tanpa tautan akun hanya melihat usahanya sendiri', async () => {
    expect((await get('m')).statusCode).toBe(403);
    await prismaAdmin.staffIdentity.deleteMany({ where: { tenantId: owners.lain!.tenantId } });
    const alone = (await get('lain')).json().data;
    expect(alone.businesses).toHaveLength(1);
    expect(alone.totalToday).toBe(300_000);
  });
});
