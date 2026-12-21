import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

describe('Batal pesanan lunas: refund otomatis', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  async function shopWithProduct() {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const category = await shop.call('POST', '/categories', { name: 'Minuman' });
    const product = await shop.call('POST', '/products', { categoryId: category.data.id, name: 'Kopi', price: 20_000, stockQty: 50 });
    const order = async (paymentMethod: string, quantity = 1, extra: Record<string, unknown> = {}) => {
      const res = await shop.call('POST', '/orders', {
        idempotencyKey: randomUUID(),
        channel: 'POS',
        type: 'TAKEAWAY',
        paymentMethod,
        lines: [{ productId: product.data.id, quantity }],
        ...extra,
      });
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      return res.data.order as { orderNo: string; id: string; items: { id: string }[] };
    };
    const payments = async (orderId: string) =>
      (await prismaAdmin.payment.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } })).map((p) => [p.status, Number(p.amount)]);
    return { ...shop, order, payments };
  }

  it('batal pesanan lunas mencatat refund penuh, status bayar Refund, dan riwayat menyebut refund', async () => {
    const shop = await shopWithProduct();
    const paid = await shop.order('CASH', 2);

    const cancelled = await shop.call('POST', `/orders/${paid.orderNo}/cancel`, { reason: 'Pelanggan batal', returnStock: false });
    expect(cancelled.status).toBe(200);
    expect(cancelled.data).toMatchObject({ status: 'CANCELLED', paymentStatus: 'REFUNDED' });
    expect((await shop.payments(paid.id)).sort()).toEqual([['PAID', 40_000], ['REFUNDED', 40_000]]);
    const history = await prismaAdmin.orderStatusHistory.findFirstOrThrow({ where: { orderId: paid.id, toStatus: 'CANCELLED' } });
    expect(history.note).toContain('refund');

    // Batal ulang tidak membuat refund ganda; refund manual setelahnya ditolak.
    await shop.call('POST', `/orders/${paid.orderNo}/cancel`, { reason: 'Pelanggan batal', returnStock: false });
    expect(await shop.payments(paid.id)).toHaveLength(2);
    expect((await shop.call('POST', `/orders/${paid.orderNo}/refund`, { reason: 'lagi' })).status).toBe(409);
  });

  it('refund hanya sisa bayar bila item sudah direfund sebagian lewat ubah item', async () => {
    const shop = await shopWithProduct();
    const paid = await shop.order('CASH', 3);
    const edit = await shop.call('PATCH', `/orders/${paid.orderNo}/items/${paid.items[0]?.id}`, { quantity: 1, note: '', reason: 'Kurangi' });
    expect(edit.status, JSON.stringify(edit.error)).toBe(200);

    await shop.call('POST', `/orders/${paid.orderNo}/cancel`, { reason: 'Pelanggan batal', returnStock: false });
    const rows = await shop.payments(paid.id);
    const net = rows.reduce((sum, [status, amount]) => sum + (status === 'PAID' ? Number(amount) : -Number(amount)), 0);
    expect(net).toBe(0);
  });

  it('kasir boleh membatalkan pesanan lunas (refund otomatis); dapur ditolak', async () => {
    const shop = await shopWithProduct();
    const paid = await shop.order('CASH');
    const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: shop.ownerId } });
    const cancelAs = async (role: 'CASHIER' | 'KITCHEN') => {
      const staff = await prismaAdmin.staff.create({
        data: { tenantId: shop.tenantId, storeId: shop.storeId, name: role, role, pinHash: owner.pinHash, isActive: true, pinUpdatedAt: new Date() },
      });
      const token = app.jwt.sign({ sv: staff.sessionVersion, sub: staff.id, tenantId: shop.tenantId, storeId: shop.storeId, name: role, role });
      return app.inject({
        method: 'POST',
        url: `/api/v1/orders/${paid.orderNo}/cancel`,
        headers: { host: `${shop.slug}.localhost`, authorization: `Bearer ${token}` },
        payload: { reason: 'Pelanggan batal', returnStock: false },
      });
    };

    expect((await cancelAs('KITCHEN')).statusCode).toBe(403);
    const response = await cancelAs('CASHIER');
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().data).toMatchObject({ status: 'CANCELLED', paymentStatus: 'REFUNDED' });
  });

  it('batal pesanan belum bayar tidak membuat refund', async () => {
    const shop = await shopWithProduct();
    const unpaid = await shop.order('UNPAID');
    const cancelled = await shop.call('POST', `/orders/${unpaid.orderNo}/cancel`, { reason: 'Salah input', returnStock: true });
    expect(cancelled.data).toMatchObject({ status: 'CANCELLED', paymentStatus: 'UNPAID' });
    expect(await shop.payments(unpaid.id)).toEqual([]);
  });

  it('batal komplimen (Rp0) tidak membuat baris refund', async () => {
    const shop = await shopWithProduct();
    await prismaAdmin.storeSetting.updateMany({
      where: { tenantId: shop.tenantId },
      data: { paymentMethods: { CASH: true, QRIS: true, CARD: true, UNPAID: true, COMPLIMENT: true } },
    });
    const gift = await shop.order('COMPLIMENT', 1, { complimentReason: 'Tamu' });
    const before = await shop.payments(gift.id);
    const cancelled = await shop.call('POST', `/orders/${gift.orderNo}/cancel`, { reason: 'Salah input', returnStock: true });
    expect(cancelled.status).toBe(200);
    expect(await shop.payments(gift.id)).toEqual(before);
  });
});
