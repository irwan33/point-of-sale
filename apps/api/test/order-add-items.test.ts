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

describe.runIf(dbAvailable)('tambah item ke pesanan dine-in (open order)', () => {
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
    slug = `tambah${Date.now().toString(36)}`;
    tenantId = randomUUID();
    const storeId = randomUUID();
    const categoryId = randomUUID();
    ingredientId = randomUUID();
    productId = randomUUID();
    const staffId = randomUUID();

    await prismaAdmin.tenant.create({
      data: {
        id: tenantId,
        name: 'Tambah Pesanan Tenant',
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
        currentStock: 1000,
      },
      costPerBaseUnit: 1_000,
      source: 'TEST_FIXTURE',
      reason: 'Fixture tambah pesanan',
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
        quantity: 1000,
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

  // Satu open order per meja: tiap pesanan dine-in tes memakai meja sendiri.
  async function newTable() {
    const base = await prismaAdmin.table.findUniqueOrThrow({ where: { id: tableId } });
    const table = await prismaAdmin.table.create({
      data: { tenantId: base.tenantId, storeId: base.storeId, name: `Meja ${randomUUID().slice(0, 4)}`, area: 'INDOOR' },
    });
    return table.id;
  }

  async function createOrder(
    type: 'DINE_IN' | 'TAKEAWAY',
    paymentMethod: 'UNPAID' | 'CASH',
    table?: string,
  ) {
    const dineInTable = type === 'DINE_IN' ? (table ?? (await newTable())) : undefined;
    const response = await request({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        idempotencyKey: `IDEM-${randomUUID()}`,
        channel: 'POS',
        type,
        ...(dineInTable ? { tableId: dineInTable } : {}),
        paymentMethod,
        lines: [{ productId, quantity: 1 }],
      },
    });
    expect(response.statusCode, response.body).toBe(200);
    return response.json().data.order as { orderNo: string; total: number; hppAmount: number };
  }

  async function stock() {
    return Number((await prismaAdmin.ingredient.findUniqueOrThrow({ where: { id: ingredientId } })).currentStock);
  }

  it('menambah item: stok langsung terpakai, HPP dan total bertambah, label waktu item tersimpan', async () => {
    const order = await createOrder('DINE_IN', 'UNPAID');
    expect(order.total).toBe(50_000);
    const before = await stock();

    const response = await request({
      method: 'POST',
      url: `/api/v1/orders/${order.orderNo}/items`,
      payload: { lines: [{ productId, quantity: 2 }] },
    });
    expect(response.statusCode, response.body).toBe(200);
    const updated = response.json().data as {
      total: number;
      subtotal: number;
      hppAmount: number;
      paymentStatus: string;
      items: Array<{ quantity: number; createdAt: string }>;
    };
    expect(updated.subtotal).toBe(150_000);
    expect(updated.total).toBe(150_000);
    expect(updated.paymentStatus).toBe('UNPAID');
    expect(updated.items.map((item) => item.quantity)).toEqual([1, 2]);
    expect(updated.items[1]!.createdAt).toMatch(/T/);
    // Resep 10 g x 2 porsi tambahan, biaya 1.000/g.
    expect(before - (await stock())).toBe(20);
    expect(updated.hppAmount - order.hppAmount).toBe(20_000);
    const line = await prismaAdmin.orderIngredient.findFirstOrThrow({ where: { order: { orderNo: order.orderNo } } });
    expect(Number(line.consumedQuantity)).toBe(30);
  });

  it('pesanan yang sudah diantar (Selesai) tapi belum dibayar dibuka lagi; dapur hanya melihat item tambahan', async () => {
    const order = await createOrder('DINE_IN', 'UNPAID');
    for (const status of ['PREPARING', 'READY', 'COMPLETED']) {
      const step = await request({
        method: 'PATCH',
        url: `/api/v1/orders/${order.orderNo}/status`,
        payload: { status, note: '' },
      });
      expect(step.statusCode, step.body).toBe(200);
    }
    const added = await request({
      method: 'POST',
      url: `/api/v1/orders/${order.orderNo}/items`,
      payload: { lines: [{ productId, quantity: 1 }] },
    });
    expect(added.statusCode, added.body).toBe(200);
    expect(added.json().data).toMatchObject({ status: 'CONFIRMED', total: 100_000, paymentStatus: 'UNPAID' });

    const list = (await request({ url: '/api/v1/orders?limit=100' })).json().data as Array<{
      orderNo: string;
      itemSummary: string;
      pendingItemSummary: string | null;
    }>;
    const summary = list.find((item) => item.orderNo === order.orderNo)!;
    expect(summary.itemSummary).toBe('1× Kopi E2E, 1× Kopi E2E');
    expect(summary.pendingItemSummary).toBe('1× Kopi E2E');
  });

  it('menolak pesanan non dine-in dan pesanan yang sudah lunas', async () => {
    const takeaway = await createOrder('TAKEAWAY', 'UNPAID');
    const paid = await createOrder('DINE_IN', 'CASH');
    for (const orderNo of [takeaway.orderNo, paid.orderNo]) {
      const response = await request({
        method: 'POST',
        url: `/api/v1/orders/${orderNo}/items`,
        payload: { lines: [{ productId, quantity: 1 }] },
      });
      expect(response.statusCode).toBe(409);
    }
  });

  it('kartu meja menghitung pesanan yang sedang berjalan: belum dibayar saja (tanpa sesi), bukan riwayat lunas', async () => {
    // Meja dengan 1 pesanan lunas lalu 1 open order (ditambah item): hanya open order yang berjalan.
    const paid = await createOrder('DINE_IN', 'CASH', tableId);
    const open = await createOrder('DINE_IN', 'UNPAID', tableId);
    const added = await request({
      method: 'POST',
      url: `/api/v1/orders/${open.orderNo}/items`,
      payload: { lines: [{ productId, quantity: 1 }] },
    });
    expect(added.statusCode, added.body).toBe(200);
    const tables = (await request({ url: '/api/v1/tables?limit=100' })).json().data as Array<{
      id: string;
      orderCount: number;
      currentOrderCount: number;
      currentTotal: number;
    }>;
    const table = tables.find((item) => item.id === tableId)!;
    expect(table.orderCount).toBe(2);
    expect(table.currentOrderCount).toBe(1);
    expect(table.currentTotal).toBe(added.json().data.total);
    expect(table.currentTotal).toBeGreaterThan(paid.total);
  });

  it('pesanan online food dari kasir menyimpan platform; tanpa platform ditolak', async () => {
    const base = {
      channel: 'POS',
      type: 'ONLINE',
      paymentMethod: 'CASH',
      lines: [{ productId, quantity: 1 }],
    };
    const created = await request({
      method: 'POST',
      url: '/api/v1/orders',
      payload: { ...base, idempotencyKey: `IDEM-${randomUUID()}`, onlinePlatform: 'GRABFOOD' },
    });
    expect(created.statusCode, created.body).toBe(200);
    const order = created.json().data.order;
    expect(order).toMatchObject({ type: 'ONLINE', onlinePlatform: 'GRABFOOD', typeLabel: 'GrabFood', tableName: null });

    const missing = await request({
      method: 'POST',
      url: '/api/v1/orders',
      payload: { ...base, idempotencyKey: `IDEM-${randomUUID()}` },
    });
    expect(missing.statusCode).toBe(400);
    const wrongType = await request({
      method: 'POST',
      url: '/api/v1/orders',
      payload: { ...base, type: 'TAKEAWAY', idempotencyKey: `IDEM-${randomUUID()}`, onlinePlatform: 'GOFOOD' },
    });
    expect(wrongType.statusCode).toBe(400);
  });
});
