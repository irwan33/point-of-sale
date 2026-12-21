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

describe.runIf(dbAvailable)('ubah dan hapus item pesanan', () => {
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
    slug = `ubahitem${Date.now().toString(36)}`;
    tenantId = randomUUID();
    const storeId = randomUUID();
    const categoryId = randomUUID();
    ingredientId = randomUUID();
    productId = randomUUID();
    const staffId = randomUUID();

    await prismaAdmin.tenant.create({
      data: {
        id: tenantId,
        name: 'Ubah Item Tenant',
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
      reason: 'Fixture ubah item',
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

  type Order = {
    orderNo: string;
    total: number;
    subtotal: number;
    hppAmount: number;
    paymentStatus: string;
    items: Array<{ id: string; quantity: number; note: string; lineTotal: number }>;
  };

  // Satu open order per meja: tiap pesanan dine-in tes memakai meja sendiri.
  async function newTable() {
    const base = await prismaAdmin.table.findUniqueOrThrow({ where: { id: tableId } });
    const table = await prismaAdmin.table.create({
      data: { tenantId: base.tenantId, storeId: base.storeId, name: `Meja ${randomUUID().slice(0, 4)}`, area: 'INDOOR' },
    });
    return table.id;
  }

  async function createOrder(paymentMethod: 'UNPAID' | 'CASH', quantities: number[]) {
    const response = await request({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        idempotencyKey: `IDEM-${randomUUID()}`,
        channel: 'POS',
        type: 'DINE_IN',
        tableId: await newTable(),
        paymentMethod,
        lines: quantities.map((quantity, index) => ({ productId, quantity, note: `baris ${index}` })),
      },
    });
    expect(response.statusCode, response.body).toBe(200);
    return response.json().data.order as Order;
  }

  function editItem(order: Order, itemIndex: number, body: Record<string, unknown>, as?: string) {
    return request({
      method: 'PATCH',
      url: `/api/v1/orders/${order.orderNo}/items/${order.items[itemIndex]?.id}`,
      payload: { note: order.items[itemIndex]?.note, ...body },
      as,
    });
  }

  async function stock() {
    return Number((await prismaAdmin.ingredient.findUniqueOrThrow({ where: { id: ingredientId } })).currentStock);
  }

  it('belum dibayar: kurangi jumlah mengembalikan stok dan HPP, tambah jumlah memotong stok lagi', async () => {
    const order = await createOrder('UNPAID', [3]);
    expect(order.hppAmount).toBe(30_000);
    const before = await stock();

    const reduced = await editItem(order, 0, { quantity: 1, reason: 'Salah input' });
    expect(reduced.statusCode, reduced.body).toBe(200);
    const afterReduce = reduced.json().data as Order;
    expect(afterReduce.items[0]?.quantity).toBe(1);
    expect(afterReduce.total).toBe(50_000);
    expect(afterReduce.hppAmount).toBe(10_000);
    expect(await stock()).toBe(before + 20);

    const increased = await editItem(afterReduce, 0, { quantity: 2, note: 'tanpa gula', reason: 'Tamu tambah' });
    expect(increased.statusCode, increased.body).toBe(200);
    const afterIncrease = increased.json().data as Order;
    expect(afterIncrease.items[0]).toMatchObject({ quantity: 2, note: 'tanpa gula', lineTotal: 100_000 });
    expect(afterIncrease.total).toBe(100_000);
    expect(afterIncrease.hppAmount).toBe(20_000);
    expect(await stock()).toBe(before + 10);

    const history = await prismaAdmin.orderStatusHistory.findMany({
      where: { order: { orderNo: order.orderNo, tenantId } },
      orderBy: { createdAt: 'asc' },
    });
    expect(history.map((entry) => entry.note)).toContain('Ubah item Kopi E2E 3× → 1×: Salah input');
  });

  it('hapus item mengembalikan stok; item terakhir dan tanpa alasan ditolak', async () => {
    const order = await createOrder('UNPAID', [1, 2]);
    const before = await stock();
    // Item dibuat bersamaan, jadi urutannya tidak pasti: pilih baris berjumlah 2.
    const two = order.items.findIndex((item) => item.quantity === 2);

    expect((await editItem(order, two, { quantity: 0 })).statusCode).toBe(400);

    const removed = await editItem(order, two, { quantity: 0, reason: 'Tamu batal' });
    expect(removed.statusCode, removed.body).toBe(200);
    const after = removed.json().data as Order;
    expect(after.items).toHaveLength(1);
    expect(after.total).toBe(50_000);
    expect(await stock()).toBe(before + 20);

    const last = await editItem(after, 0, { quantity: 0, reason: 'Hapus semua' });
    expect(last.statusCode).not.toBe(200);
    expect(last.body).toContain('Item terakhir');
  });

  it('lunas: kasir mengurangi item, refund sebagian tercatat ke metode bayar asal; tambah jumlah ditolak', async () => {
    const order = await createOrder('CASH', [2]);
    expect(order.paymentStatus).toBe('PAID');

    const increase = await editItem(order, 0, { quantity: 3, reason: 'Tambah' });
    expect(increase.statusCode).not.toBe(200);
    expect(increase.body).toContain('hanya dapat dikurangi');

    const before = await stock();
    // Kasir punya izin refund_order, jadi boleh mengurangi item pesanan lunas.
    const reduced = await editItem(order, 0, { quantity: 1, reason: 'Salah input' }, cashierToken);
    expect(reduced.statusCode, reduced.body).toBe(200);
    const after = reduced.json().data as Order;
    expect(after.total).toBe(50_000);
    expect(after.paymentStatus).toBe('PAID');
    expect(await stock()).toBe(before + 10);

    const refunds = await prismaAdmin.payment.findMany({
      where: { order: { orderNo: order.orderNo, tenantId }, status: 'REFUNDED' },
    });
    expect(refunds).toHaveLength(1);
    expect(Number(refunds[0]?.amount)).toBe(50_000);
    expect(refunds[0]?.method).toBe('CASH');
  });

  it('kasir boleh mengubah item pesanan yang belum dibayar', async () => {
    const order = await createOrder('UNPAID', [2]);
    const response = await editItem(order, 0, { quantity: 1, reason: 'Salah input' }, cashierToken);
    expect(response.statusCode, response.body).toBe(200);
  });
});
