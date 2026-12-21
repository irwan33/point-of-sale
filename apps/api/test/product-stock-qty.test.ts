import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

describe('BASIC: QTY jual per produk', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  async function basicShop() {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const category = await shop.call('POST', '/categories', { name: 'Minuman' });
    const order = (productId: string, quantity: number, paymentMethod = 'CASH') =>
      shop.call('POST', '/orders', {
        idempotencyKey: randomUUID(),
        channel: 'POS',
        type: 'TAKEAWAY',
        paymentMethod,
        lines: [{ productId, quantity }],
      });
    const qty = async (productId: string) =>
      (await prismaAdmin.product.findUniqueOrThrow({ where: { id: productId } })).stockQty;
    return { ...shop, categoryId: category.data.id as string, order, qty };
  }

  it('QTY wajib saat membuat produk dan tampil di daftar dengan status stok', async () => {
    const shop = await basicShop();
    const missing = await shop.call('POST', '/products', { categoryId: shop.categoryId, name: 'Kopi', price: 18_000 });
    expect(missing.status).toBe(400);

    const created = await shop.call('POST', '/products', { categoryId: shop.categoryId, name: 'Kopi', price: 18_000, stockQty: 5 });
    expect(created.status).toBe(200);
    expect(created.data.stockQty).toBe(5);
    expect(created.data.stockStatus).toBe('AVAILABLE');

    expect((await shop.call('PATCH', `/products/${created.data.id}`, { stockQty: 2 })).data.stockStatus).toBe('LOW');
    const list = await shop.call('GET', '/products?limit=100');
    expect(list.data.find((row: { id: string }) => row.id === created.data.id)).toMatchObject({ stockQty: 2, capacity: 2 });
  });

  it('penjualan memotong QTY, menolak saat kurang, dan batal mengembalikan QTY', async () => {
    const shop = await basicShop();
    const product = await shop.call('POST', '/products', { categoryId: shop.categoryId, name: 'Teh', price: 10_000, stockQty: 3 });
    const productId = product.data.id as string;

    const sold = await shop.order(productId, 2, 'UNPAID');
    expect(sold.status).toBe(200);
    expect(await shop.qty(productId)).toBe(1);

    const tooMany = await shop.order(productId, 2);
    expect(tooMany.status).toBe(409);
    expect(JSON.stringify(tooMany.error)).toContain('Stok Teh tidak mencukupi');
    expect(await shop.qty(productId)).toBe(1);

    const cancelled = await shop.call('POST', `/orders/${sold.data.order.orderNo}/cancel`, { reason: 'Salah input', returnStock: true });
    expect(cancelled.status).toBe(200);
    expect(await shop.qty(productId)).toBe(3);

    expect((await shop.order(productId, 3)).status).toBe(200);
    expect(await shop.qty(productId)).toBe(0);
    expect((await shop.call('GET', `/products/${productId}`)).data.stockStatus).toBe('OUT');
  });

  it('ubah item pesanan: tambah memotong QTY, kurangi mengembalikan QTY', async () => {
    const shop = await basicShop();
    const product = await shop.call('POST', '/products', { categoryId: shop.categoryId, name: 'Roti', price: 10_000, stockQty: 10 });
    const productId = product.data.id as string;
    const other = await shop.call('POST', '/products', { categoryId: shop.categoryId, name: 'Air', price: 5_000, stockQty: 10 });
    const created = await shop.call('POST', '/orders', {
      idempotencyKey: randomUUID(),
      channel: 'POS',
      type: 'TAKEAWAY',
      paymentMethod: 'UNPAID',
      lines: [
        { productId, quantity: 2 },
        { productId: other.data.id, quantity: 1 },
      ],
    });
    expect(created.status).toBe(200);
    const orderNo = created.data.order.orderNo as string;
    const item = (created.data.order.items as Array<{ id: string; quantity: number }>).find((row) => row.quantity === 2);

    const up = await shop.call('PATCH', `/orders/${orderNo}/items/${item?.id}`, { quantity: 5, note: '', reason: 'Tambah' });
    expect(up.status).toBe(200);
    expect(await shop.qty(productId)).toBe(5);

    const down = await shop.call('PATCH', `/orders/${orderNo}/items/${item?.id}`, { quantity: 0, note: '', reason: 'Hapus' });
    expect(down.status).toBe(200);
    expect(await shop.qty(productId)).toBe(10);
  });

  it('produk lama tanpa QTY dianggap habis di POS dan menu publik', async () => {
    const shop = await basicShop();
    const product = await shop.call('POST', '/products', { categoryId: shop.categoryId, name: 'Lama', price: 10_000, stockQty: 4 });
    await prismaAdmin.product.update({ where: { id: product.data.id }, data: { stockQty: null } });

    expect((await shop.call('GET', `/products/${product.data.id}`)).data).toMatchObject({ stockQty: null, stockStatus: 'OUT' });
    expect((await shop.order(product.data.id, 1)).status).toBe(409);
  });
});
