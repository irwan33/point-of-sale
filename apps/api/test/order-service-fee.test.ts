import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
type Tenant = Awaited<ReturnType<typeof tenantOnPlan>>;

describe('service fee online food', () => {
  let app: TestApp;
  const tenantIds: string[] = [];
  let shop: Tenant;
  let productId = '';

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const { tenantId, storeId } = shop;
    const categoryId = randomUUID();
    productId = randomUUID();
    await prismaAdmin.category.create({ data: { id: categoryId, tenantId, storeId, name: 'Fee' } });
    await prismaAdmin.product.create({
      data: {
        id: productId, tenantId, storeId, categoryId, name: 'Nasi Fee', price: 20_000, isTracked: false,
        channels: { create: { tenantId, channel: 'POS', isPublished: true } },
      },
    });
    // Service toko 5%, pajak 10%, tanpa pembulatan.
    await prismaAdmin.storeSetting.updateMany({ where: { tenantId }, data: {
        serviceRate: 5, taxRate: 10, rounding: 0,
        paymentMethods: { CASH: true, QRIS: true, CARD: true, UNPAID: true, COMPLIMENT: true },
      },
    });
  });

  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  function order(type: string, quantity: number, extra: Record<string, unknown> = {}) {
    return {
      idempotencyKey: `fee-${randomUUID()}`,
      channel: 'POS',
      type,
      ...(type === 'ONLINE' ? { onlinePlatform: 'GOFOOD' } : {}),
      paymentMethod: 'CASH',
      lines: [{ productId, quantity, modifierIds: [] }],
      ...extra,
    };
  }

  async function row(orderNo: string) {
    return prismaAdmin.order.findFirstOrThrow({ where: { tenantId: shop.tenantId, orderNo }, include: { payments: true, items: true } });
  }

  it('fee % menggantikan service toko, tidak dikenai pajak, tersimpan, dan dihitung ulang saat item diubah', async () => {
    const created = await shop.call('POST', '/orders', order('ONLINE', 2, { serviceFee: { type: 'PERCENT', value: 10 } }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    // 40.000 + pajak 10% dari menu 4.000 + fee 10% 4.000 (service toko 5% tidak dihitung).
    let saved = await row(created.data.order.orderNo);
    expect([Number(saved.serviceAmount), Number(saved.taxAmount), Number(saved.total)]).toEqual([4_000, 4_000, 48_000]);
    expect([saved.serviceFeeType, Number(saved.serviceFeeValue)]).toEqual(['PERCENT', 10]);
    expect(Number(saved.payments[0]?.amount)).toBe(48_000);

    const edit = await shop.call('PATCH', `/orders/${saved.orderNo}/items/${saved.items[0]?.id}`, { quantity: 1, note: '', reason: 'Kurangi' });
    expect(edit.status, JSON.stringify(edit.error)).toBe(200);
    saved = await row(saved.orderNo);
    expect([Number(saved.serviceAmount), Number(saved.taxAmount), Number(saved.total)]).toEqual([2_000, 2_000, 24_000]);
  });

  it('fee Rp tetap nominalnya; tanpa fee online food tidak memakai service; takeaway tetap service toko', async () => {
    const fixed = await shop.call('POST', '/orders', order('ONLINE', 1, { serviceFee: { type: 'AMOUNT', value: 3_000 } }));
    expect(fixed.status).toBe(200);
    const fixedRow = await row(fixed.data.order.orderNo);
    expect([Number(fixedRow.serviceAmount), Number(fixedRow.taxAmount), Number(fixedRow.total)]).toEqual([3_000, 2_000, 25_000]);

    const noFee = await shop.call('POST', '/orders', order('ONLINE', 1));
    const noFeeRow = await row(noFee.data.order.orderNo);
    expect([Number(noFeeRow.serviceAmount), Number(noFeeRow.taxAmount), Number(noFeeRow.total)]).toEqual([0, 2_000, 22_000]);

    const plain = await shop.call('POST', '/orders', order('TAKEAWAY', 1));
    const plainRow = await row(plain.data.order.orderNo);
    expect([Number(plainRow.serviceAmount), Number(plainRow.taxAmount), Number(plainRow.total)]).toEqual([1_000, 2_100, 23_100]);
    expect(plainRow.serviceFeeType).toBeNull();
  });

  it('komplimen menggugurkan fee; fee ditolak untuk non online food dan % di atas 100', async () => {
    const free = await shop.call('POST', '/orders', order('ONLINE', 1, {
      serviceFee: { type: 'AMOUNT', value: 3_000 }, paymentMethod: 'COMPLIMENT', complimentReason: 'Uji',
    }));
    expect(free.status, JSON.stringify(free.error)).toBe(200);
    const freeRow = await row(free.data.order.orderNo);
    expect([Number(freeRow.total), freeRow.serviceFeeType]).toEqual([0, null]);

    expect((await shop.call('POST', '/orders', order('TAKEAWAY', 1, { serviceFee: { type: 'AMOUNT', value: 1_000 } }))).status).toBe(400);
    expect((await shop.call('POST', '/orders', order('ONLINE', 1, { serviceFee: { type: 'PERCENT', value: 150 } }))).status).toBe(400);
    expect((await shop.call('POST', '/orders', order('ONLINE', 1, { serviceFee: { type: 'AMOUNT', value: -1 } }))).status).toBe(400);
  });
  it('persen layanan diubah kasir saat bayar: menimpa default toko, pajak ikut, tersimpan, dan bertahan saat item diubah', async () => {
    // Default toko 5%; kasir mengubah ke 10% untuk pesanan ini saja.
    const created = await shop.call('POST', '/orders', order('TAKEAWAY', 2, { serviceRate: 10 }));
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    let saved = await row(created.data.order.orderNo);
    // 40.000 + layanan 10% 4.000 + pajak 10% dari 44.000 = 4.400.
    expect([Number(saved.serviceAmount), Number(saved.taxAmount), Number(saved.total)]).toEqual([4_000, 4_400, 48_400]);
    expect([saved.serviceFeeType, Number(saved.serviceFeeValue)]).toEqual(['RATE', 10]);

    const edit = await shop.call('PATCH', `/orders/${saved.orderNo}/items/${saved.items[0]?.id}`, { quantity: 1, note: '', reason: 'Kurangi' });
    expect(edit.status, JSON.stringify(edit.error)).toBe(200);
    saved = await row(saved.orderNo);
    expect([Number(saved.serviceAmount), Number(saved.taxAmount), Number(saved.total)]).toEqual([2_000, 2_200, 24_200]);

    // Pesanan tanpa ubahan tetap memakai default toko.
    const plain = await row((await shop.call('POST', '/orders', order('TAKEAWAY', 1))).data.order.orderNo);
    expect([Number(plain.serviceAmount), plain.serviceFeeType]).toEqual([1_000, null]);
  });

  it('layanan 0% menghapus service toko; komplimen menggugurkan; ditolak untuk online food, di atas 100, atau negatif', async () => {
    const zero = await row((await shop.call('POST', '/orders', order('TAKEAWAY', 1, { serviceRate: 0 }))).data.order.orderNo);
    expect([Number(zero.serviceAmount), Number(zero.taxAmount), Number(zero.total), zero.serviceFeeType]).toEqual([0, 2_000, 22_000, 'RATE']);

    const free = await shop.call('POST', '/orders', order('TAKEAWAY', 1, { serviceRate: 10, paymentMethod: 'COMPLIMENT', complimentReason: 'Uji' }));
    expect(free.status, JSON.stringify(free.error)).toBe(200);
    const freeRow = await row(free.data.order.orderNo);
    expect([Number(freeRow.total), freeRow.serviceFeeType]).toEqual([0, null]);

    expect((await shop.call('POST', '/orders', order('ONLINE', 1, { serviceRate: 5 }))).status).toBe(400);
    expect((await shop.call('POST', '/orders', order('TAKEAWAY', 1, { serviceRate: 101 }))).status).toBe(400);
    expect((await shop.call('POST', '/orders', order('TAKEAWAY', 1, { serviceRate: -1 }))).status).toBe(400);
  });
});
