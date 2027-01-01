import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

type App = Awaited<ReturnType<typeof buildApp>>;
type Product = { id: string; category: { id: string }; extraCategoryIds: string[] };

describe('kategori tambahan per menu (Favorite)', () => {
  let app: App;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  async function setup() {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const coffee = (await shop.call('POST', '/categories', { name: 'Coffee' })).data.id as string;
    const fav = (await shop.call('POST', '/categories', { name: 'Favorite' })).data.id as string;
    const cap = await shop.call('POST', '/products', { categoryId: coffee, name: 'Cappuccino', price: 20_000, stockQty: 5 });
    expect(cap.status, JSON.stringify(cap.error)).toBe(200);
    return { shop, coffee, fav, capId: cap.data.id as string };
  }
  const listIds = async (shop: Awaited<ReturnType<typeof tenantOnPlan>>, categoryId: string) =>
    ((await shop.call('GET', `/products?categoryId=${categoryId}`)).data as Product[]).map((p) => p.id);

  it('E1 menu Coffee masuk ke Favorite: tetap di Coffee, muncul di kedua filter, kategori utama tidak berubah', async () => {
    const { shop, coffee, fav, capId } = await setup();
    const res = await shop.call('PATCH', `/products/${capId}`, { extraCategoryIds: [fav] });
    expect(res.status, JSON.stringify(res.error)).toBe(200);
    expect([res.data.category.id, res.data.extraCategoryIds]).toEqual([coffee, [fav]]);
    expect(res.data.extraCategories).toEqual([{ id: fav, name: 'Favorite', sortOrder: -1 }]);
    expect(await listIds(shop, coffee)).toEqual([capId]);
    expect(await listIds(shop, fav)).toEqual([capId]);
    const cats = (await shop.call('GET', '/categories')).data as { id: string; productCount: number }[];
    expect(cats.find((c) => c.id === fav)?.productCount).toBe(1);
  });

  it('E2 dibuat langsung dengan kategori tambahan; kategori utama di daftar tambahan diabaikan; id toko lain 400', async () => {
    const { shop, coffee, fav } = await setup();
    const ok = await shop.call('POST', '/products', { categoryId: coffee, extraCategoryIds: [fav, coffee, fav], name: 'Latte', price: 22_000, stockQty: 3 });
    expect(ok.status, JSON.stringify(ok.error)).toBe(200);
    expect(ok.data.extraCategoryIds).toEqual([fav]);
    const bad = await shop.call('POST', '/products', { categoryId: coffee, extraCategoryIds: [randomUUID()], name: 'Mocha', price: 1_000, stockQty: 1 });
    expect(bad.status).toBe(400);
    const badPatch = await shop.call('PATCH', `/products/${ok.data.id}`, { extraCategoryIds: [randomUUID()] });
    expect(badPatch.status).toBe(400);
    expect(((await shop.call('GET', `/products/${ok.data.id}`)).data as Product).extraCategoryIds).toEqual([fav]);
  });

  it('E3 keluarkan dari Favorite; ubah kategori utama ke Favorite membuang Favorite dari tambahan; ubah nama tidak menyentuh tambahan', async () => {
    const { shop, coffee, fav, capId } = await setup();
    await shop.call('PATCH', `/products/${capId}`, { extraCategoryIds: [fav] });
    const rename = await shop.call('PATCH', `/products/${capId}`, { name: 'Cappuccino Besar' });
    expect(rename.data.extraCategoryIds).toEqual([fav]);
    const moved = await shop.call('PATCH', `/products/${capId}`, { categoryId: fav });
    expect([moved.data.category.id, moved.data.extraCategoryIds]).toEqual([fav, []]);
    const back = await shop.call('PATCH', `/products/${capId}`, { categoryId: coffee, extraCategoryIds: [fav] });
    expect(back.data.extraCategoryIds).toEqual([fav]);
    const out = await shop.call('PATCH', `/products/${capId}`, { extraCategoryIds: [] });
    expect(out.data.extraCategoryIds).toEqual([]);
    expect(await listIds(shop, fav)).toEqual([]);
  });

  it('E4 hapus kategori yang hanya berisi menu tambahan ditolak 409; setelah menu dikeluarkan bisa dihapus', async () => {
    const { shop, fav, capId } = await setup();
    await shop.call('PATCH', `/products/${capId}`, { extraCategoryIds: [fav] });
    const blocked = await shop.call('DELETE', `/categories/${fav}`);
    expect([blocked.status, blocked.error.details]).toEqual([409, { total: 1, active: 1, inactive: 0 }]);
    await shop.call('PATCH', `/products/${capId}`, { extraCategoryIds: [] });
    expect((await shop.call('DELETE', `/categories/${fav}`)).status).toBe(200);
  });

  it('E5 hapus permanen menu membuang tautan tambahan dan Favorite kosong lagi', async () => {
    const { shop, fav, capId } = await setup();
    await shop.call('PATCH', `/products/${capId}`, { extraCategoryIds: [fav] });
    expect((await shop.call('DELETE', `/products/${capId}/permanent`)).status).toBe(200);
    expect((await shop.call('DELETE', `/categories/${fav}`)).status).toBe(200);
  });
});
