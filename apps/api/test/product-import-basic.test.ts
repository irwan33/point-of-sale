import { randomUUID } from 'node:crypto';

import {
  PRODUCT_IMPORT_BASIC_FILE_IN_EXPERT,
  PRODUCT_IMPORT_EXPERT_FILE_IN_BASIC,
  type ProductBasicExportRow,
  type ProductImportBasicResult,
  type ProductImportBasicRow,
} from '@pos/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { productImportHooks } from '../src/lib/product-import';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

type App = Awaited<ReturnType<typeof buildApp>>;
type Saved = ProductImportBasicResult & { saved: NonNullable<ProductImportBasicResult['saved']> };

function row(r: number, menuName: string, extra: Partial<ProductImportBasicRow> = {}): ProductImportBasicRow {
  return { row: r, menuName, category: null, price: null, costPrice: null, stockQty: null, description: null, status: null, ...extra };
}

const body = (rows: ProductImportBasicRow[], fileLastModified: number | null = null) => ({ rows, rowErrors: [], fileLastModified });

/** Potret semua yang tidak boleh berubah oleh pratinjau atau impor ulang tanpa perubahan. */
async function snapshot(storeId: string) {
  const [products, categories, channels, audits] = await Promise.all([
    prismaAdmin.product.findMany({ where: { storeId }, orderBy: { id: 'asc' } }),
    prismaAdmin.category.findMany({ where: { storeId }, orderBy: { id: 'asc' } }),
    prismaAdmin.productChannelPublication.findMany({ where: { product: { storeId } }, orderBy: { id: 'asc' } }),
    prismaAdmin.auditLog.count({ where: { storeId } }),
  ]);
  return JSON.stringify({ products, categories, channels, audits });
}

async function productByName(storeId: string, name: string) {
  return prismaAdmin.product.findFirstOrThrow({ where: { storeId, name }, include: { category: true, channels: true, recipeItems: true } });
}

function errorsOf(result: ProductImportBasicResult) {
  return result.issues.filter((i) => i.level === 'ERROR');
}

function toImportRows(rows: ProductBasicExportRow[]): ProductImportBasicRow[] {
  return rows.map((r, index) =>
    row(index + 2, r.menuName, {
      category: r.category,
      price: r.price,
      costPrice: r.costPrice,
      stockQty: r.stockQty,
      description: r.description || null,
      status: r.isActive ? 'ACTIVE' : 'INACTIVE',
    }),
  );
}

