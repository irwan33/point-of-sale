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
function currentPeriod(): { from: string; to: string } {
  const now = new Date();
  return { from: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`, to: dateString(now) };
}
function yesterday(): string {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  return dateString(date);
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

describe.runIf(dbAvailable)('phase 5 scenario: order -> purchase -> order', () => {
  let app: TestApp;
  let tenantId = '';
  let slug = '';
  let token = '';
  let productId = '';
  let ingredientId = '';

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
    slug = `e2e${Date.now().toString(36)}`;
    tenantId = randomUUID();
    const storeId = randomUUID();
    const categoryId = randomUUID();
    ingredientId = randomUUID();
    productId = randomUUID();
    const staffId = randomUUID();

    await prismaAdmin.tenant.create({
      data: {
        id: tenantId,
        name: 'E2E Scenario Tenant',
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
      reason: 'Fixture skenario fase 5',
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
    await prismaAdmin.ownerEquityEntry.create({
      data: {
        tenantId,
        date: new Date(`${today}T00:00:00.000Z`),
        type: 'SETORAN_PERSEDIAAN_AWAL',
        amount: 100_000,
        paymentMethod: 'LAINNYA',
        description: 'E2E opening',
      },
    });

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

  async function createOrder(key: string) {
    const response = await request({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        idempotencyKey: key,
        channel: 'POS',
        type: 'TAKEAWAY',
        paymentMethod: 'CASH',
        lines: [{ productId, quantity: 1 }],
      },
    });
    expect(response.statusCode, response.body).toBe(200);
    return response.json().data.order as { id: string; hppAmount?: number };
  }

  async function financial(asOf: string) {
    const period = currentPeriod();
    const response = await request({
      url: `/api/v1/reports/financial?from=${period.from}&to=${period.to}&asOf=${asOf}`,
    });
    expect(response.statusCode).toBe(200);
    return response.json().data as {
      balance: { assets: { total: number }; totalLiabilitiesAndEquity: number; isBalanced: boolean };
    };
  }

  it('tetap seimbang setelah order, pembelian harga berbeda, dan order lagi', async () => {
    const first = await createOrder(`E2E-${Date.now()}-1`);

    const supplier = await prismaAdmin.supplier.create({
      data: { tenantId, name: 'E2E Supplier', contact: '' },
    });
    const purchase = await request({
      method: 'POST',
      url: '/api/v1/purchases',
      payload: {
        supplierId: supplier.id,
        date: dateString(new Date()),
        reference: `E2E-PURCHASE-${Date.now()}`,
        items: [{ ingredientId, quantity: 50, unit: 'g', unitCost: 3_000 }],
      },
    });
    expect(purchase.statusCode).toBe(200);

    const second = await createOrder(`E2E-${Date.now()}-2`);
    expect(second.hppAmount ?? 0).toBeGreaterThan(first.hppAmount ?? 0);

    for (const asOf of [yesterday(), dateString(new Date())]) {
      const report = await financial(asOf);
      expect(report.balance.isBalanced).toBe(true);
      expect(report.balance.assets.total).toBeCloseTo(
        report.balance.totalLiabilitiesAndEquity,
        2,
      );
    }
  });
});
