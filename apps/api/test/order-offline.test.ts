import { randomUUID } from 'node:crypto';

import { createIngredientWithCost } from '@pos/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
type Tenant = Awaited<ReturnType<typeof tenantOnPlan>>;

const HOUR = 3_600_000;

describe('pesanan kasir dari antrean offline', () => {
  let app: TestApp;
  const tenantIds: string[] = [];
  let usaha: Tenant;
  let productId = '';
  let ingredientId = '';
  let tableId = '';

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    usaha = await tenantOnPlan(app, 'USAHA', tenantIds);
    const categoryId = randomUUID();
    ingredientId = randomUUID();
    productId = randomUUID();
    tableId = randomUUID();
    const { tenantId, storeId } = usaha;
    await prismaAdmin.category.create({ data: { id: categoryId, tenantId, storeId, name: 'Offline' } });
    await createIngredientWithCost({
      client: prismaAdmin,
      data: { id: ingredientId, tenantId, storeId, name: 'Biji Offline', baseUnit: 'g', currentStock: 100 },
      costPerBaseUnit: 100,
      source: 'TEST_FIXTURE',
      reason: 'Fixture offline',
      actor: { staffId: null, name: 'Sistem Tes' },
    });
    await prismaAdmin.product.create({
      data: {
        id: productId, tenantId, storeId, categoryId, name: 'Kopi Offline', price: 20_000, isTracked: true,
        channels: { create: { tenantId, channel: 'POS', isPublished: true } },
        recipeItems: { create: { tenantId, ingredientId, quantity: 10 } },
      },
    });
    await prismaAdmin.table.create({ data: { id: tableId, tenantId, storeId, name: 'Meja Offline', area: 'INDOOR' } });
  });

  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  function order(quantity: number, extra: Record<string, unknown> = {}) {
    return {
      idempotencyKey: `off-${randomUUID()}`,
      channel: 'POS',
      type: 'TAKEAWAY',
      paymentMethod: 'CASH',
      lines: [{ productId, quantity, modifierIds: [] }],
      ...extra,
    };
  }

  it('menerima pesanan offline walau stok kurang dan memakai jam penjualan di perangkat', async () => {
    // Stok 100 g, resep 10 g: 11 porsi ditolak bila online.
    expect((await usaha.call('POST', '/orders', order(11))).status).toBe(409);

    const soldAt = new Date(Date.now() - 2 * HOUR);
    soldAt.setMilliseconds(0);
    const created = await usaha.call('POST', '/orders', order(15, { offlineAt: soldAt.toISOString() }));
    expect(created.status).toBe(200);
    const row = await prismaAdmin.order.findFirstOrThrow({ where: { orderNo: created.data.order.orderNo }, include: { payments: true } });
    expect(row.createdAt.toISOString()).toBe(soldAt.toISOString());
    expect(row.confirmedAt?.toISOString()).toBe(soldAt.toISOString());
    expect(row.payments[0]?.paidAt?.toISOString()).toBe(soldAt.toISOString());
    expect(row.status).toBe('CONFIRMED');
    const ingredient = await prismaAdmin.ingredient.findUniqueOrThrow({ where: { id: ingredientId } });
    expect(Number(ingredient.currentStock)).toBe(-50);

    // Dikirim ulang (sinkron terputus setelah server menyimpan): tetap satu pesanan.
    const again = await usaha.call('POST', '/orders', { ...order(15, { offlineAt: soldAt.toISOString() }), idempotencyKey: row.idempotencyKey });
    expect(again.data.duplicate).toBe(true);

    // Nomor sementara di idempotencyKey bisa dicari di Pesanan.
    const found = await usaha.call('GET', `/orders?q=${row.idempotencyKey.slice(0, 12)}`);
    expect(found.data.map((o: { orderNo: string }) => o.orderNo)).toContain(row.orderNo);
  });

  it('melewati outlet tutup dan aturan satu open order per meja, hanya untuk pesanan offline', async () => {
    const soldAt = new Date(Date.now() - HOUR).toISOString();
    const dineIn = (offline: boolean) =>
      order(1, { type: 'DINE_IN', tableId, paymentMethod: 'UNPAID', ...(offline ? { offlineAt: soldAt } : {}) });
    expect((await usaha.call('POST', '/orders', dineIn(true))).status).toBe(200);
    expect((await usaha.call('POST', '/orders', dineIn(false))).status).toBe(409);
    expect((await usaha.call('POST', '/orders', dineIn(true))).status).toBe(200);

    await prismaAdmin.storeSetting.updateMany({ where: { tenantId: usaha.tenantId }, data: { outletClosed: true } });
    expect((await usaha.call('POST', '/orders', order(1))).status).not.toBe(200);
    expect((await usaha.call('POST', '/orders', order(1, { offlineAt: soldAt }))).status).toBe(200);
    await prismaAdmin.storeSetting.updateMany({ where: { tenantId: usaha.tenantId }, data: { outletClosed: false } });
  });

  it('memakai jam server bila jam perangkat di masa depan atau bulannya sudah tutup buku', async () => {
    const future = await usaha.call('POST', '/orders', order(1, { offlineAt: new Date(Date.now() + 2 * HOUR).toISOString() }));
    const futureRow = await prismaAdmin.order.findFirstOrThrow({ where: { orderNo: future.data.order.orderNo } });
    expect(Math.abs(futureRow.createdAt.getTime() - Date.now())).toBeLessThan(60_000);

    const lastMonth = new Date();
    lastMonth.setDate(0); // hari terakhir bulan lalu
    await prismaAdmin.periodClose.create({
      data: { tenantId: usaha.tenantId, yearMonth: lastMonth.toISOString().slice(0, 7) },
    });
    const closed = await usaha.call('POST', '/orders', order(1, { offlineAt: lastMonth.toISOString() }));
    expect(closed.status).toBe(200);
    const closedRow = await prismaAdmin.order.findFirstOrThrow({ where: { orderNo: closed.data.order.orderNo } });
    expect(Math.abs(closedRow.createdAt.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it('paket tanpa Inventori: QTY produk boleh minus untuk pesanan offline', async () => {
    const basic = await tenantOnPlan(app, 'BASIC', tenantIds);
    const categoryId = randomUUID();
    const basicProduct = randomUUID();
    await prismaAdmin.category.create({ data: { id: categoryId, tenantId: basic.tenantId, storeId: basic.storeId, name: 'B' } });
    await prismaAdmin.product.create({
      data: {
        id: basicProduct, tenantId: basic.tenantId, storeId: basic.storeId, categoryId, name: 'Teh', price: 5_000, stockQty: 1,
        channels: { create: { tenantId: basic.tenantId, channel: 'POS', isPublished: true } },
      },
    });
    const line = (offline: boolean) => ({
      idempotencyKey: `off-${randomUUID()}`, channel: 'POS', type: 'TAKEAWAY', paymentMethod: 'CASH',
      lines: [{ productId: basicProduct, quantity: 3, modifierIds: [] }],
      ...(offline ? { offlineAt: new Date().toISOString() } : {}),
    });
    expect((await basic.call('POST', '/orders', line(false))).status).toBe(409);
    expect((await basic.call('POST', '/orders', line(true))).status).toBe(200);
    expect((await prismaAdmin.product.findUniqueOrThrow({ where: { id: basicProduct } })).stockQty).toBe(-2);
  });
});