describe('impor/ekspor CSV menu Basic (P-008a/b/c)', () => {
  let app: App;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
  });
  afterEach(() => {
    productImportHooks.beforeStep = async () => {};
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  async function basicShop() {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const category = async (name: string) => {
      const res = await shop.call('POST', '/categories', { name });
      expect(res.status).toBe(200);
      return res.data.id as string;
    };
    const product = async (data: Record<string, unknown>) => {
      const res = await shop.call('POST', '/products', data);
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      return res.data.id as string;
    };
    const order = (productId: string, quantity: number) =>
      shop.call('POST', '/orders', { idempotencyKey: randomUUID(), channel: 'POS', type: 'TAKEAWAY', paymentMethod: 'CASH', lines: [{ productId, quantity }] });
    const sell = async (productId: string, quantity: number) => {
      const res = await order(productId, quantity);
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      return prismaAdmin.order.findUniqueOrThrow({ where: { id: res.data.order.id } });
    };
    const preview = async (payload: object) => {
      const res = await shop.call('POST', '/products/import/preview', payload);
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      return res.data as ProductImportBasicResult;
    };
    const save = async (payload: object) => {
      const res = await shop.call('POST', '/products/import', payload);
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      return res.data as Saved;
    };
    return { ...shop, category, product, order, sell, preview, save };
  }

  it('a8/b8/c6: tanpa masuk 401, kasir/dapur 403, manajer boleh; Expert ditolak jelas untuk muatan Basic dan ekspor tetap format Expert', async () => {
    const shop = await basicShop();
    const payload = body([row(2, 'Teh', { category: 'Minum', price: 5000, stockQty: 10 })]);
    const routes = [
      ['POST', '/products/import/preview'],
      ['POST', '/products/import'],
      ['GET', '/products/export'],
    ] as const;
    const before = await snapshot(shop.storeId);
    for (const [method, url] of routes) {
      const anon = await app.inject({ method, url: `/api/v1${url}`, headers: { host: `${shop.slug}.localhost` }, payload: method === 'POST' ? payload : undefined });
      expect(anon.statusCode, `${url} tanpa masuk`).toBe(401);
    }
    for (const role of ['CASHIER', 'KITCHEN'] as const) {
      await prismaAdmin.staff.update({ where: { id: shop.ownerId }, data: { role } });
      for (const [method, url] of routes) {
        expect((await shop.call(method, url, method === 'POST' ? payload : undefined)).status, `${url} ${role}`).toBe(403);
      }
    }
    expect(await snapshot(shop.storeId)).toBe(before);
    await prismaAdmin.staff.update({ where: { id: shop.ownerId }, data: { role: 'MANAGER' } });
    expect((await shop.preview(payload)).summary.newMenus).toBe(1);
    expect((await shop.call('GET', '/products/export')).status).toBe(200);
    await prismaAdmin.staff.update({ where: { id: shop.ownerId }, data: { role: 'OWNER' } });

    const expert = await tenantOnPlan(app, 'USAHA', tenantIds);
    for (const url of ['/products/import/preview', '/products/import']) {
      const res = await expert.call('POST', url, payload);
      expect([res.status, res.error?.message], `Expert ${url}`).toEqual([400, PRODUCT_IMPORT_BASIC_FILE_IN_EXPERT]);
    }
    const expertCategory = await expert.call('POST', '/categories', { name: 'Minum' });
    await expert.call('POST', '/products', { name: 'Teh', categoryId: expertCategory.data.id, price: 5000 });
    const exported = await expert.call('GET', '/products/export');
    expect(exported.status).toBe(200);
    expect(exported.data.rows[0]).toHaveProperty('ingredientName');
    expect(exported.data.rows[0]).not.toHaveProperty('stockQty');
    expect(await prismaAdmin.product.findFirstOrThrow({ where: { storeId: expert.storeId, name: 'Teh' } })).toMatchObject({ stockQty: null, costPrice: null });
  });

  it('a7/b8: muatan format Expert, resep, ingredientId ditolak seluruhnya; jalur resep dan bahan tetap 402; tanpa perubahan', async () => {
    const shop = await basicShop();
    const categoryId = await shop.category('Minum');
    const productId = await shop.product({ name: 'Teh', categoryId, price: 5000, stockQty: 40 });
    const before = await snapshot(shop.storeId);
    const expertRow = { row: 2, menuName: 'Teh', category: 'Minum', price: 5000, description: null, channels: null, status: null, ingredientName: 'Gula', quantity: 5, unit: 'g', ingredientCost: 10 };
    const payloads = [
      { rows: [expertRow], rowErrors: [], updateIngredientPrices: false },
      { rows: [{ ...expertRow, ingredientName: null, quantity: null, unit: null, ingredientCost: null }], rowErrors: [] },
      body([{ ...row(2, 'Teh', { category: 'Minum', price: 5000, stockQty: 5 }), recipe: [{ ingredientId: randomUUID(), quantity: 1 }] } as ProductImportBasicRow]),
      body([{ ...row(2, 'Teh', { category: 'Minum', price: 5000, stockQty: 5 }), ingredientId: randomUUID() } as ProductImportBasicRow]),
      { ...body([row(2, 'Teh', { category: 'Minum', price: 5000, stockQty: 5 })]), recipe: [{ ingredientId: randomUUID(), quantity: 1 }] },
    ];
    for (const [i, payload] of payloads.entries()) {
      for (const url of ['/products/import/preview', '/products/import']) {
        const res = await shop.call('POST', url, payload);
        expect([res.status, res.error?.message], `muatan ${i} ${url}`).toEqual([400, PRODUCT_IMPORT_EXPERT_FILE_IN_BASIC]);
      }
    }
    const recipe = await shop.call('PUT', `/products/${productId}/recipe`, { isTracked: true, items: [{ ingredientId: randomUUID(), quantity: 1 }] });
    expect([recipe.status, recipe.error?.code]).toEqual([402, 'fitur_tidak_tersedia']);
    const ingredients = await shop.call('GET', '/ingredients');
    expect([ingredients.status, ingredients.error?.code]).toEqual([402, 'fitur_tidak_tersedia']);
    expect((await shop.call('POST', '/ingredients', { name: 'Gula', baseUnit: 'g', costPerBaseUnit: 10 })).status).toBe(402);
    expect(await snapshot(shop.storeId)).toBe(before);
  });

  it('a2/b8: angka di API: bulat 0 sah untuk HPP dan Stok; pecahan, negatif, teks, lewat batas, Harga 0 ditolak 400 tanpa perubahan', async () => {
    const shop = await basicShop();
    await shop.product({ name: 'Teh', categoryId: await shop.category('Minum'), price: 5000, stockQty: 40, costPrice: 1500 });
    const ok = await shop.preview(body([
      row(2, 'Kopi', { category: 'Minum', price: 25000, costPrice: 5000, stockQty: 5000 }),
      row(3, 'Air', { category: 'Minum', price: 3000, costPrice: 0, stockQty: 0 }),
      row(4, 'Roti', { category: 'Makan', price: 1_000_000, costPrice: 1_000_000_000, stockQty: 1_000_000 }),
    ]));
    expect(errorsOf(ok)).toEqual([]);
    expect(ok.summary.newMenus).toBe(3);

    const before = await snapshot(shop.storeId);
    const bad: [string, Partial<ProductImportBasicRow> | Record<string, unknown>][] = [
      ['Harga 0', { price: 0 }],
      ['Harga pecahan', { price: 12.5 }],
      ['Harga negatif', { price: -1 }],
      ['Harga teks', { price: '25.000' }],
      ['HPP pecahan', { costPrice: 12.5 }],
      ['HPP negatif', { costPrice: -1 }],
      ['HPP teks', { costPrice: '5.000' }],
      ['HPP > 1.000.000.000', { costPrice: 1_000_000_001 }],
      ['Stok pecahan', { stockQty: 12.5 }],
      ['Stok teks', { stockQty: '5000' }],
      ['Stok > 1.000.000', { stockQty: 1_000_001 }],
      ['Stok 1e3 sebagai teks', { stockQty: '1e3' }],
    ];
    for (const [label, extra] of bad) {
      const rows = [{ ...row(2, 'Teh', { category: 'Minum', price: 5000, costPrice: 1500, stockQty: 5 }), ...extra }];
      for (const url of ['/products/import/preview', '/products/import']) {
        const res = await shop.call('POST', url, body(rows as ProductImportBasicRow[]));
        expect([res.status, res.error?.code], `${label} ${url}`).toEqual([400, 'VALIDATION_ERROR']);
      }
    }
    expect(await snapshot(shop.storeId)).toBe(before);
  });

  it('a1/a3/a4: pratinjau tidak menulis; stok 40 -> 5 tampil lama/baru dan tetap 40; sel kosong/sama tidak dihitung; peringatan HPP dan stok', async () => {
    const shop = await basicShop();
    const categoryId = await shop.category('Minuman');
    await shop.product({ name: 'Es Teh', categoryId, price: 5000, costPrice: 1500, stockQty: 40 });
    await shop.product({ name: 'Kopi', categoryId, price: 10000, costPrice: 3000, stockQty: 40 });
    await shop.product({ name: 'Jus', categoryId, price: 9000, costPrice: 2000, stockQty: 40 });
    await shop.product({ name: 'Susu', categoryId, price: 8000, costPrice: 2500, stockQty: 40 });
    const before = await snapshot(shop.storeId);

    const result = await shop.preview(body([
      row(3, 'Es Teh', { category: 'Minuman', price: 5000, stockQty: 5 }),
      row(4, 'Kopi', { category: 'Minuman', price: 10000 }),
      row(5, 'Jus', { category: 'Minuman', price: 9000, stockQty: 40 }),
      row(6, 'Susu', { category: 'Minuman', price: 8500, costPrice: 2600 }),
      row(7, 'Roti Baru', { category: 'Makanan', price: 7000 }),
      row(8, 'Air Baru', { category: 'Minuman', price: 3000, stockQty: 0 }),
      row(9, 'Gorengan', { category: 'Makanan', price: 5000, costPrice: 0, stockQty: 10 }),
      row(10, 'Rugi', { category: 'Makanan', price: 5000, costPrice: 6000, stockQty: 10 }),
    ], 0));
    expect(await snapshot(shop.storeId)).toBe(before);
    expect((await productByName(shop.storeId, 'Es Teh')).stockQty).toBe(40);

    const menu = (name: string) => result.menus.find((m) => m.name === name);
    const msgs = (r: number) => result.issues.filter((i) => i.row === r).map((i) => `${i.level}:${i.message}`);
    expect(result.summary).toMatchObject({ newMenus: 3, updatedMenus: 2, unchangedMenus: 2, skippedMenus: 1, stockChanges: 1, hppChanges: 1, newMenusOutOfStock: 1 });
    expect(menu('Es Teh')).toMatchObject({ action: 'UPDATE', stockQty: { old: 40, new: 5 }, costPrice: null, price: null });
    expect(msgs(3)).toEqual([
      'WARNING:Baris 3, Es Teh: Stok akan diganti: 40 menjadi 5.',
      'WARNING:Baris 3, Es Teh: Berkas disimpan sebelum menu ini terakhir berubah; stok mungkin sudah berubah karena penjualan.',
    ]);
    expect(menu('Kopi')).toMatchObject({ action: 'UNCHANGED', stockQty: null });
    expect(menu('Jus')).toMatchObject({ action: 'UNCHANGED', stockQty: null });
    expect([...msgs(4), ...msgs(5)]).toEqual([]);
    expect(menu('Susu')).toMatchObject({ action: 'UPDATE', price: { old: 8000, new: 8500 }, costPrice: { old: 2500, new: 2600 }, stockQty: null });
    expect(msgs(6)).toEqual([]);
    expect(msgs(7)).toEqual(['ERROR:Baris 7, Roti Baru: Stok wajib diisi untuk menu baru.']);
    expect(menu('Roti Baru')?.action).toBe('SKIPPED');
    expect(msgs(8)).toEqual([
      'WARNING:Baris 8, Air Baru: HPP kosong: laba menu ini dihitung sama dengan harga jual (modal Rp 0).',
      'WARNING:Baris 8, Air Baru: Stok 0: menu tampil habis di kasir.',
    ]);
    expect(msgs(9)).toEqual(['WARNING:Baris 9, Gorengan: HPP Rp 0: laba menu ini sama dengan harga jual.']);
    expect(msgs(10)).toEqual(['WARNING:Baris 10, Rugi: HPP lebih besar dari harga jual, menu ini merugi.']);

    // Tanpa waktu berkas atau berkas lebih baru: tidak ada peringatan berkas lebih tua.
    const fresh = await shop.preview(body([row(2, 'Es Teh', { category: 'Minuman', price: 5000, stockQty: 5 })], Date.now() + 60_000));
    expect(fresh.issues.map((i) => i.message)).toEqual(['Baris 2, Es Teh: Stok akan diganti: 40 menjadi 5.']);
    expect(await snapshot(shop.storeId)).toBe(before);
  });

  it('a5/a6: nama dan kategori dicocokkan tanpa beda huruf/spasi termasuk menu nonaktif; nama ganda menunjuk kedua baris; galat baris jelas', async () => {
    const shop = await basicShop();
    const categoryId = await shop.category('Minuman');
    const off = await shop.product({ name: 'Es Teh', categoryId, price: 5000, stockQty: 3 });
    await shop.call('DELETE', `/products/${off}`);
    expect((await productByName(shop.storeId, 'Es Teh')).isActive).toBe(false);

    const result = await shop.preview(body([
      row(2, ' ES  TEH ', { category: ' minuman ', price: 5000 }),
      row(3, 'Kopi', { category: 'MINUMAN', price: 9000, stockQty: 1 }),
      row(4, 'kopi ', { category: 'Minuman', price: 9000, stockQty: 1 }),
      row(6, 'Kategori Panjang', { category: 'K'.repeat(41), price: 1000, stockQty: 1 }),
      row(7, 'Tanpa Kategori', { price: 1000, stockQty: 1 }),
      row(8, 'Tanpa Harga', { category: 'Minuman', stockQty: 1 }),
    ]));
    expect(result.menus.find((m) => m.name === 'ES  TEH')).toMatchObject({ action: 'UPDATE' });
    expect(errorsOf(result).map((i) => i.message)).toEqual([
      'Baris 3, Kopi: Nama menu sama dengan baris lain (baris 3, 4). Satu menu cukup satu baris.',
      'Baris 4, kopi: Nama menu sama dengan baris lain (baris 3, 4). Satu menu cukup satu baris.',
      'Baris 6, Kategori Panjang: Kategori maksimal 40 huruf.',
      'Baris 7, Tanpa Kategori: Kategori wajib diisi.',
      'Baris 8, Tanpa Harga: Harga jual wajib diisi.',
    ]);
    expect(result.issues.some((i) => /costPrice|stockQty|product_name/.test(i.message))).toBe(false);

    // Nama 81 huruf ditolak di batas skema (galat baris dari pembaca berkas di peramban).
    const tooLong = await shop.call('POST', '/products/import/preview', body([row(2, 'K'.repeat(81), { category: 'Minuman', price: 1000, stockQty: 1 })]));
    expect(tooLong.status).toBe(400);

    // Simpan: menu nonaktif tetap nonaktif saat Status kosong, kategori tidak bertambah.
    const saved = await shop.save(body([row(2, ' ES  TEH ', { category: ' minuman ', price: 5000 })]));
    expect(saved.saved.failed).toEqual([]);
    expect(await prismaAdmin.category.count({ where: { storeId: shop.storeId } })).toBe(1);
    expect(await prismaAdmin.product.count({ where: { storeId: shop.storeId } })).toBe(1);
    expect((await prismaAdmin.product.findFirstOrThrow({ where: { id: off } })).isActive).toBe(false);
  });

  it('b1/b3: menu baru HPP 1500 Stok 50 tersimpan benar; dijual 2 porsi = hppAmount 3000; Stok 0 tidak bisa dijual; HPP kosong = null dan hppAmount 0', async () => {
    const shop = await basicShop();
    const res = await shop.save(body([
      row(2, 'Es Teh', { category: 'Minuman Baru', price: 5000, costPrice: 1500, stockQty: 50 }),
      row(3, 'Air', { category: 'Minuman Baru', price: 3000, stockQty: 0 }),
      row(4, 'Roti', { category: 'Makanan', price: 10000, stockQty: 10 }),
    ]));
    expect(res.saved).toEqual({ menus: 3, failed: [] });
    expect(res.summary.newMenusOutOfStock).toBe(1);

    const p = await productByName(shop.storeId, 'Es Teh');
    expect([p.isActive, Number(p.price), p.costPrice, p.stockQty, p.isTracked, p.recipeItems.length, p.category.name, p.imageUrl])
      .toEqual([true, 5000, 1500, 50, false, 0, 'Minuman Baru', '']);
    expect(Number.isInteger(p.costPrice)).toBe(true);
    expect(p.channels.filter((c) => c.isPublished).map((c) => c.channel).sort()).toEqual(['POS', 'QR', 'WEB']);
    expect((await productByName(shop.storeId, 'Roti')).costPrice).toBeNull();

    const order = await shop.sell(p.id, 2);
    expect(Number(order.hppAmount)).toBe(3000);
    expect(Number(order.subtotal ?? order.total) - Number(order.hppAmount)).toBe(7000);
    expect((await productByName(shop.storeId, 'Es Teh')).stockQty).toBe(48);
    expect(Number((await shop.sell((await productByName(shop.storeId, 'Roti')).id, 1)).hppAmount)).toBe(0);

    const air = await productByName(shop.storeId, 'Air');
    expect((await shop.call('GET', `/products/${air.id}`)).data.stockStatus).toBe('OUT');
    expect((await shop.order(air.id, 1)).status).toBe(409);
    expect((await productByName(shop.storeId, 'Air')).stockQty).toBe(0);

    // HPP menu lama 1500 -> 2000: pesanan lama tetap, pesanan berikutnya 2000.
    const changed = await shop.save(body([row(2, 'Es Teh', { category: 'Minuman Baru', price: 5000, costPrice: 2000 })]));
    expect(changed.summary.hppChanges).toBe(1);
    expect(Number((await prismaAdmin.order.findUniqueOrThrow({ where: { id: order.id } })).hppAmount)).toBe(3000);
    expect(Number((await shop.sell(p.id, 1)).hppAmount)).toBe(2000);
  });

  it('b2: stok 40 -> 5 tercatat audit lama/baru; sel kosong tetap 40 tanpa audit stok; jual 3 sesudah impor = 2; Stok 0; status dan menu lain tidak tersentuh', async () => {
    const shop = await basicShop();
    const categoryId = await shop.category('Minuman');
    const tehId = await shop.product({ name: 'Es Teh', categoryId, price: 5000, costPrice: 1500, stockQty: 40, description: 'Manis', publishedChannels: ['POS'] });
    const otherId = await shop.product({ name: 'Tak Disentuh', categoryId, price: 4000, stockQty: 7 });
    const other = await prismaAdmin.product.findUniqueOrThrow({ where: { id: otherId }, include: { channels: true } });

    const empty = await shop.save(body([row(2, 'Es Teh', { category: 'Minuman', price: 6000 })]));
    expect(empty.saved.failed).toEqual([]);
    let teh = await productByName(shop.storeId, 'Es Teh');
    expect([teh.stockQty, Number(teh.price), teh.costPrice, teh.description, teh.isActive]).toEqual([40, 6000, 1500, 'Manis', true]);
    const stockAudits = () => prismaAdmin.auditLog.findMany({ where: { storeId: shop.storeId, entityId: tehId, action: { contains: 'stok' } } });
    expect(await stockAudits()).toEqual([]);

    const five = await shop.save(body([row(2, 'Es Teh', { category: 'Minuman', price: 6000, stockQty: 5 })]));
    expect(five.summary.stockChanges).toBe(1);
    expect((await productByName(shop.storeId, 'Es Teh')).stockQty).toBe(5);
    const audits = await stockAudits();
    expect(audits).toHaveLength(1);
    expect(audits[0]!.action).toContain('Es Teh');
    expect(audits[0]!.action).toContain('40 menjadi 5');
    expect(audits[0]!.metadata).toMatchObject({ stockOld: 40, stockNew: 5 });

    await shop.sell(tehId, 3);
    expect((await productByName(shop.storeId, 'Es Teh')).stockQty).toBe(2);

    // Penjualan sebelum simpan lalu berkas berisi 40: nilai berkas menang.
    await shop.save(body([row(2, 'Es Teh', { category: 'Minuman', price: 6000, stockQty: 40 })]));
    await shop.sell(tehId, 3);
    await shop.save(body([row(2, 'Es Teh', { category: 'Minuman', price: 6000, stockQty: 40 })]));
    expect((await productByName(shop.storeId, 'Es Teh')).stockQty).toBe(40);

    await shop.save(body([row(2, 'Es Teh', { category: 'Minuman', price: 6000, stockQty: 0, status: 'INACTIVE' })]));
    teh = await productByName(shop.storeId, 'Es Teh');
    expect([teh.stockQty, teh.isActive, teh.description]).toEqual([0, false, 'Manis']);
    expect(teh.channels.filter((c) => c.isPublished).map((c) => c.channel)).toEqual(['POS']);
    await shop.save(body([row(2, 'Es Teh', { category: 'Minuman', price: 6000 })]));
    expect((await productByName(shop.storeId, 'Es Teh')).isActive).toBe(false);
    expect(await prismaAdmin.product.findUniqueOrThrow({ where: { id: otherId }, include: { channels: true } })).toEqual(other);
  });

  it('b2 stok minus: sama dengan tersimpan = tidak berubah tanpa galat; minus berbeda atau menu baru minus = galat, stok tetap', async () => {
    const shop = await basicShop();
    const id = await shop.product({ name: 'Es Teh', categoryId: await shop.category('Minuman'), price: 5000, stockQty: 1 });
    await prismaAdmin.product.update({ where: { id }, data: { stockQty: -2 } });
    const before = await snapshot(shop.storeId);

    const same = await shop.save(body([row(2, 'Es Teh', { category: 'Minuman', price: 5000, stockQty: -2 })]));
    expect([same.summary.unchangedMenus, same.summary.stockChanges, same.saved.menus, errorsOf(same)]).toEqual([1, 0, 0, []]);
    expect(await snapshot(shop.storeId)).toBe(before);

    const other = await shop.save(body([
      row(2, 'Es Teh', { category: 'Minuman', price: 5000, stockQty: -3 }),
      row(3, 'Baru', { category: 'Minuman', price: 5000, stockQty: -1 }),
    ]));
    expect(errorsOf(other).map((i) => i.message)).toEqual(['Baris 2, Es Teh: Stok tidak boleh negatif.', 'Baris 3, Baru: Stok tidak boleh negatif.']);
    expect(other.saved.menus).toBe(0);
    expect(await snapshot(shop.storeId)).toBe(before);
  });

  it('b4/b7: berkas sama diimpor dua kali = tanpa tambahan apa pun; dua simpan bersamaan (tombol ganda) tanpa menu ganda dan tanpa 500', async () => {
    const shop = await basicShop();
    const rows = [
      row(2, 'Es Teh', { category: 'Minuman', price: 5000, costPrice: 1500, stockQty: 50, description: 'Dingin', status: 'ACTIVE' }),
      row(3, 'Air', { category: 'Minuman', price: 3000, stockQty: 0, status: 'INACTIVE' }),
      row(4, 'Roti', { category: 'Makanan', price: 9000, stockQty: 5 }),
    ];
    const [first, second] = await Promise.all([
      shop.call('POST', '/products/import', body(rows)),
      shop.call('POST', '/products/import', body(rows)),
    ]);
    expect([first.status, second.status]).toEqual([200, 200]);
    for (const failure of [...first.data.saved.failed, ...second.data.saved.failed]) {
      expect(failure.message).toMatch(/baru saja|pengguna lain|penyimpanan lain/);
    }
    expect(await prismaAdmin.product.count({ where: { storeId: shop.storeId } })).toBe(3);
    expect(await prismaAdmin.category.count({ where: { storeId: shop.storeId } })).toBe(2);
    expect(await prismaAdmin.productChannelPublication.count({ where: { product: { storeId: shop.storeId } } })).toBe(9);

    const before = await snapshot(shop.storeId);
    const again = await shop.save(body(rows));
    expect(again.saved).toEqual({ menus: 0, failed: [] });
    expect(await snapshot(shop.storeId)).toBe(before);
    const preview = await shop.preview(body(rows));
    expect(preview.summary).toMatchObject({ newMenus: 0, updatedMenus: 0, unchangedMenus: 3, stockChanges: 0 });
  });

  it('b5/b6: simpan yang benar saja tanpa kategori yatim; galat disuntik saat menyimpan = menu tetap semula, menu lain tersimpan; audit ringkasan', async () => {
    const shop = await basicShop();
    const categoryId = await shop.category('Lama');
    await shop.product({ name: 'Menu Lama', categoryId, price: 10000, costPrice: 1000, stockQty: 40 });
    const lama = await productByName(shop.storeId, 'Menu Lama');

    const res = await shop.save({
      rows: [
        row(2, 'Teh', { category: 'Minum', price: 5000, stockQty: 1 }),
        row(3, 'Kopi', { category: 'Minum', price: 8000, stockQty: 1 }),
        row(4, 'Rusak', { category: 'Kategori Yatim', price: 5000 }),
        row(5, 'Jus', { category: 'Kategori Yatim 2', price: 9000, stockQty: 1 }),
      ],
      rowErrors: [{ row: 5, menuName: 'jus', message: 'Baris 5, Jus: Harga jual "9.0.0" tidak terbaca.' }],
      fileLastModified: null,
    });
    expect(res.saved).toEqual({ menus: 2, failed: [] });
    expect(res.summary.skippedMenus).toBe(2);
    expect(errorsOf(res).map((i) => i.row)).toEqual([4, 5]);
    expect((await prismaAdmin.product.findMany({ where: { storeId: shop.storeId }, select: { name: true }, orderBy: { name: 'asc' } })).map((p) => p.name)).toEqual(['Kopi', 'Menu Lama', 'Teh']);
    expect(await prismaAdmin.category.count({ where: { storeId: shop.storeId, name: { startsWith: 'Kategori Yatim' } } })).toBe(0);
    const summaries = await prismaAdmin.auditLog.findMany({ where: { storeId: shop.storeId, entityType: 'product_import' } });
    expect(summaries).toHaveLength(1);
    expect(summaries[0]!.metadata).toMatchObject({ newMenus: 2, updatedMenus: 0, stockChanges: 0, skipped: 2 });

    productImportHooks.beforeStep = async (step, menuName) => {
      if (step === 'basic' && menuName !== 'Aman') throw new Error('gagal disuntik');
    };
    const injected = await shop.save(body([
      row(2, 'Menu Lama', { category: 'Kategori Yatim', price: 99000, costPrice: 5000, stockQty: 1 }),
      row(3, 'Menu Baru', { category: 'Kategori Yatim', price: 5000, stockQty: 1 }),
      row(4, 'Aman', { category: 'Aman', price: 1000, stockQty: 1 }),
    ]));
    expect(injected.saved.menus).toBe(1);
    expect(injected.saved.failed.map((f) => f.menuName)).toEqual(['Menu Lama', 'Menu Baru']);
    expect(injected.saved.failed[0]!.message).toContain('gangguan server');
    expect(await productByName(shop.storeId, 'Menu Lama')).toEqual(lama);
    expect(await prismaAdmin.product.count({ where: { storeId: shop.storeId, name: 'Menu Baru' } })).toBe(0);
    expect(await prismaAdmin.category.count({ where: { storeId: shop.storeId, name: 'Kategori Yatim' } })).toBe(0);
    expect(await prismaAdmin.product.count({ where: { storeId: shop.storeId, name: 'Aman' } })).toBe(1);
  });

  it('a8/b8/c6: dua tenant dan dua outlet bernama sama tidak dicocokkan, tidak diekspor, tidak berubah', async () => {
    const a = await basicShop();
    const b = await basicShop();
    await b.product({ name: 'Es Teh', categoryId: await b.category('Minuman'), price: 99999, costPrice: 77777, stockQty: 40 });
    const outlet2 = await prismaAdmin.store.create({ data: { tenantId: a.tenantId, name: 'Outlet 2', slug: `o2-${randomUUID().slice(0, 8)}` } });
    const o2Category = await prismaAdmin.category.create({ data: { tenantId: a.tenantId, storeId: outlet2.id, name: 'Minuman' } });
    await prismaAdmin.product.create({ data: { tenantId: a.tenantId, storeId: outlet2.id, categoryId: o2Category.id, name: 'Es Teh', price: 88888, costPrice: 66666, stockQty: 40 } });
    const others = () => Promise.all([b.storeId, outlet2.id].map((storeId) => snapshot(storeId)));
    const othersBefore = await others();

    const rows = [row(2, 'Es Teh', { category: 'Minuman', price: 5000, costPrice: 1500, stockQty: 5 })];
    const preview = await a.preview(body(rows));
    expect(preview.summary).toMatchObject({ newMenus: 1, updatedMenus: 0, stockChanges: 0 });
    expect(JSON.stringify(preview)).not.toMatch(/99999|88888|77777|66666/);
    const saved = await a.save(body(rows));
    expect(saved.saved).toEqual({ menus: 1, failed: [] });
    expect(await prismaAdmin.auditLog.count({ where: { tenantId: a.tenantId, entityType: 'product_import' } })).toBe(1);

    const exported = await a.call('GET', '/products/export');
    expect(exported.data.rows).toEqual([{ menuName: 'Es Teh', category: 'Minuman', price: 5000, costPrice: 1500, stockQty: 5, description: '', isActive: true }]);
    expect(await others()).toEqual(othersBefore);
  });

  it('c1/c2/c3/c4: ekspor semua menu termasuk nonaktif, HPP kosong tetap kosong, stok apa adanya termasuk minus; ekspor lalu impor ulang = 0 perubahan', async () => {
    const shop = await basicShop();
    const rows: ProductImportBasicRow[] = [
      row(2, 'Ber HPP', { category: 'Utama', price: 12500, costPrice: 1500, stockQty: 1500, description: 'Isi; koma, "kutip"\nbaris baru' }),
      row(3, 'HPP Kosong', { category: 'Utama', price: 1_250_000, stockQty: 1_000_000 }),
      row(4, 'HPP Nol', { category: 'Utama', price: 5000, costPrice: 0, stockQty: 0 }),
      row(5, 'Nonaktif', { category: 'Utama', price: 5000, costPrice: 1_500_000, stockQty: 3, status: 'INACTIVE' }),
      row(6, 'Minus', { category: 'Utama', price: 5000, stockQty: 1 }),
    ];
    const prefixes = ['=', '+', '-', '@', "'"];
    prefixes.forEach((p, i) => rows.push(row(7 + i, `${p}Rumus ${i}`, { category: `${p}Kat`, price: 1000, stockQty: 1, description: `${p}SUM(A1)` })));
    for (let i = 0; i < 110; i += 1) rows.push(row(20 + i, `Menu ${String(i).padStart(3, '0')}`, { category: 'Banyak', price: 1000 + i, stockQty: i }));
    const imported = await shop.save(body(rows));
    expect(imported.saved.failed).toEqual([]);
    expect(errorsOf(imported)).toEqual([]);
    const minus = await productByName(shop.storeId, 'Minus');
    await prismaAdmin.product.update({ where: { id: minus.id }, data: { stockQty: -2 } });

    const exported = await shop.call('GET', '/products/export');
    expect(exported.status).toBe(200);
    const out = exported.data.rows as ProductBasicExportRow[];
    expect(out).toHaveLength(await prismaAdmin.product.count({ where: { storeId: shop.storeId } }));
    expect(out).toHaveLength(120);
    const get = (name: string) => out.find((r) => r.menuName === name);
    expect(get('Ber HPP')).toEqual({ menuName: 'Ber HPP', category: 'Utama', price: 12500, costPrice: 1500, stockQty: 1500, description: 'Isi; koma, "kutip"\nbaris baru', isActive: true });
    expect(get('HPP Kosong')).toMatchObject({ price: 1_250_000, costPrice: null, stockQty: 1_000_000 });
    expect(get('HPP Nol')).toMatchObject({ costPrice: 0, stockQty: 0 });
    expect(get('Nonaktif')).toMatchObject({ isActive: false, costPrice: 1_500_000 });
    expect(get('Minus')).toMatchObject({ stockQty: -2 });
    prefixes.forEach((p, i) => expect(get(`${p}Rumus ${i}`)).toMatchObject({ category: `${p}Kat`, description: `${p}SUM(A1)` }));
    expect(Object.keys(out[0]!).sort()).toEqual(['category', 'costPrice', 'description', 'isActive', 'menuName', 'price', 'stockQty']);

    const before = await snapshot(shop.storeId);
    const preview = await shop.preview(body(toImportRows(out)));
    expect(preview.summary).toMatchObject({ newMenus: 0, updatedMenus: 0, stockChanges: 0, hppChanges: 0, skippedMenus: 0, unchangedMenus: 120 });
    expect(preview.issues).toEqual([]);
    expect((await shop.save(body(toImportRows(out)))).saved).toEqual({ menus: 0, failed: [] });
    expect(await snapshot(shop.storeId)).toBe(before);
    expect((await shop.call('GET', '/products/export')).data.rows).toEqual(out);

    // Satu penjualan antara ekspor dan impor ulang: hanya menu itu yang stoknya berubah.
    await shop.sell((await productByName(shop.storeId, 'Ber HPP')).id, 1);
    const afterSale = await shop.preview(body(toImportRows(out)));
    expect(afterSale.summary).toMatchObject({ updatedMenus: 1, stockChanges: 1 });
    expect(afterSale.menus.filter((m) => m.stockQty)).toEqual([expect.objectContaining({ name: 'Ber HPP', stockQty: { old: 1499, new: 1500 } })]);
  });
});
