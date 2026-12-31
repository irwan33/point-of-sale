import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

type App = Awaited<ReturnType<typeof buildApp>>;

describe('DELETE /products/:id/permanent: hapus permanen satu menu', () => {
  let app: App;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  it('menghapus menu, riwayat pesanan tetap utuh, ada audit; menu lain tidak tersentuh', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const category = await shop.call('POST', '/categories', { name: 'Minum' });
    const make = async (name: string) => {
      const res = await shop.call('POST', '/products', { categoryId: category.data.id, name, price: 5_000, stockQty: 10 });
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      return res.data.id as string;
    };
    const susu = await make('Susu');
    await make('Teh');
    const sold = await shop.call('POST', '/orders', {
      idempotencyKey: randomUUID(), channel: 'POS', type: 'TAKEAWAY', paymentMethod: 'CASH', lines: [{ productId: susu, quantity: 2 }],
    });
    expect(sold.status, JSON.stringify(sold.error)).toBe(200);

    const res = await shop.call('DELETE', `/products/${susu}/permanent`);
    expect(res.status, JSON.stringify(res.error)).toBe(200);

    const names = (await prismaAdmin.product.findMany({ where: { storeId: shop.storeId }, select: { name: true } })).map((p) => p.name);
    expect(names).toEqual(['Teh']);
    const item = await prismaAdmin.orderItem.findFirstOrThrow({ where: { tenantId: shop.tenantId } });
    expect([item.productId, item.nameSnapshot, Number(item.unitPrice), item.quantity]).toEqual([null, 'Susu', 5_000, 2]);
    const audit = await prismaAdmin.auditLog.findFirst({ where: { storeId: shop.storeId, action: 'Produk Susu dihapus permanen' } });
    expect(audit?.entityId).toBe(susu);
  });

  it('menu dengan grup pilihan yang pernah terjual: terhapus, pilihan pesanan tetap sebagai riwayat, grup dan pilihan milik toko tidak ikut hilang', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const category = await shop.call('POST', '/categories', { name: 'Steak' });
    const created = await shop.call('POST', '/products', { categoryId: category.data.id, name: 'Steak', price: 30_000, isTracked: false });
    const steak = created.data.id as string;
    const other = (await shop.call('POST', '/products', { categoryId: category.data.id, name: 'Kentang', price: 10_000, isTracked: false })).data.id as string;
    const grp = await shop.call('POST', `/products/${steak}/modifier-groups`, {
      name: 'Saus', minSelect: 1, maxSelect: 1, options: [{ name: 'Lada hitam', price: 2_000 }, { name: 'Jamur', price: 3_000 }],
    });
    expect(grp.status, JSON.stringify(grp.error)).toBe(200);
    const optionId = (await prismaAdmin.modifier.findFirstOrThrow({ where: { storeId: shop.storeId, name: 'Jamur' } })).id;
    const sold = await shop.call('POST', '/orders', {
      idempotencyKey: randomUUID(), channel: 'POS', type: 'TAKEAWAY', paymentMethod: 'CASH',
      lines: [{ productId: steak, quantity: 1, modifierIds: [optionId] }],
    });
    expect(sold.status, JSON.stringify(sold.error)).toBe(200);

    const res = await shop.call('DELETE', `/products/${steak}/permanent`);
    expect(res.status, JSON.stringify(res.error)).toBe(200);

    expect(await prismaAdmin.product.count({ where: { id: steak } })).toBe(0);
    expect(await prismaAdmin.product.count({ where: { id: other } })).toBe(1);
    const item = await prismaAdmin.orderItem.findFirstOrThrow({ where: { tenantId: shop.tenantId }, include: { modifiers: true } });
    expect([item.productId, item.nameSnapshot]).toEqual([null, 'Steak']);
    expect(item.modifiers.map((m) => [m.nameSnapshot, Number(m.price)])).toEqual([['Jamur', 3_000]]);
    expect(await prismaAdmin.modifierGroup.count({ where: { storeId: shop.storeId, name: 'Saus' } })).toBe(1);
  });

  it('id tidak dikenal atau milik toko lain menghasilkan 404 dan tidak menghapus apa pun', async () => {
    const a = await tenantOnPlan(app, 'BASIC', tenantIds);
    const b = await tenantOnPlan(app, 'BASIC', tenantIds);
    const category = await b.call('POST', '/categories', { name: 'Minum' });
    const other = await b.call('POST', '/products', { categoryId: category.data.id, name: 'Milik B', price: 5_000, stockQty: 1 });

    expect((await a.call('DELETE', `/products/${other.data.id}/permanent`)).status).toBe(404);
    expect((await a.call('DELETE', `/products/${randomUUID()}/permanent`)).status).toBe(404);
    expect(await prismaAdmin.product.count({ where: { storeId: b.storeId } })).toBe(1);
  });
});
