import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

const DAY = 86_400_000;

describe('Admin memperpanjang trial dengan jumlah hari', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let adminToken = '';
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/login',
      headers: { host: 'admin.localhost' },
      payload: { email: process.env.ADMIN_BOOTSTRAP_EMAIL, password: process.env.ADMIN_BOOTSTRAP_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    adminToken = login.json().data.accessToken as string;
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  const extend = (id: string, days: number) =>
    app.inject({
      method: 'POST',
      url: `/api/v1/admin/tenants/${id}/extend`,
      headers: { host: 'admin.localhost', authorization: `Bearer ${adminToken}` },
      payload: { days },
    });

  async function trialTenant(status: 'TRIAL' | 'OVERDUE', end: Date, trialEndsAt: Date | null = end) {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    await prismaAdmin.tenant.update({ where: { id: shop.tenantId }, data: { status, trialEndsAt } });
    await prismaAdmin.subscription.update({ where: { tenantId: shop.tenantId }, data: { currentPeriodEnd: end } });
    return shop;
  }

  it('trial yang masih berjalan maju 14 hari dari akhir trial', async () => {
    const end = new Date(Date.now() + 3 * DAY);
    const shop = await trialTenant('TRIAL', end);
    const res = await extend(shop.tenantId, 14);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().data.status).toBe('TRIAL');
    expect(new Date(res.json().data.subscriptionEndsAt).getTime()).toBe(end.getTime() + 14 * DAY);
  });

  it('trial yang habis (Jatuh tempo, belum pernah bayar) kembali ke Uji coba selama 14 hari dari sekarang', async () => {
    const shop = await trialTenant('OVERDUE', new Date(Date.now() - 2 * DAY));
    const before = Date.now();
    const res = await extend(shop.tenantId, 14);
    expect(res.statusCode, res.body).toBe(200);
    const data = res.json().data;
    expect(data.status).toBe('TRIAL');
    const endsAt = new Date(data.subscriptionEndsAt).getTime();
    expect(endsAt).toBeGreaterThanOrEqual(before + 14 * DAY);
    expect(endsAt).toBeLessThan(before + 14 * DAY + 60_000);
    const sub = await prismaAdmin.subscription.findUniqueOrThrow({ where: { tenantId: shop.tenantId } });
    expect(sub.currentPeriodEnd.getTime()).toBe(endsAt);
  });

  it('Jatuh tempo tanpa tanggal trial tersimpan dan belum pernah bayar juga kembali ke Uji coba', async () => {
    const shop = await trialTenant('OVERDUE', new Date(Date.now() - 3 * DAY), null);
    const res = await extend(shop.tenantId, 14);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().data.status).toBe('TRIAL');
    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { id: shop.tenantId } });
    expect(tenant.trialEndsAt?.getTime()).toBe(new Date(res.json().data.subscriptionEndsAt).getTime());
  });

  it('toko yang pernah bayar tetap Jatuh tempo; hanya masa langganan yang maju', async () => {
    const shop = await trialTenant('OVERDUE', new Date(Date.now() - 40 * DAY));
    const sub = await prismaAdmin.subscription.findUniqueOrThrow({ where: { tenantId: shop.tenantId }, include: { plan: true } });
    const now = new Date();
    await prismaAdmin.invoice.create({
      data: {
        invoiceNo: `T-${shop.tenantId.slice(0, 8)}`,
        tenantId: shop.tenantId,
        planId: sub.planId,
        planName: sub.plan.name,
        periodStart: now,
        periodEnd: now,
        dueAt: now,
        baseAmount: 50000,
        uniqueCode: 1,
        totalAmount: 50001,
        status: 'PAID',
      },
    });
    const res = await extend(shop.tenantId, 14);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().data.status).toBe('OVERDUE');
  });

  it('jumlah hari di luar 1-365 ditolak', async () => {
    const shop = await trialTenant('TRIAL', new Date(Date.now() + DAY));
    expect((await extend(shop.tenantId, 0)).statusCode).toBe(400);
    expect((await extend(shop.tenantId, 366)).statusCode).toBe(400);
  });
});
