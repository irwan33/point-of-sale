import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { createIngredientWithCost } from '@pos/db';

import { prismaAdmin } from '../src/lib/prisma';
import { deleteTenants } from './helpers/delete-tenants';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
const KOPISORE = '00000000-0000-0000-0000-000000000001';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}
function dateString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

async function databaseReachable(): Promise<boolean> {
  try {
    await Promise.race([
      prismaAdmin.$queryRaw`SELECT 1`,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1_500)),
    ]);
    return true;
  } catch {
    return false;
  }
}

const dbAvailable = await databaseReachable();

describe.runIf(dbAvailable)('metode pembayaran komplimen di kasir', () => {
  let app: TestApp;
  let tenantId = '';
  let slug = '';
  let token = '';
  let productId = '';
  let ingredientId = '';
  const tableId = randomUUID();

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();

    const proPlan = await prismaAdmin.plan.findFirstOrThrow({ where: { code: 'USAHA' } });
    const templateStaff = await prismaAdmin.staff.findFirstOrThrow({
      where: { tenantId: KOPISORE, role: 'OWNER' },
      select: { pinHash: true },
    });
    const now = new Date();
    const today = dateString(now);
    slug = `kompl${Date.now().toString(36)}`;
    tenantId = randomUUID();
    const storeId = randomUUID();
    const categoryId = randomUUID();
    ingredientId = randomUUID();
    productId = randomUUID();
    const staffId = randomUUID();

    await prismaAdmin.tenant.create({
      data: {
        id: tenantId,
        name: 'Komplimen Tenant',
        slug,
        ownerName: 'E2E Owner',
        status: 'ACTIVE',
        subscriptionEndsAt: new Date(`${today}T00:00:00.000Z`),
      },
    });
    await prismaAdmin.subscription.create({
      data: {
        tenantId,
        planId: proPlan.id,
        currentPeriodStart: new Date(`${today}T00:00:00.000Z`),
        currentPeriodEnd: new Date(`${today}T00:00:00.000Z`),
      },
    });
    await prismaAdmin.store.create({
      data: {
        id: storeId,
        tenantId,
        name: 'E2E Store',
        slug,
        timezone: 'WIB',
      },
    });
    await prismaAdmin.storeSetting.create({
      data: { tenantId, storeId },
    });
    await prismaAdmin.receiptSetting.create({
      data: { tenantId, storeId },
    });
    await prismaAdmin.category.create({
      data: { id: categoryId, tenantId, storeId, name: 'E2E' },
    });
    await createIngredientWithCost({
      client: prismaAdmin,
      data: {
        id: ingredientId,
        tenantId,
        storeId,
        name: 'Biji E2E',
        baseUnit: 'g',
        currentStock: 100,
      },
      costPerBaseUnit: 1_000,
      source: 'TEST_FIXTURE',
      reason: 'Fixture komplimen',
      actor: { staffId: null, name: 'Sistem Tes' },
    });
    await prismaAdmin.product.create({
      data: {
        id: productId,
        tenantId,
        storeId,
        categoryId,
        name: 'Kopi E2E',
        price: 50_000,
        isTracked: true,
        channels: { create: { tenantId, channel: 'POS', isPublished: true } },
        recipeItems: { create: { tenantId, ingredientId, quantity: 10 } },
      },
    });
    await prismaAdmin.orderSequence.create({
      data: {
        tenantId,
        storeId,
        channel: 'POS',
        lastNumber: 800_000 + Math.floor(Math.random() * 100_000),
      },
    });
    await prismaAdmin.staff.create({
      data: {
        id: staffId,
        tenantId,
        storeId,
        name: 'E2E Owner',
        role: 'OWNER',
        pinHash: templateStaff.pinHash,
        isActive: true,
        pinUpdatedAt: now,
      },
    });
    await prismaAdmin.stockMovement.create({
      data: {
        tenantId,
        storeId,
        ingredientId,
        type: 'OPENING_BALANCE',
        quantity: 100,
        unitCost: 1_000,
        isPhysical: true,
        reference: '-',
        reason: 'Saldo awal',
        actorName: 'E2E',
      },
    });
    await prismaAdmin.table.create({ data: { id: tableId, tenantId, storeId, name: 'Meja 03', area: 'INDOOR' } });

    token = app.jwt.sign({ sv: 1,
      sub: staffId,
      tenantId,
      storeId,
      name: 'E2E Owner',
      role: 'OWNER',
    });
  });

  afterAll(async () => {
    if (tenantId) {
      await prismaAdmin.order.deleteMany({ where: { tenantId } });
      await prismaAdmin.table.deleteMany({ where: { tenantId } });
      await prismaAdmin.purchase.deleteMany({ where: { tenantId } });
      await prismaAdmin.product.deleteMany({ where: { tenantId } });
      await prismaAdmin.stockMovement.deleteMany({ where: { tenantId } });
      await prismaAdmin.ingredient.deleteMany({ where: { tenantId } });
      await prismaAdmin.category.deleteMany({ where: { tenantId } });
      await prismaAdmin.staff.deleteMany({ where: { tenantId } });
      await prismaAdmin.subscription.deleteMany({ where: { tenantId } });
      await prismaAdmin.ownerEquityEntry.deleteMany({ where: { tenantId } });
      await prismaAdmin.store.deleteMany({ where: { tenantId } });
      await deleteTenants({ id: tenantId });
    }
    await app.close();
  });

  function request(options: { method?: string; url: string; payload?: unknown }) {
    return app.inject({
      method: (options.method ?? 'GET') as 'GET' | 'POST',
      url: options.url,
      headers: { host: `${slug}.localhost`, authorization: `Bearer ${token}` },
      ...(options.payload ? { payload: options.payload as object } : {}),
    });
  }

  function createCompliment(complimentReason?: string) {
    return request({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        idempotencyKey: `IDEM-${randomUUID()}`,
        channel: 'POS',
        type: 'TAKEAWAY',
        paymentMethod: 'COMPLIMENT',
        ...(complimentReason !== undefined ? { complimentReason } : {}),
        lines: [{ productId, quantity: 1 }],
      },
    });
  }

  async function stock() {
    return Number((await prismaAdmin.ingredient.findUniqueOrThrow({ where: { id: ingredientId } })).currentStock);
  }

  it('ditolak selama metode komplimen belum diaktifkan pemilik', async () => {
    const response = await createCompliment('Tamu pemilik');
    expect(response.statusCode, response.body).toBe(400);
    expect(response.body).toContain('komplimen tidak aktif');
  });

  it('wajib mengisi alasan komplimen', async () => {
    await prismaAdmin.storeSetting.updateMany({
      where: { tenantId },
      data: { paymentMethods: { CASH: true, QRIS: true, CARD: true, UNPAID: true, COMPLIMENT: true } },
    });
    const response = await createCompliment();
    expect(response.statusCode, response.body).toBe(400);
  });

  it('omzet nol, stok dan HPP tetap tercatat, alasan masuk audit dan laporan tutup kasir', async () => {
    const before = await stock();
    const response = await createCompliment('Tamu pemilik');
    expect(response.statusCode, response.body).toBe(200);
    const order = response.json().data.order as {
      id: string;
      total: number;
      subtotal: number;
      hppAmount: number;
      paymentStatus: string;
      paymentMethod: string;
      paymentMethodLabel: string;
    };
    expect(order.subtotal).toBe(50_000);
    expect(order.total).toBe(0);
    expect(order.paymentStatus).toBe('PAID');
    expect(order.paymentMethod).toBe('COMPLIMENT');
    expect(order.paymentMethodLabel).toBe('Komplimen');
    expect(order.hppAmount).toBe(10_000);
    expect(await stock()).toBe(before - 10);

    const audit = await prismaAdmin.auditLog.findFirstOrThrow({ where: { tenantId, entityId: order.id } });
    expect(audit.action).toContain('komplimen');
    expect(audit.metadata).toEqual({ complimentReason: 'Tamu pemilik' });

    const closing = await request({ url: '/api/v1/reports/daily-closing' });
    expect(closing.statusCode, closing.body).toBe(200);
    const methods = closing.json().data.methods as Array<{ method: string; amount: number; transactions: number }>;
    expect(methods.find((item) => item.method === 'COMPLIMENT')).toMatchObject({ amount: 0, transactions: 1 });
    expect(methods.find((item) => item.method === 'CASH')).toMatchObject({ amount: 0, transactions: 0 });
  });
});
