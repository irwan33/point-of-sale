import { randomUUID } from 'node:crypto';

import type { ProductImportBasicRow, ProductImportRow } from '@pos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

type App = Awaited<ReturnType<typeof buildApp>>;

const basicRow = (r: number, menuName: string, extra: Partial<ProductImportBasicRow> = {}): ProductImportBasicRow => ({
  row: r, menuName, category: 'Minum', price: null, costPrice: null, stockQty: null, description: null, status: null, ...extra,
});
const expertRow = (r: number, menuName: string, extra: Partial<ProductImportRow> = {}): ProductImportRow => ({
  row: r, menuName, category: 'Minum', price: null, description: null, channels: null, status: null,
  ingredientName: null, quantity: null, unit: null, ingredientCost: null, ...extra,
});

describe('impor CSV mode "ganti seluruh menu": menu yang tidak ada di berkas dihapus permanen', () => {
  let app: App;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  async function shopWith(plan: 'BASIC' | 'USAHA', names: string[]) {
    const shop = await tenantOnPlan(app, plan, tenantIds);
    const category = await shop.call('POST', '/categories', { name: 'Minum' });
    const ids: Record<string, string> = {};
    for (const name of names) {
      const res = await shop.call('POST', '/products', { categoryId: category.data.id, name, price: 5_000, stockQty: 10 });
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      ids[name] = res.data.id;
    }
    const names_ = async () => (await prismaAdmin.product.findMany({ where: { storeId: shop.storeId }, select: { name: true } })).map((p) => p.name).sort();
    return { ...shop, ids, names: names_ };
  }

  it('Basic: pratinjau menghitung yang akan hilang tanpa mengubah apa pun; simpan menghapus, riwayat pesanan utuh, ada audit', async () => {
    const shop = await shopWith('BASIC', ['Teh', 'Kopi', 'Susu']);
    // Riwayat: Susu pernah terjual.
    const sold = await shop.call('POST', '/orders', {
      idempotencyKey: randomUUID(), channel: 'POS', type: 'TAKEAWAY', paymentMethod: 'CASH', lines: [{ productId: shop.ids.Susu, quantity: 2 }],
    });
    expect(sold.status, JSON.stringify(sold.error)).toBe(200);

    const payload = {
      rows: [basicRow(2, 'Teh', { price: 6_000 }), basicRow(3, 'Jus', { price: 9_000, stockQty: 4 })],
      rowErrors: [],
      fileLastModified: null,
      replaceAll: true,
    };
    const preview = await shop.call('POST', '/products/import/preview', payload);
    expect(preview.status, JSON.stringify(preview.error)).toBe(200);
    expect(preview.data.summary.removedMenus).toBe(2);
    expect(preview.data.removedNames).toEqual(['Kopi', 'Susu']);
    expect(await shop.names()).toEqual(['Kopi', 'Susu', 'Teh']);

    const saved = await shop.call('POST', '/products/import', payload);
    expect(saved.status, JSON.stringify(saved.error)).toBe(200);
    expect(saved.data.saved.removed).toBe(2);
    expect(await shop.names()).toEqual(['Jus', 'Teh']);

    const item = await prismaAdmin.orderItem.findFirstOrThrow({ where: { tenantId: shop.tenantId } });
    expect([item.productId, item.nameSnapshot, Number(item.unitPrice), item.quantity]).toEqual([null, 'Susu', 5_000, 2]);
    const audits = await prismaAdmin.auditLog.findMany({ where: { storeId: shop.storeId, action: { startsWith: 'Produk ', contains: 'dihapus' } } });
    expect(audits.map((a) => a.action).sort()).toEqual(['Produk Kopi dihapus (impor CSV, ganti seluruh menu)', 'Produk Susu dihapus (impor CSV, ganti seluruh menu)']);
  });

  it('tanpa replaceAll tidak ada yang dihapus; berkas yang masih bergalat menolak mode ganti dan tidak menghapus apa pun', async () => {
    const shop = await shopWith('BASIC', ['Teh', 'Kopi']);
    const rows = [basicRow(2, 'Teh', { price: 6_000 })];
    const plain = await shop.call('POST', '/products/import', { rows, rowErrors: [], fileLastModified: null });
    expect(plain.status).toBe(200);
    expect(plain.data.summary.removedMenus).toBeUndefined();
    expect(await shop.names()).toEqual(['Kopi', 'Teh']);

    // Menu baru tanpa harga = galat; Kopi tidak ada di berkas tetapi tidak boleh terhapus.
    const bad = { rows: [...rows, basicRow(3, 'Jus')], rowErrors: [], fileLastModified: null, replaceAll: true };
    const preview = await shop.call('POST', '/products/import/preview', bad);
    expect(preview.status).toBe(200);
    expect(preview.data.summary.removedMenus).toBe(0);
    expect(JSON.stringify(preview.data.issues)).toContain('Ganti seluruh menu tidak dijalankan');
    const refused = await shop.call('POST', '/products/import', bad);
    expect(refused.status).toBe(400);
    expect(await shop.names()).toEqual(['Kopi', 'Teh']);
  });

  it('nama dicocokkan tanpa beda huruf besar kecil; hanya menu outlet ini yang terhapus', async () => {
    const shop = await shopWith('BASIC', ['Es Teh', 'Kopi']);
    const other = await shopWith('BASIC', ['Kopi']);
    const payload = { rows: [basicRow(2, 'ES TEH', { price: 7_000 })], rowErrors: [], fileLastModified: null, replaceAll: true };
    const res = await shop.call('POST', '/products/import', payload);
    expect(res.status, JSON.stringify(res.error)).toBe(200);
    expect(res.data.saved.removed).toBe(1);
    // Es Teh cocok walau beda huruf besar kecil: menu lama dipertahankan (id sama), hanya Kopi yang hilang.
    const left = await prismaAdmin.product.findMany({ where: { storeId: shop.storeId } });
    expect(left.map((p) => p.id)).toEqual([shop.ids['Es Teh']]);
    expect(await other.names()).toEqual(['Kopi']);
  });

  it('Expert: resep dan kanal ikut terhapus, bahan tetap ada', async () => {
    const shop = await shopWith('USAHA', ['Lama', 'Tetap']);
    const ingredient = await shop.call('POST', '/ingredients', { name: 'Gula', baseUnit: 'g', costPerBaseUnit: 10, initialStock: 100 });
    expect(ingredient.status).toBe(200);
    const recipe = await shop.call('PUT', `/products/${shop.ids.Lama}/recipe`, { isTracked: true, items: [{ ingredientId: ingredient.data.id, quantity: 5 }] });
    expect(recipe.status, JSON.stringify(recipe.error)).toBe(200);

    const payload = {
      rows: [expertRow(2, 'Tetap', { price: 6_000 }), expertRow(3, 'Baru', { price: 9_000 })],
      rowErrors: [],
      updateIngredientPrices: false,
      replaceAll: true,
    };
    const preview = await shop.call('POST', '/products/import/preview', payload);
    expect(preview.status, JSON.stringify(preview.error)).toBe(200);
    expect(preview.data.summary.removedMenus).toBe(1);
    expect(preview.data.removedNames).toEqual(['Lama']);

    const saved = await shop.call('POST', '/products/import', payload);
    expect(saved.status, JSON.stringify(saved.error)).toBe(200);
    expect(saved.data.saved.removed).toBe(1);
    expect(await shop.names()).toEqual(['Baru', 'Tetap']);
    expect(await prismaAdmin.recipeItem.count({ where: { productId: shop.ids.Lama } })).toBe(0);
    expect(await prismaAdmin.productChannelPublication.count({ where: { productId: shop.ids.Lama } })).toBe(0);
    expect(await prismaAdmin.ingredient.count({ where: { storeId: shop.storeId, name: 'Gula' } })).toBe(1);
  });
});
