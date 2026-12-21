import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

describe('Kasir: satu open order per meja', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  it('pesanan dine-in kedua untuk meja yang masih open order ditolak 409 dengan nomor pesanannya; tambah item masuk ke nomor yang sama', async () => {
    // Basic + add-on Meja & QR (diaktifkan sebelum entitlements pertama kali dibaca dan di-cache).
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    await prismaAdmin.tenant.update({ where: { id: shop.tenantId }, data: { qrAddon: true } });
    const category = await shop.call('POST', '/categories', { name: 'Minuman' });
    const product = await shop.call('POST', '/products', { categoryId: category.data.id, name: 'Kopi', price: 20_000, stockQty: 50 });
    const table = await shop.call('POST', '/tables', { name: 'Meja 01', area: 'INDOOR' });
    expect(table.status, JSON.stringify(table.error)).toBe(200);
    const order = (paymentMethod: string, type = 'DINE_IN') =>
      shop.call('POST', '/orders', {
        idempotencyKey: randomUUID(),
        channel: 'POS',
        type,
        paymentMethod,
        ...(type === 'DINE_IN' ? { tableId: table.data.id } : {}),
        lines: [{ productId: product.data.id, quantity: 1 }],
      });

    const first = await order('UNPAID');
    expect(first.status, JSON.stringify(first.error)).toBe(200);
    const orderNo = first.data.order.orderNo as string;

    for (const method of ['UNPAID', 'CASH']) {
      const second = await order(method);
      expect(second.status).toBe(409);
      expect(second.error.details).toEqual({ orderNo });
    }
    expect((await order('CASH', 'TAKEAWAY')).status).toBe(200);

    const added = await shop.call('POST', `/orders/${orderNo}/items`, { lines: [{ productId: product.data.id, quantity: 2 }] });
    expect(added.status, JSON.stringify(added.error)).toBe(200);
    expect(added.data.orderNo).toBe(orderNo);
    const list = await shop.call('GET', `/orders?tableId=${table.data.id}&limit=10`);
    expect(list.data).toHaveLength(1);

    // Setelah dibayar, meja boleh membuka pesanan baru.
    expect((await shop.call('POST', `/orders/${orderNo}/payments`, { method: 'CASH' })).status).toBe(200);
    expect((await order('UNPAID')).status).toBe(200);
  });
});
