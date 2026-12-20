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

describe.runIf(dbAvailable)('buka/tutup outlet manual', () => {
  let app: TestApp;
  let tenantId = '';
  let slug = '';
  let token = '';
  let cashierToken = '';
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
    slug = `outlet${Date.now().toString(36)}`;
    tenantId = randomUUID();
    const storeId = randomUUID();
    const categoryId = randomUUID();
    ingredientId = randomUUID();
    productId = randomUUID();
    const staffId = randomUUID();

    await prismaAdmin.tenant.create({
      data: {
        id: tenantId,
        name: 'Outlet Tenant',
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
      reason: 'Fixture outlet',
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
    const cashierId = randomUUID();
    await prismaAdmin.staff.create({
      data: {
        id: cashierId,
        tenantId,
        storeId,
        name: 'E2E Kasir',
        role: 'CASHIER',
        pinHash: templateStaff.pinHash,
        isActive: true,
        pinUpdatedAt: now,
      },
    });
    cashierToken = app.jwt.sign({ sv: 1, sub: cashierId, tenantId, storeId, name: 'E2E Kasir', role: 'CASHIER' });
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

  function request(options: { method?: string; url: string; payload?: unknown; as?: string }) {
    return app.inject({
      method: (options.method ?? 'GET') as 'GET' | 'POST' | 'PATCH',
      url: options.url,
      headers: { host: `${slug}.localhost`, authorization: `Bearer ${options.as ?? token}` },
      ...(options.payload ? { payload: options.payload as object } : {}),
    });
  }

  function createOrder() {
    return request({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        idempotencyKey: `IDEM-${randomUUID()}`,
        channel: 'POS',
        type: 'TAKEAWAY',
        paymentMethod: 'CASH',
        lines: [{ productId, quantity: 1 }],
      },
    });
  }

  function setOutlet(open: boolean, as?: string) {
    return request({ method: 'PATCH', url: '/api/v1/store/outlet', payload: { open }, as });
  }

  it('kasir menutup outlet: pemesanan kasir, tambah item, dan menu publik ditolak; dibuka lagi normal', async () => {
    const unpaid = await request({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        idempotencyKey: `IDEM-${randomUUID()}`,
        channel: 'POS',
        type: 'DINE_IN',
        tableId,
        paymentMethod: 'UNPAID',
        lines: [{ productId, quantity: 1 }],
      },
    });
    expect(unpaid.statusCode, unpaid.body).toBe(200);
    const orderNo = unpaid.json().data.order.orderNo as string;

    const closed = await setOutlet(false, cashierToken);
    expect(closed.statusCode, closed.body).toBe(200);
    const store = closed.json().data as { settings: { outletClosed: boolean }; operatingStatus: { isOpen: boolean } };
    expect(store.settings.outletClosed).toBe(true);
    expect(store.operatingStatus.isOpen).toBe(false);

    const blocked = await createOrder();
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('STORE_CLOSED');
    expect(blocked.body).toContain('Outlet sedang tutup');

    const addItems = await request({
      method: 'POST',
      url: `/api/v1/orders/${orderNo}/items`,
      payload: { lines: [{ productId, quantity: 1 }] },
    });
    expect(addItems.statusCode).toBe(403);

    const menu = await app.inject({
      method: 'GET',
      url: '/api/v1/public/menu?channel=WEB',
      headers: { host: `${slug}.localhost` },
    });
    expect(menu.statusCode, menu.body).toBe(403);
    expect(menu.json().error.code).toBe('STORE_CLOSED');

    // Pesanan yang sudah ada tetap bisa dibayar.
    const pay = await request({ method: 'POST', url: `/api/v1/orders/${orderNo}/payments`, payload: { method: 'CASH' } });
    expect(pay.statusCode, pay.body).toBe(200);

    const audit = await prismaAdmin.auditLog.findFirst({ where: { tenantId, action: 'Outlet ditutup' } });
    expect(audit).not.toBeNull();

    expect((await setOutlet(true, cashierToken)).statusCode).toBe(200);
    const reopened = await createOrder();
    expect(reopened.statusCode, reopened.body).toBe(200);
  });

  it('staf dapur tidak boleh membuka/menutup outlet', async () => {
    const kitchenId = randomUUID();
    const storeId = (await prismaAdmin.store.findFirstOrThrow({ where: { tenantId } })).id;
    const template = await prismaAdmin.staff.findFirstOrThrow({ where: { tenantId, role: 'CASHIER' } });
    await prismaAdmin.staff.create({
      data: {
        id: kitchenId,
        tenantId,
        storeId,
        name: 'E2E Dapur',
        role: 'KITCHEN',
        pinHash: template.pinHash,
        isActive: true,
        pinUpdatedAt: new Date(),
      },
    });
    const kitchenToken = app.jwt.sign({ sv: 1, sub: kitchenId, tenantId, storeId, name: 'E2E Dapur', role: 'KITCHEN' });
    expect((await setOutlet(false, kitchenToken)).statusCode).toBe(403);
  });
});
