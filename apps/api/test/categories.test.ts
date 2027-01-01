import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

type App = Awaited<ReturnType<typeof buildApp>>;

describe('kategori: urutan, ganti nama, hapus (P-013 tahap A)', () => {
  let app: App;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  const names = async (shop: Awaited<ReturnType<typeof tenantOnPlan>>) =>
    ((await shop.call('GET', '/categories')).data as { name: string; sortOrder: number }[]).map((c) => [c.name, c.sortOrder]);

  it('A1 tanpa login 401 dan kasir 403 untuk tambah, ubah, hapus, simpan urutan; data tidak berubah', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const cat = (await shop.call('POST', '/categories', { name: 'Kopi' })).data.id as string;
    const tokenFor = async (role: 'CASHIER' | 'KITCHEN' | 'MANAGER') => {
      const member = await prismaAdmin.staff.create({
        data: { tenantId: shop.tenantId, storeId: shop.storeId, name: role, role, pinHash: 'x', isActive: true },
      });
      return app.jwt.sign({ sub: member.id, tenantId: shop.tenantId, storeId: shop.storeId, name: member.name, role, sv: member.sessionVersion });
    };
    const token = await tokenFor('CASHIER');
    const kitchen = await tokenFor('KITCHEN');
    const manager = await tokenFor('MANAGER');
    const as = async (auth: string | null, method: 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, payload?: object) => {
      const res = await app.inject({
        method, url: `/api/v1${url}`, payload,
        headers: { host: `${shop.slug}.localhost`, ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
      });
      return res.statusCode;
    };
    const calls: [typeof cat extends string ? 'POST' | 'PATCH' | 'DELETE' | 'PUT' : never, string, object?][] = [
      ['POST', '/categories', { name: 'Baru' }],
      ['PATCH', `/categories/${cat}`, { name: 'Ubah' }],
      ['DELETE', `/categories/${cat}`],
      ['PUT', '/categories/order', { ids: [cat] }],
    ];
    for (const [m, u, p] of calls) {
      expect(await as(token, m, u, p), `kasir ${m} ${u}`).toBe(403);
      expect(await as(kitchen, m, u, p), `dapur ${m} ${u}`).toBe(403);
      expect(await as(null, m, u, p), `anon ${m} ${u}`).toBe(401);
    }
    expect(await as(manager, 'PUT', '/categories/order', { ids: [cat] }), 'manajer boleh').toBe(200);
    expect(await names(shop)).toEqual([['Kopi', 0]]);
  });

  it('A2 simpan urutan: 0,1,2 sesuai daftar dan GET mengikuti', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const id: Record<string, string> = {};
    for (const n of ['Kopi', 'Steak', 'Minuman']) id[n] = (await shop.call('POST', '/categories', { name: n, sortOrder: 0 })).data.id;
    const res = await shop.call('PUT', '/categories/order', { ids: [id.Kopi, id.Minuman, id.Steak] });
    expect(res.status, JSON.stringify(res.error)).toBe(200);
    expect(await names(shop)).toEqual([['Kopi', 0], ['Minuman', 1], ['Steak', 2]]);
  });

  it('A3 daftar kurang, berlebih, ganda, atau id tenant lain ditolak 400 dan urutan tidak berubah', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const other = await tenantOnPlan(app, 'BASIC', tenantIds);
    const a = (await shop.call('POST', '/categories', { name: 'A', sortOrder: 0 })).data.id as string;
    const b = (await shop.call('POST', '/categories', { name: 'B', sortOrder: 0 })).data.id as string;
    const foreign = (await other.call('POST', '/categories', { name: 'X' })).data.id as string;
    const bad = [[a], [a, b, a], [a, b, foreign], [a, foreign], [a, b, '00000000-0000-4000-8000-000000000000'], []];
    for (const ids of bad) {
      expect((await shop.call('PUT', '/categories/order', { ids })).status, JSON.stringify(ids)).toBe(400);
    }
    expect(await names(shop)).toEqual([['A', 0], ['B', 0]]);
    expect(await names(other)).toEqual([['X', 0]]);
  });

  it('A4 hapus kategori kosong: hilang dan ada audit', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const id = (await shop.call('POST', '/categories', { name: 'Spam' })).data.id as string;
    expect((await shop.call('DELETE', `/categories/${id}`)).status).toBe(200);
    expect(await names(shop)).toEqual([]);
    expect(await prismaAdmin.auditLog.count({ where: { storeId: shop.storeId, action: 'Kategori Spam dihapus' } })).toBe(1);
  });

  it('A5 hapus kategori berisi menu (aktif atau hanya nonaktif): 409 dengan jumlah, semuanya tetap ada', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const cat = (await shop.call('POST', '/categories', { name: 'Steak' })).data.id as string;
    const ids: string[] = [];
    for (const n of ['S1', 'S2', 'S3']) {
      const r = await shop.call('POST', '/products', { categoryId: cat, name: n, price: 10_000, stockQty: 5 });
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      ids.push(r.data.id);
    }
    await prismaAdmin.product.update({ where: { id: ids[2] }, data: { isActive: false } });
    const res = await shop.call('DELETE', `/categories/${cat}`);
    expect(res.status).toBe(409);
    expect(res.error.details).toEqual({ total: 3, active: 2, inactive: 1 });
    await prismaAdmin.product.updateMany({ where: { categoryId: cat }, data: { isActive: false } });
    const allOff = await shop.call('DELETE', `/categories/${cat}`);
    expect([allOff.status, allOff.error.details]).toEqual([409, { total: 3, active: 0, inactive: 3 }]);
    expect(await prismaAdmin.product.count({ where: { categoryId: cat } })).toBe(3);
    expect(await names(shop)).toEqual([['Steak', 0]]);
  });

  it('A6 ganti nama: kosong, terlalu panjang, atau kembar ditolak; nama sah dirapikan', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const a = (await shop.call('POST', '/categories', { name: 'Kopi' })).data.id as string;
    await shop.call('POST', '/categories', { name: 'Teh' });
    expect((await shop.call('PATCH', `/categories/${a}`, { name: '   ' })).status).toBe(400);
    expect((await shop.call('PATCH', `/categories/${a}`, { name: 'x'.repeat(41) })).status).toBe(400);
    expect((await shop.call('PATCH', `/categories/${a}`, { name: 'Teh' })).status).toBe(409);
    expect((await shop.call('PATCH', `/categories/${a}`, { name: 'Kopi' })).status).toBe(200);
    const ok = await shop.call('PATCH', `/categories/${a}`, { name: '  Kopi Susu  ' });
    expect([ok.status, ok.data.name]).toEqual([200, 'Kopi Susu']);
  });

  it('A7 kategori baru tanpa sortOrder masuk paling atas', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    expect((await shop.call('POST', '/categories', { name: 'Pertama' })).data.sortOrder).toBe(0);
    const ids: string[] = [];
    for (const n of ['A', 'B']) ids.push((await shop.call('POST', '/categories', { name: n })).data.id);
    expect(await names(shop)).toEqual([['B', -2], ['A', -1], ['Pertama', 0]]);
    await shop.call('PUT', '/categories/order', { ids: [...ids, (await prismaAdmin.category.findFirstOrThrow({ where: { storeId: shop.storeId, name: 'Pertama' } })).id] });
    expect((await shop.call('POST', '/categories', { name: 'Baru' })).data.sortOrder).toBe(-1);
    expect((await names(shop))[0]).toEqual(['Baru', -1]);
    // sortOrder eksplisit tetap dihormati.
    expect((await shop.call('POST', '/categories', { name: 'Manual', sortOrder: 7 })).data.sortOrder).toBe(7);
  });

  it('A8 tenant lain: PATCH dan DELETE 404, data tidak berubah', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const other = await tenantOnPlan(app, 'BASIC', tenantIds);
    const foreign = (await other.call('POST', '/categories', { name: 'Milik Lain' })).data.id as string;
    expect((await shop.call('PATCH', `/categories/${foreign}`, { name: 'Curian' })).status).toBe(404);
    expect((await shop.call('DELETE', `/categories/${foreign}`)).status).toBe(404);
    expect(await names(other)).toEqual([['Milik Lain', 0]]);
  });
});
