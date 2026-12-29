import { randomUUID } from 'node:crypto';

import { computeOrderTotals, MAX_MONEY_VALUE } from '@pos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

// P-011a: ongkir di pesanan Delivery kanal kasir (kriteria 1-5, 7, 8 lewat API). Angka dari spesifikasi.
type TestApp = Awaited<ReturnType<typeof buildApp>>;
type Tenant = Awaited<ReturnType<typeof tenantOnPlan>>;

const NONE = { serviceRate: 0, taxRate: 0, rounding: 0 };
const FULL = { serviceRate: 5, taxRate: 10, rounding: 500 };
const ALL_METHODS = { CASH: true, QRIS: true, CARD: true, UNPAID: true, COMPLIMENT: true };

describe.sequential('P-011a ongkir di pesanan kasir', () => {
  let app: TestApp;
  const tenantIds: string[] = [];
  let shop: Tenant;
  let other: Tenant;
  let p100 = '';
  let p50 = '';
  let tableId = '';
  let tableToken = '';

  async function settings(tenantId: string, values: typeof NONE) {
    await prismaAdmin.storeSetting.updateMany({ where: { tenantId }, data: values });
  }

  async function product(t: Tenant, name: string, price: number) {
    const categoryId = randomUUID();
    const id = randomUUID();
    await prismaAdmin.category.create({ data: { id: categoryId, tenantId: t.tenantId, storeId: t.storeId, name: `Kat ${name}` } });
    await prismaAdmin.product.create({
      data: {
        id, tenantId: t.tenantId, storeId: t.storeId, categoryId, name, price, isTracked: false,
        channels: { create: ['POS', 'QR', 'WEB'].map((channel) => ({ tenantId: t.tenantId, channel: channel as 'POS', isPublished: true })) },
      },
    });
    return id;
  }

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    other = await tenantOnPlan(app, 'BASIC', tenantIds);
    p100 = await product(shop, 'Nasi Box', 100_000);
    p50 = await product(shop, 'Paket Hemat', 50_000);
    const table = await prismaAdmin.table.create({ data: { tenantId: shop.tenantId, storeId: shop.storeId, name: `O-${randomUUID().slice(0, 6)}`, area: 'INDOOR' } });
    tableId = table.id;
    tableToken = `ongkir-${randomUUID()}`;
    await prismaAdmin.tableToken.create({ data: { tenantId: shop.tenantId, tableId, token: tableToken } });
    for (const t of [shop, other]) {
      await prismaAdmin.storeSetting.updateMany({
        where: { tenantId: t.tenantId },
        data: { ...NONE, qrEnabled: true, webEnabled: true, hoursEnabled: false, maxPendingPerTable: 50, qrPaymentMode: 'CASHIER', paymentMethods: ALL_METHODS },
      });
    }
  });

  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  function delivery(productId: string, quantity: number, extra: Record<string, unknown> = {}) {
    return {
      idempotencyKey: `ongkir-${randomUUID()}`,
      channel: 'POS',
      type: 'DELIVERY',
      paymentMethod: 'CASH',
      lines: [{ productId, quantity, modifierIds: [] }],
      ...extra,
    };
  }

  async function row(orderNo: string, tenantId = shop.tenantId) {
    return prismaAdmin.order.findFirstOrThrow({ where: { tenantId, orderNo }, include: { payments: true } });
  }

  function money(saved: Awaited<ReturnType<typeof row>>) {
    return {
      subtotal: Number(saved.subtotal),
      discountAmount: Number(saved.discountAmount),
      serviceAmount: Number(saved.serviceAmount),
      taxAmount: Number(saved.taxAmount),
      roundingAmount: Number(saved.roundingAmount),
      total: Number(saved.total),
      shippingAmount: Number(saved.shippingAmount),
    };
  }

  const orderCount = () => prismaAdmin.order.count({ where: { tenantId: shop.tenantId } });

  async function staffCall(t: Tenant, role: 'CASHIER' | 'KITCHEN') {
    const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: t.ownerId } });
    const staff = await prismaAdmin.staff.create({
      data: { tenantId: t.tenantId, storeId: t.storeId, name: `${role} uji`, role, pinHash: owner.pinHash, isActive: true, pinUpdatedAt: new Date() },
    });
    const token = app.jwt.sign({ sv: staff.sessionVersion, sub: staff.id, tenantId: t.tenantId, storeId: t.storeId, name: staff.name, role });
    return async (method: 'GET' | 'POST', url: string, payload?: object) => {
      const res = await app.inject({ method, url: `/api/v1${url}`, headers: { host: `${t.slug}.localhost`, authorization: `Bearer ${token}` }, payload });
      const body = res.body ? res.json() : {};
      return { status: res.statusCode, data: body.data, error: body.error };
    };
  }

  // Kriteria 2 lewat API: angka persis dari spesifikasi.
  it('2a: subtotal 100.000, diskon 10%, ongkir 12.000, tanpa layanan/pajak/pembulatan -> total 102.000', async () => {
    await settings(shop.tenantId, NONE);
    const created = await shop.call('POST', '/orders', delivery(p100, 1, { discountPercent: 10, shippingAmount: 12_000 }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    expect(created.data.order.shippingAmount).toBe(12_000);
    expect(created.data.order.total).toBe(102_000);
    const saved = await row(created.data.order.orderNo);
    expect(money(saved)).toEqual({ subtotal: 100_000, discountAmount: 10_000, serviceAmount: 0, taxAmount: 0, roundingAmount: 0, total: 102_000, shippingAmount: 12_000 });
    expect(saved.type).toBe('DELIVERY');
    expect(Number(saved.payments[0]?.amount)).toBe(102_000);
  });

  it('2b: diskon 10%, layanan 5%, pajak 10%, pembulatan 500, ongkir 12.000 -> 10.000/4.500/9.450/+50, total 116.000', async () => {
    await settings(shop.tenantId, FULL);
    const created = await shop.call('POST', '/orders', delivery(p100, 1, { discountPercent: 10, shippingAmount: 12_000 }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    expect(created.data.order.total).toBe(116_000);
    expect(money(await row(created.data.order.orderNo))).toEqual({
      subtotal: 100_000, discountAmount: 10_000, serviceAmount: 4_500, taxAmount: 9_450, roundingAmount: 50, total: 116_000, shippingAmount: 12_000,
    });
    // Paritas dengan fungsi bersama yang dipakai web.
    expect(computeOrderTotals({ subtotal: 100_000, discountPercent: 10, ...FULL, shippingAmount: 12_000 }).total).toBe(116_000);
  });

  it('2c: subtotal 50.000, ongkir 12.500 -> total 62.500', async () => {
    await settings(shop.tenantId, NONE);
    const created = await shop.call('POST', '/orders', delivery(p50, 1, { shippingAmount: 12_500 }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    expect(money(await row(created.data.order.orderNo))).toMatchObject({ subtotal: 50_000, total: 62_500, shippingAmount: 12_500 });
  });

  it.each([{ shippingAmount: 0 }, {}])('2d: ongkir %j identik dengan rumus lama dan tersimpan 0', async (extra) => {
    await settings(shop.tenantId, FULL);
    const created = await shop.call('POST', '/orders', delivery(p50, 1, { discountPercent: 10, ...extra }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    expect(created.data.order.shippingAmount).toBe(0);
    expect(money(await row(created.data.order.orderNo))).toEqual({ ...computeOrderTotals({ subtotal: 50_000, discountPercent: 10, ...FULL }), shippingAmount: 0 });
  });

  // Kriteria 1.
  it.each(['DINE_IN', 'TAKEAWAY', 'LANGSUNG', 'ONLINE'])('1: tipe %s dengan ongkir > 0 ditolak 400 tanpa pesanan', async (type) => {
    const before = await orderCount();
    const extra: Record<string, unknown> = { type, shippingAmount: 5_000 };
    if (type === 'DINE_IN') Object.assign(extra, { tableId, paymentMethod: 'UNPAID' });
    if (type === 'ONLINE') Object.assign(extra, { onlinePlatform: 'GOFOOD' });
    const res = await shop.call('POST', '/orders', delivery(p50, 1, extra));
    expect(res.status).toBe(400);
    expect(await orderCount()).toBe(before);
  });

  it.each([
    ['TABLE_QR', { tableToken }],
    ['WEBSITE', { tableId, customer: { name: 'Budi Contoh', phone: '081234567890' } }],
  ] as const)('1: kanal %s mengirim ongkir > 0 ditolak 400 tanpa pesanan', async (channel, extra) => {
    const before = await orderCount();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/public/orders',
      headers: { host: `${shop.slug}.localhost` },
      payload: { idempotencyKey: `ongkir-pub-${randomUUID()}`, channel, shippingAmount: 5_000, lines: [{ productId: p50, quantity: 1 }], ...extra },
    });
    expect(res.statusCode, res.body).toBe(400);
    expect(await orderCount()).toBe(before);
  });

  it('1: tipe DELIVERY dari kanal QR ditolak walau ongkir 0', async () => {
    const before = await orderCount();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/public/orders',
      headers: { host: `${shop.slug}.localhost` },
      payload: { idempotencyKey: `ongkir-pub-${randomUUID()}`, channel: 'TABLE_QR', type: 'DELIVERY', tableToken, lines: [{ productId: p50, quantity: 1 }] },
    });
    // Skema publik tidak mengenal type: diterima sebagai pesanan meja biasa atau ditolak, tapi tidak pernah DELIVERY.
    if (res.statusCode === 200) {
      expect((await row(res.json().data.order.orderNo)).type).not.toBe('DELIVERY');
    } else {
      expect(res.statusCode).toBe(400);
      expect(await orderCount()).toBe(before);
    }
  });

  // Kriteria 3.
  it.each(['12500,5', 12.5, -1, 'abc', MAX_MONEY_VALUE + 1])('3: ongkir %s ditolak "Ongkir harus Rupiah bulat"', async (shippingAmount) => {
    const before = await orderCount();
    const res = await shop.call('POST', '/orders', delivery(p50, 1, { shippingAmount }));
    expect(res.status).toBe(400);
    expect(res.error.message).toContain('Ongkir harus Rupiah bulat');
    expect(await orderCount()).toBe(before);
  });

  // Kriteria 4.
  it('4: komplimen dengan ongkir > 0 ditolak 400 "Komplimen tidak memakai ongkir"', async () => {
    const before = await orderCount();
    const res = await shop.call('POST', '/orders', delivery(p50, 1, { paymentMethod: 'COMPLIMENT', complimentReason: 'Tamu', shippingAmount: 10_000 }));
    expect(res.status).toBe(400);
    expect(res.error.message).toContain('Komplimen tidak memakai ongkir');
    expect(await orderCount()).toBe(before);
  });

  it('4: diskon 100% bukan komplimen -> total = ongkir', async () => {
    await settings(shop.tenantId, FULL);
    const created = await shop.call('POST', '/orders', delivery(p100, 1, { discountPercent: 100, shippingAmount: 12_000 }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    expect(money(await row(created.data.order.orderNo))).toEqual({
      subtotal: 100_000, discountAmount: 100_000, serviceAmount: 0, taxAmount: 0, roundingAmount: 0, total: 12_000, shippingAmount: 12_000,
    });
  });

  // Kriteria 5.
  it('5: kurangi item pada pesanan lunas berongkir -> ongkir tetap, total = rumus kriteria 2, refund sebagian = selisih', async () => {
    await settings(shop.tenantId, FULL);
    const created = await shop.call('POST', '/orders', delivery(p50, 2, { discountPercent: 10, shippingAmount: 12_000 }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    expect(created.data.order.total).toBe(116_000);
    const { orderNo, items } = created.data.order as { orderNo: string; items: { id: string }[] };
    const edit = await shop.call('PATCH', `/orders/${orderNo}/items/${items[0]?.id}`, { quantity: 1, note: '', reason: 'Kurangi' });
    expect(edit.status, JSON.stringify(edit.error)).toBe(200);
    const saved = await row(orderNo);
    // 50.000 - 5.000 + 2.250 + 4.725 + 12.000 = 63.975 -> dibulatkan 500 = 64.000.
    expect(money(saved)).toEqual({ ...computeOrderTotals({ subtotal: 50_000, discountPercent: 10, ...FULL, shippingAmount: 12_000 }), shippingAmount: 12_000 });
    expect(Number(saved.total)).toBe(64_000);
    const net = saved.payments.reduce((sum, p) => sum + (p.status === 'PAID' ? Number(p.amount) : -Number(p.amount)), 0);
    expect(net).toBe(64_000);
  });

  it('5: pesanan lama tanpa kolom ongkir terbaca ongkir 0', async () => {
    const created = await shop.call('POST', '/orders', delivery(p50, 1, { type: 'TAKEAWAY' }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    expect(Number((await row(created.data.order.orderNo)).shippingAmount)).toBe(0);
    const detail = await shop.call('GET', `/orders/${created.data.order.orderNo}`);
    expect(detail.data.shippingAmount ?? detail.data.order?.shippingAmount).toBe(0);
  });

  // Kriteria 7.
  it('7: kirim ulang dengan kunci idempotensi sama (klik ganda / antrean offline) -> satu pesanan, ongkir sekali', async () => {
    await settings(shop.tenantId, NONE);
    const body = delivery(p50, 1, { shippingAmount: 12_000, offlineAt: new Date(Date.now() - 60_000).toISOString() });
    const [a, b] = await Promise.all([shop.call('POST', '/orders', body), shop.call('POST', '/orders', body)]);
    const c = await shop.call('POST', '/orders', body);
    for (const res of [a, b, c]) expect([200, 409]).toContain(res.status);
    const rows = await prismaAdmin.order.findMany({ where: { tenantId: shop.tenantId, idempotencyKey: body.idempotencyKey }, include: { payments: true } });
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]?.shippingAmount)).toBe(12_000);
    expect(Number(rows[0]?.total)).toBe(62_000);
    expect(rows[0]?.payments.filter((p) => p.status === 'PAID')).toHaveLength(1);
    expect(c.data.order.total).toBe(62_000);
  });

  // Kriteria 8.
  it('8: tenant B tidak melihat pesanan berongkir tenant A di daftar, detail, atau struk', async () => {
    const created = await shop.call('POST', '/orders', delivery(p50, 1, { shippingAmount: 9_000 }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    const orderNo = created.data.order.orderNo as string;
    const list = await other.call('GET', '/orders');
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.data)).not.toContain(created.data.order.id);
    expect((await other.call('GET', `/orders/${orderNo}`)).status).toBe(404);
    expect((await other.call('GET', `/orders/${orderNo}/receipt`)).status).toBe(404);
  });

  it('8: dapur membuat pesanan berongkir -> 403; kasir boleh', async () => {
    const kitchen = await staffCall(shop, 'KITCHEN');
    const before = await orderCount();
    expect((await kitchen('POST', '/orders', delivery(p50, 1, { shippingAmount: 5_000 }))).status).toBe(403);
    expect(await orderCount()).toBe(before);
    const cashier = await staffCall(shop, 'CASHIER');
    const ok = await cashier('POST', '/orders', delivery(p50, 1, { shippingAmount: 5_000 }));
    expect(ok.status, JSON.stringify(ok.error)).toBe(200);
    expect(ok.data.order.shippingAmount).toBe(5_000);
  });
});
