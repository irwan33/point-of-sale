import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

describe('Kasir: nomor meja diketik manual untuk dine-in', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];
  let shop: Awaited<ReturnType<typeof tenantOnPlan>>;
  let productId = '';
  let tableId = '';

  beforeAll(async () => {
    app = await buildApp();
    shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    await prismaAdmin.tenant.update({ where: { id: shop.tenantId }, data: { qrAddon: true } });
    const category = await shop.call('POST', '/categories', { name: 'Minuman' });
    productId = (await shop.call('POST', '/products', { categoryId: category.data.id, name: 'Kopi', price: 20_000, stockQty: 50 })).data.id;
    tableId = (await shop.call('POST', '/tables', { name: 'Meja 01', area: 'INDOOR' })).data.id;
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  const order = (extra: Record<string, unknown>, paymentMethod = 'UNPAID') =>
    shop.call('POST', '/orders', {
      idempotencyKey: randomUUID(),
      channel: 'POS',
      type: 'DINE_IN',
      paymentMethod,
      lines: [{ productId, quantity: 1 }],
      ...extra,
    });

  it('nomor meja bebas tersimpan, tampil sebagai nama meja, bisa dicari, dan satu open order per nomor (tanpa beda huruf besar kecil)', async () => {
    const first = await order({ tableLabel: ' A3 ' });
    expect(first.status, JSON.stringify(first.error)).toBe(200);
    expect(first.data.order.tableName).toBe('A3');
    const saved = await prismaAdmin.order.findFirstOrThrow({ where: { tenantId: shop.tenantId, orderNo: first.data.order.orderNo } });
    expect([saved.tableLabel, saved.tableId]).toEqual(['A3', null]);

    const listed = await shop.call('GET', '/orders?tableLabel=a3&paymentStatus=UNPAID&limit=10');
    expect(listed.data.map((row: { orderNo: string }) => row.orderNo)).toEqual([first.data.order.orderNo]);

    const dup = await order({ tableLabel: 'a3' });
    expect(dup.status).toBe(409);
    expect(JSON.stringify(dup.error)).toContain(first.data.order.orderNo);
    expect((await order({ tableLabel: 'B1' })).status).toBe(200);

    // Setelah lunas, nomor yang sama boleh dipakai lagi.
    expect((await shop.call('POST', `/orders/${first.data.order.orderNo}/payments`, { method: 'CASH' })).status).toBe(200);
    expect((await order({ tableLabel: 'A3' })).status).toBe(200);
  });

  it('pilihan meja lama (tableId, dipakai APK 0.1.2) tetap diterima dan tampil dengan nama mejanya', async () => {
    const legacy = await order({ tableId });
    expect(legacy.status, JSON.stringify(legacy.error)).toBe(200);
    expect(legacy.data.order.tableName).toBe('Meja 01');
  });

  it('dine-in wajib salah satu; tidak boleh keduanya; label hanya dine-in kasir; kosong atau lebih dari 16 huruf ditolak', async () => {
    expect((await order({})).status).toBe(400);
    expect((await order({ tableId, tableLabel: 'A3' })).status).toBe(400);
    expect((await order({ tableLabel: '   ' })).status).toBe(400);
    expect((await order({ tableLabel: 'x'.repeat(17) })).status).toBe(400);
    expect((await order({ type: 'TAKEAWAY', tableLabel: 'A3' })).status).toBe(400);
  });
});
