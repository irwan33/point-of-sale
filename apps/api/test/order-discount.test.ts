import { randomUUID } from 'node:crypto';

import { computeOrderTotals } from '@pos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
type Tenant = Awaited<ReturnType<typeof tenantOnPlan>>;

// Harga ganjil agar diskon pecahan, service, pajak, dan pembulatan benar-benar diuji.
const PRICE = 33_333;
const STORE = { serviceRate: 5, taxRate: 10, rounding: 500 };

describe('diskon pesanan kasir', () => {
  let app: TestApp;
  const tenantIds: string[] = [];
  let shop: Tenant;
  let productId = '';
  let tableToken = '';

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const { tenantId, storeId } = shop;
    const categoryId = randomUUID();
    productId = randomUUID();
    await prismaAdmin.category.create({ data: { id: categoryId, tenantId, storeId, name: 'Diskon' } });
    await prismaAdmin.product.create({
      data: {
        id: productId, tenantId, storeId, categoryId, name: 'Nasi Diskon', price: PRICE, isTracked: false,
        channels: { create: [{ tenantId, channel: 'POS', isPublished: true }, { tenantId, channel: 'QR', isPublished: true }] },
      },
    });
    const table = await prismaAdmin.table.create({ data: { tenantId, storeId, name: `D-${randomUUID().slice(0, 6)}`, area: 'INDOOR' } });
    tableToken = `disc-${randomUUID()}`;
    await prismaAdmin.tableToken.create({ data: { tenantId, tableId: table.id, token: tableToken } });
    await prismaAdmin.storeSetting.updateMany({ where: { tenantId }, data: {
        ...STORE, qrEnabled: true, hoursEnabled: false,
        paymentMethods: { CASH: true, QRIS: true, CARD: true, UNPAID: true, COMPLIMENT: true },
      },
    });
  });

  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  function order(quantity: number, extra: Record<string, unknown> = {}) {
    return {
      idempotencyKey: `disc-${randomUUID()}`,
      channel: 'POS',
      type: 'TAKEAWAY',
      paymentMethod: 'CASH',
      lines: [{ productId, quantity, modifierIds: [] }],
      ...extra,
    };
  }

  async function row(orderNo: string) {
    return prismaAdmin.order.findFirstOrThrow({ where: { tenantId: shop.tenantId, orderNo }, include: { payments: true } });
  }

  function money(saved: Awaited<ReturnType<typeof row>>) {
    return {
      subtotal: Number(saved.subtotal),
      discountAmount: Number(saved.discountAmount),
      serviceAmount: Number(saved.serviceAmount),
      taxAmount: Number(saved.taxAmount),
      roundingAmount: Number(saved.roundingAmount),
      total: Number(saved.total),
    };
  }

  it.each([10, 12.5])('diskon %s%% dengan layanan, pajak, dan pembulatan sama dengan computeOrderTotals', async (discountPercent) => {
    const created = await shop.call('POST', '/orders', order(3, { discountPercent }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    const expected = computeOrderTotals({ subtotal: PRICE * 3, discountPercent, ...STORE });
    expect(created.data.order.discountPercent).toBe(discountPercent);
    expect(created.data.order.total).toBe(expected.total);
    const saved = await row(created.data.order.orderNo);
    expect(Number(saved.discountPercent)).toBe(discountPercent);
    expect(money(saved)).toEqual(expected);
    expect(Number(saved.payments[0]?.amount)).toBe(expected.total);
  });

  it('diskon 100% menghasilkan total 0 sesuai rumus', async () => {
    const created = await shop.call('POST', '/orders', order(2, { discountPercent: 100 }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    const expected = computeOrderTotals({ subtotal: PRICE * 2, discountPercent: 100, ...STORE });
    expect(expected.total).toBe(0);
    expect(money(await row(created.data.order.orderNo))).toEqual(expected);
  });

  it.each([101, -1])('diskon %s ditolak 400 VALIDATION_ERROR tanpa membuat pesanan', async (discountPercent) => {
    const before = await prismaAdmin.order.count({ where: { tenantId: shop.tenantId } });
    const res = await shop.call('POST', '/orders', order(1, { discountPercent }));
    expect(res.status).toBe(400);
    expect(res.error.code).toBe('VALIDATION_ERROR');
    expect(await prismaAdmin.order.count({ where: { tenantId: shop.tenantId } })).toBe(before);
  });

  it('diskon bukan angka ditolak 400', async () => {
    const res = await shop.call('POST', '/orders', order(1, { discountPercent: '10' }));
    expect(res.status).toBe(400);
    expect(res.error.code).toBe('VALIDATION_ERROR');
  });

  it('komplimen mengabaikan discountPercent kiriman dan memakai 100', async () => {
    const created = await shop.call('POST', '/orders', order(1, { discountPercent: 30, paymentMethod: 'COMPLIMENT', complimentReason: 'Uji' }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    const saved = await row(created.data.order.orderNo);
    expect(Number(saved.discountPercent)).toBe(100);
    expect(money(saved)).toEqual(computeOrderTotals({ subtotal: PRICE, discountPercent: 100, ...STORE }));
  });

  it.each([
    { type: 'PERCENT', value: 10 },
    { type: 'AMOUNT', value: 3_000 },
  ] as const)('online food dengan service fee $type $value dan diskon 12.5%', async (serviceFee) => {
    const created = await shop.call('POST', '/orders', order(2, { type: 'ONLINE', onlinePlatform: 'GOFOOD', discountPercent: 12.5, serviceFee }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    const saved = await row(created.data.order.orderNo);
    expect(Number(saved.discountPercent)).toBe(12.5);
    expect(money(saved)).toEqual(computeOrderTotals({ subtotal: PRICE * 2, discountPercent: 12.5, ...STORE, serviceFee }));
  });

  it('klien tidak bisa menentukan total, subtotal, atau potongan sendiri', async () => {
    const created = await shop.call('POST', '/orders', order(1, {
      discountPercent: 10, total: 1, subtotal: 1, discountAmount: 33_000, taxAmount: 0, serviceAmount: 0,
    }));
    // Schema membuang field asing; nilai uang tetap dihitung server.
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    expect(money(await row(created.data.order.orderNo))).toEqual(computeOrderTotals({ subtotal: PRICE, discountPercent: 10, ...STORE }));
  });

  it('pesanan pelanggan lewat QR meja yang mengirim discountPercent tetap tersimpan 0 dan total tanpa diskon', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/public/orders',
      headers: { host: `${shop.slug}.localhost` },
      payload: {
        idempotencyKey: `disc-pub-${randomUUID()}`,
        channel: 'TABLE_QR',
        tableToken,
        discountPercent: 50,
        total: 1,
        paymentMethod: 'COMPLIMENT',
        complimentReason: 'Curang',
        lines: [{ productId, quantity: 1 }],
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const saved = await row(res.json().data.order.orderNo);
    expect(Number(saved.discountPercent)).toBe(0);
    expect(money(saved)).toEqual(computeOrderTotals({ subtotal: PRICE, discountPercent: 0, ...STORE }));
  });
});
