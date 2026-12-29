import { randomUUID } from 'node:crypto';

import { createIngredientWithCost } from '@pos/db';
import type { ProductExportRow, ProductImportResult, ProductImportRow } from '@pos/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { productImportHooks } from '../src/lib/product-import';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

type App = Awaited<ReturnType<typeof buildApp>>;
type Shop = Awaited<ReturnType<typeof tenantOnPlan>>;

function row(r: number, menuName: string, extra: Partial<ProductImportRow> = {}): ProductImportRow {
  return {
    row: r,
    menuName,
    category: null,
    price: null,
    description: null,
    channels: null,
    status: null,
    ingredientName: null,
    quantity: null,
    unit: null,
    ingredientCost: null,
    ...extra,
  };
}

const body = (rows: ProductImportRow[], updateIngredientPrices = false) => ({ rows, rowErrors: [], updateIngredientPrices });

async function counts(shop: Shop) {
  const storeId = shop.storeId;
  const [products, ingredients, categories, recipes, movements, purchases, audits, costAudits] = await Promise.all([
    prismaAdmin.product.count({ where: { storeId } }),
    prismaAdmin.ingredient.count({ where: { storeId } }),
    prismaAdmin.category.count({ where: { storeId } }),
    prismaAdmin.recipeItem.count({ where: { product: { storeId } } }),
    prismaAdmin.stockMovement.count({ where: { storeId } }),
    prismaAdmin.purchase.count({ where: { tenantId: shop.tenantId } }),
    prismaAdmin.auditLog.count({ where: { storeId } }),
    prismaAdmin.auditLog.count({ where: { storeId, action: { startsWith: 'Mengubah biaya bahan' } } }),
  ]);
  return { products, ingredients, categories, recipes, movements, purchases, audits, costAudits };
}

async function productByName(storeId: string, name: string) {
  return prismaAdmin.product.findFirstOrThrow({
    where: { storeId, name },
    include: { category: true, channels: true, recipeItems: { include: { ingredient: true } } },
  });
}

async function newIngredient(shop: Shop, name: string, baseUnit: string, costPerBaseUnit: number, initialStock = 0) {
  const res = await shop.call('POST', '/ingredients', { name, baseUnit, costPerBaseUnit, initialStock });
  expect(res.status).toBe(200);
  return res.data.id as string;
}

async function newCategory(shop: Shop, name: string) {
  const res = await shop.call('POST', '/categories', { name });
  expect(res.status).toBe(200);
  return res.data.id as string;
}

function toImportRows(rows: ProductExportRow[]): ProductImportRow[] {
  return rows.map((r, index) =>
    row(index + 2, r.menuName, {
      category: r.category,
      price: r.price,
      description: r.description || null,
      channels: r.channels.length > 0 ? r.channels : null,
      status: r.isActive ? 'ACTIVE' : 'INACTIVE',
      ingredientName: r.ingredientName,
      quantity: r.quantity,
      unit: r.unit as ProductImportRow['unit'],
      ingredientCost: r.ingredientCost,
    }),
  );
}

describe('impor/ekspor CSV menu + resep (P-007b/c/d)', () => {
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

  it('akses: tanpa masuk 401, Basic memakai mode Basic (berkas Expert ditolak), kasir/dapur 403, manajer boleh', async () => {
    const expert = await tenantOnPlan(app, 'USAHA', tenantIds);
    const basic = await tenantOnPlan(app, 'BASIC', tenantIds);
    const payload = body([row(2, 'Teh', { category: 'Minum', price: 5000 })]);
    const routes = [
      ['POST', '/products/import/preview'],
      ['POST', '/products/import'],
      ['GET', '/products/export'],
    ] as const;

    for (const [method, url] of routes) {
      const anon = await app.inject({ method, url: `/api/v1${url}`, headers: { host: `${expert.slug}.localhost` }, payload: method === 'POST' ? payload : undefined });
      expect(anon.statusCode, `${url} tanpa masuk`).toBe(401);
      // P-008: Basic tidak lagi 402; muatan Expert (ada kolom bahan) ditolak seluruhnya tanpa menulis.
      const res = await basic.call(method, url, method === 'POST' ? payload : undefined);
      if (method === 'POST') {
        expect([res.status, res.error?.message], `${url} Basic`).toEqual([400, 'Berkas ini untuk paket Expert (ada kolom bahan). Unduh template Basic.']);
      } else {
        expect(res.status, `${url} Basic`).toBe(200);
      }
    }
    expect((await basic.call('GET', '/products')).status).toBe(200);
    expect(await prismaAdmin.product.count({ where: { storeId: basic.storeId } })).toBe(0);

    // P-008a kriteria 7: Expert menolak berkas Basic (kolom HPP/Stok) tanpa menulis.
    const basicPayload = {
      rows: [{ row: 2, menuName: 'Teh', category: 'Minum', price: 5000, costPrice: 1500, stockQty: 10, description: null, status: null }],
      rowErrors: [],
    };
    for (const url of ['/products/import/preview', '/products/import']) {
      const res = await expert.call('POST', url, basicPayload);
      expect([res.status, res.error?.message], `${url} Expert + berkas Basic`).toEqual([400, 'Berkas ini untuk paket Basic. Unduh template Expert.']);
    }

    for (const role of ['CASHIER', 'KITCHEN'] as const) {
      await prismaAdmin.staff.update({ where: { id: expert.ownerId }, data: { role } });
      for (const [method, url] of routes) {
        const res = await expert.call(method, url, method === 'POST' ? payload : undefined);
        expect(res.status, `${url} ${role}`).toBe(403);
      }
    }
    await prismaAdmin.staff.update({ where: { id: expert.ownerId }, data: { role: 'MANAGER' } });
    expect((await expert.call('POST', '/products/import/preview', payload)).status).toBe(200);
    expect((await expert.call('GET', '/products/export')).status).toBe(200);
    await prismaAdmin.staff.update({ where: { id: expert.ownerId }, data: { role: 'OWNER' } });
    expect(await prismaAdmin.product.count({ where: { storeId: expert.storeId } })).toBe(0);
  });

  it('pratinjau tidak menulis apa pun; 3 baris = 1 menu 3 bahan; nama dicocokkan tanpa beda huruf/spasi', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    await newIngredient(shop, 'Gula Aren', 'g', 20);
    await newCategory(shop, 'Minuman');
    const before = await counts(shop);
    const res = await shop.call('POST', '/products/import/preview', body([
      row(2, 'Es  Teh', { category: 'minuman', price: 8000, ingredientName: 'gula  aren', quantity: 10, unit: 'g' }),
      row(3, 'es teh', { ingredientName: 'Teh Celup', quantity: 1, unit: 'pcs', ingredientCost: 500 }),
      row(4, ' ES TEH ', { ingredientName: 'Es Batu', quantity: 100, unit: 'g', ingredientCost: 0 }),
      row(5, 'Air Mineral', { category: 'Minuman', price: 4000 }),
    ]));
    expect(res.status).toBe(200);
    const result = res.data as ProductImportResult;
    expect(result.summary).toMatchObject({ newMenus: 2, updatedMenus: 0, skippedMenus: 0, newIngredients: 2 });
    expect(result.menus).toEqual([
      { name: 'Es  Teh', action: 'NEW', rows: [2, 3, 4] },
      { name: 'Air Mineral', action: 'NEW', rows: [5] },
    ]);
    expect(result.issues.filter((i) => i.level === 'ERROR')).toEqual([]);
    expect(result.issues.some((i) => i.level === 'WARNING' && i.row === 4 && i.message.includes('Rp 0'))).toBe(true);
    expect(await counts(shop)).toEqual(before);
  });

  it('galat menyebut kedua baris; menu bergalat dilewati, menu lain tetap disimpan; rowErrors melewati menunya', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const res = await shop.call('POST', '/products/import', {
      rows: [
        row(2, 'Kopi', { category: 'Kopi', price: 20000 }),
        row(3, 'Kopi', { price: 22000 }),
        row(4, 'Latte', { category: 'Kopi', price: 25000, ingredientName: 'Susu', quantity: 100, unit: 'ml', ingredientCost: 20 }),
        row(5, 'Mocha', { category: 'Kopi', price: 25000, ingredientName: 'Susu', quantity: 100, unit: 'g', ingredientCost: 20 }),
        row(6, 'Roti', { category: 'Makanan', price: 10000, ingredientName: 'Tepung', quantity: 50, unit: 'g' }),
        row(7, 'Teh', { category: 'Minum', price: 5000 }),
        row(8, 'Jus', { category: 'Minum', price: 9000 }),
      ],
      rowErrors: [{ row: 8, menuName: 'jus', message: 'Baris 8, Jus: Harga jual "9.0.0" tidak terbaca.' }],
      updateIngredientPrices: false,
    });
    expect(res.status).toBe(200);
    const result = res.data as ProductImportResult & { saved: NonNullable<ProductImportResult['saved']> };
    const errors = result.issues.filter((i) => i.level === 'ERROR');
    expect(errors.find((i) => i.row === 3)?.message).toBe('Baris 3, Kopi: Harga jual Rp 22.000 berbeda dengan baris 2 (Rp 20.000). Samakan.');
    expect(errors.find((i) => i.row === 5)?.message).toContain('baris 4');
    expect(errors.some((i) => i.row === 4)).toBe(true);
    expect(errors.find((i) => i.row === 6)?.message).toContain('belum punya Harga bahan');
    expect(errors.some((i) => i.row === 8)).toBe(true);
    expect(result.summary).toMatchObject({ newMenus: 1, skippedMenus: 5, newIngredients: 0 });
    expect(result.saved).toEqual({ menus: 1, ingredients: 0, failed: [] });
    expect((await prismaAdmin.product.findMany({ where: { storeId: shop.storeId }, select: { name: true } })).map((p) => p.name)).toEqual(['Teh']);
    expect(await prismaAdmin.ingredient.count({ where: { storeId: shop.storeId } })).toBe(0);
    expect(await prismaAdmin.category.findMany({ where: { storeId: shop.storeId }, select: { name: true } })).toEqual([{ name: 'Minum' }]);
  });

  it('c1/c2: menu baru 3 bahan + kategori baru; HPP sama dengan input manual (0,5 x 18,5); bahan baru stok 0 tanpa gerakan stok', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const gula = await newIngredient(shop, 'Gula', 'g', 18.5);
    const susu = await newIngredient(shop, 'Susu', 'ml', 12.3456);
    const cup = await newIngredient(shop, 'Cup', 'pcs', 500);
    const before = await counts(shop);

    const res = await shop.call('POST', '/products/import', body([
      row(2, 'Es Kopi Susu', { category: 'Kopi Baru', price: 22000, ingredientName: 'Gula', quantity: 0.5, unit: 'g' }),
      row(3, 'Es Kopi Susu', { ingredientName: 'susu', quantity: 150.125, unit: 'ml' }),
      row(4, 'Es Kopi Susu', { ingredientName: 'Cup', quantity: 1, unit: 'pcs' }),
      row(5, 'Kopi Hitam', { category: 'Kopi Baru', price: 15000, ingredientName: 'Biji Kopi', quantity: 18, unit: 'g', ingredientCost: 18 }),
    ]));
    expect(res.status).toBe(200);
    expect(res.data.saved).toEqual({ menus: 2, ingredients: 1, failed: [] });

    const product = await productByName(shop.storeId, 'Es Kopi Susu');
    expect(product).toMatchObject({ isActive: true, isTracked: true, price: expect.anything() });
    expect(product.category.name).toBe('Kopi Baru');
    expect(product.channels.filter((c) => c.isPublished).map((c) => c.channel).sort()).toEqual(['POS', 'QR', 'WEB']);
    expect(product.recipeItems.map((i) => [i.ingredient.name, Number(i.quantity)]).sort()).toEqual([['Cup', 1], ['Gula', 0.5], ['Susu', 150.125]]);

    const manual = await shop.call('POST', '/products', {
      name: 'Manual',
      categoryId: product.categoryId,
      price: 22000,
      recipe: [
        { ingredientId: gula, quantity: 0.5 },
        { ingredientId: susu, quantity: 150.125 },
        { ingredientId: cup, quantity: 1 },
      ],
    });
    const imported = await shop.call('GET', `/products/${product.id}`);
    expect(imported.data.hpp).toBe(manual.data.hpp);
    expect(imported.data.hpp).toBeGreaterThan(0);

    const biji = await prismaAdmin.ingredient.findFirstOrThrow({ where: { storeId: shop.storeId, name: 'Biji Kopi' }, include: { units: true } });
    expect([biji.baseUnit, Number(biji.costPerBaseUnit), Number(biji.currentStock), Number(biji.minStock), Number(biji.reservedStock), biji.units.length, biji.isActive]).toEqual(['g', 18, 0, 0, 0, 0, true]);
    const after = await counts(shop);
    expect([after.movements, after.purchases]).toEqual([before.movements, before.purchases]);
    expect(after.costAudits).toBe(before.costAudits + 1);
    expect(await prismaAdmin.auditLog.count({ where: { storeId: shop.storeId, entityType: 'product_import' } })).toBe(1);
  });

  it('c3: bahan lama stok 5000; harga beda tidak dipakai bila kotak mati, dipakai dan tercatat bila dicentang; stok tidak berubah', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const gula = await newIngredient(shop, 'Gula', 'g', 10, 5000);
    const category = await newCategory(shop, 'Kopi');
    const other = await shop.call('POST', '/products', { name: 'Kopi Lama', categoryId: category, price: 10000, recipe: [{ ingredientId: gula, quantity: 3 }] });
    await prismaAdmin.ingredient.update({ where: { id: gula }, data: { reservedStock: 7 } });
    const snapshot = async () => {
      const ing = await prismaAdmin.ingredient.findUniqueOrThrow({ where: { id: gula } });
      return [Number(ing.currentStock), Number(ing.reservedStock), await prismaAdmin.stockMovement.count({ where: { ingredientId: gula } })];
    };
    const stock = await snapshot();
    const rows = [row(2, 'Es Gula', { category: 'Kopi', price: 9000, ingredientName: 'Gula', quantity: 0.5, unit: 'g', ingredientCost: 18.5 })];

    const off = await shop.call('POST', '/products/import', body(rows, false));
    expect(off.data.issues.some((i: { message: string }) => i.message.includes('tidak dipakai'))).toBe(true);
    expect(Number((await prismaAdmin.ingredient.findUniqueOrThrow({ where: { id: gula } })).costPerBaseUnit)).toBe(10);
    expect((await shop.call('GET', `/products/${other.data.id}`)).data.hpp).toBe(other.data.hpp);
    const costBefore = (await counts(shop)).costAudits;

    const preview = await shop.call('POST', '/products/import/preview', body(rows, true));
    expect(preview.data.ingredientChanges).toEqual([{ name: 'Gula', oldCost: 10, newCost: 18.5, menus: 2 }]);
    expect(preview.data.summary.hppAffectedMenus).toBe(2);

    const on = await shop.call('POST', '/products/import', body(rows, true));
    expect(on.status).toBe(200);
    expect(Number((await prismaAdmin.ingredient.findUniqueOrThrow({ where: { id: gula } })).costPerBaseUnit)).toBe(18.5);
    expect((await counts(shop)).costAudits).toBe(costBefore + 1);
    const recomputed = (await shop.call('GET', `/products/${other.data.id}`)).data.hpp;
    const manual = await shop.call('POST', '/products', { name: 'Hitung Ulang', categoryId: category, price: 10000, recipe: [{ ingredientId: gula, quantity: 3 }] });
    expect(recomputed).toBe(manual.data.hpp);
    expect(await snapshot()).toEqual(stock);
  });

  it('c4: menu lama tanpa kolom opsional tidak berubah deskripsi/kanal/status; resep diganti persis; Nonaktif menonaktifkan', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const a = await newIngredient(shop, 'Bahan A', 'g', 1);
    const b = await newIngredient(shop, 'Bahan B', 'g', 2);
    const category = await newCategory(shop, 'Makan');
    const created = await shop.call('POST', '/products', {
      name: 'Nasi Goreng', categoryId: category, price: 15000, description: 'Pedas', costPrice: 4000, publishedChannels: ['POS'],
      recipe: [{ ingredientId: a, quantity: 1 }, { ingredientId: b, quantity: 2 }],
    });
    await shop.call('DELETE', `/products/${created.data.id}`);
    const untouched = await shop.call('POST', '/products', { name: 'Tak Disentuh', categoryId: category, price: 5000 });
    const untouchedBefore = await productByName(shop.storeId, 'Tak Disentuh');

    const res = await shop.call('POST', '/products/import', body([
      row(2, 'nasi goreng', { category: 'Makan', price: 17000, ingredientName: 'Bahan A', quantity: 3, unit: 'g' }),
    ]));
    expect(res.data.menus).toEqual([{ name: 'nasi goreng', action: 'UPDATE', rows: [2] }]);
    const p = await productByName(shop.storeId, 'nasi goreng');
    expect([p.isActive, p.description, p.costPrice, Number(p.price)]).toEqual([false, 'Pedas', 4000, 17000]);
    expect(p.channels.filter((c) => c.isPublished).map((c) => c.channel)).toEqual(['POS']);
    expect(p.recipeItems.map((i) => [i.ingredientId, Number(i.quantity)])).toEqual([[a, 3]]);
    expect(await productByName(shop.storeId, 'Tak Disentuh')).toEqual(untouchedBefore);
    expect(untouched.status).toBe(200);

    await shop.call('POST', '/products/import', body([row(2, 'Tak Disentuh', { category: 'Makan', price: 5000, status: 'INACTIVE' })]));
    expect((await productByName(shop.storeId, 'Tak Disentuh')).isActive).toBe(false);

    const noRecipe = await shop.call('POST', '/products/import/preview', body([row(2, 'Nasi Goreng', { category: 'Makan', price: 17000 })]));
    expect(noRecipe.data.issues).toEqual([expect.objectContaining({ level: 'WARNING', message: expect.stringContaining('Resep 1 bahan akan dihapus') })]);
  });

  it('c5: berkas sama diimpor dua kali = 0 perubahan, tanpa audit/catatan biaya baru; pratinjau kedua 0 baru 0 diubah', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    await newIngredient(shop, 'Gula', 'g', 10);
    const rows = [
      row(2, 'Es Kopi', { category: 'Kopi', price: 20000, description: 'Dingin', channels: ['POS', 'QR'], status: 'ACTIVE', ingredientName: 'Gula', quantity: 0.5, unit: 'g', ingredientCost: 18.5 }),
      row(3, 'Es Kopi', { ingredientName: 'Kopi Bubuk', quantity: 12.3456, unit: 'g', ingredientCost: 0.0001 }),
      row(4, 'Air', { category: 'Minum', price: 3000, status: 'INACTIVE' }),
    ];
    expect((await shop.call('POST', '/products/import', body(rows, true))).data.saved.failed).toEqual([]);
    const before = await counts(shop);
    const again = await shop.call('POST', '/products/import', body(rows, true));
    expect(again.data.saved).toEqual({ menus: 0, ingredients: 0, failed: [] });
    expect(await counts(shop)).toEqual(before);
    const preview = await shop.call('POST', '/products/import/preview', body(rows, true));
    expect(preview.data.summary).toMatchObject({ newMenus: 0, updatedMenus: 0, unchangedMenus: 2, newIngredients: 0, ingredientPriceChanges: 0 });
  });

  it('c6: gagal di langkah resep atau kanal = menu tetap seperti semula, tanpa kategori/bahan yatim; menu lain tersimpan', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const a = await newIngredient(shop, 'Bahan A', 'g', 1);
    const category = await newCategory(shop, 'Lama');
    const existing = await shop.call('POST', '/products', { name: 'Menu Lama', categoryId: category, price: 10000, publishedChannels: ['POS'], recipe: [{ ingredientId: a, quantity: 1 }] });
    const snapshot = await productByName(shop.storeId, 'Menu Lama');

    for (const step of ['recipe', 'channels'] as const) {
      productImportHooks.beforeStep = async (current, menuName) => {
        if (current === step && menuName !== 'Menu Aman') throw new Error(`gagal disuntik ${step}`);
      };
      const before = await counts(shop);
      const res = await shop.call('POST', '/products/import', body([
        row(2, 'Menu Baru', { category: `Kategori Yatim ${step}`, price: 5000, ingredientName: `Bahan Yatim ${step}`, quantity: 1, unit: 'g', ingredientCost: 5 }),
        row(3, 'Menu Lama', { category: `Kategori Yatim ${step}`, price: 99000, channels: ['WEB'], ingredientName: 'Bahan A', quantity: 9, unit: 'g' }),
        row(4, 'Menu Aman', { category: 'Aman', price: 1000 }),
      ]));
      expect(res.status).toBe(200);
      expect(res.data.saved.failed.map((f: { menuName: string }) => f.menuName)).toEqual(['Menu Baru', 'Menu Lama']);
      expect(res.data.saved.failed[0].message).toContain('gangguan server');
      expect(await productByName(shop.storeId, 'Menu Lama')).toEqual(snapshot);
      expect(await prismaAdmin.category.count({ where: { storeId: shop.storeId, name: { startsWith: 'Kategori Yatim' } } })).toBe(0);
      expect(await prismaAdmin.ingredient.count({ where: { storeId: shop.storeId, name: { startsWith: 'Bahan Yatim' } } })).toBe(0);
      const after = await counts(shop);
      expect(after.products).toBe(before.products + (step === 'recipe' ? 1 : 0));
    }
    expect(existing.status).toBe(200);
  });

  it('c7: dua impor bersamaan tidak membuat menu/bahan ganda dan tidak 500; pratinjau ulang = tidak berubah', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const rows = [
      row(2, 'Bakso', { category: 'Makan', price: 15000, ingredientName: 'Daging', quantity: 50, unit: 'g', ingredientCost: 120 }),
      row(3, 'Mie Ayam', { category: 'Makan', price: 14000, ingredientName: 'Daging', quantity: 30, unit: 'g', ingredientCost: 120 }),
    ];
    const [first, second] = await Promise.all([
      shop.call('POST', '/products/import', body(rows)),
      shop.call('POST', '/products/import', body(rows)),
    ]);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(await prismaAdmin.product.count({ where: { storeId: shop.storeId } })).toBe(2);
    expect(await prismaAdmin.ingredient.count({ where: { storeId: shop.storeId } })).toBe(1);
    expect(await prismaAdmin.category.count({ where: { storeId: shop.storeId } })).toBe(1);
    expect(await prismaAdmin.stockMovement.count({ where: { storeId: shop.storeId } })).toBe(0);
    for (const failure of [...first.data.saved.failed, ...second.data.saved.failed]) {
      expect(failure.message).toMatch(/baru saja|pengguna lain|penyimpanan lain/);
    }
    const preview = await shop.call('POST', '/products/import/preview', body(rows));
    expect(preview.data.summary).toMatchObject({ newMenus: 0, updatedMenus: 0, unchangedMenus: 2 });
  });

  it('c8/b8/d7: dua tenant dan dua outlet bernama sama tidak dipakai mencocokkan, tidak diekspor, tidak berubah; muatan palsu ditolak', async () => {
    const a = await tenantOnPlan(app, 'USAHA', tenantIds);
    const b = await tenantOnPlan(app, 'USAHA', tenantIds);
    await newIngredient(b, 'Gula', 'ml', 99);
    const bCategory = await newCategory(b, 'Kopi');
    await b.call('POST', '/products', { name: 'Es Kopi', categoryId: bCategory, price: 99999 });

    const outlet2 = await prismaAdmin.store.create({ data: { tenantId: a.tenantId, name: 'Outlet 2', slug: `o2-${randomUUID().slice(0, 8)}` } });
    const o2Category = await prismaAdmin.category.create({ data: { tenantId: a.tenantId, storeId: outlet2.id, name: 'Kopi' } });
    await createIngredientWithCost({
      client: prismaAdmin,
      data: { tenantId: a.tenantId, storeId: outlet2.id, name: 'Gula', baseUnit: 'ml', isActive: false },
      costPerBaseUnit: 77,
      source: 'TEST',
      reason: 'outlet 2',
      actor: { name: 'tes' },
    });
    await prismaAdmin.product.create({ data: { tenantId: a.tenantId, storeId: outlet2.id, categoryId: o2Category.id, name: 'Es Kopi', price: 88888 } });
    const otherBefore = JSON.stringify(await Promise.all([
      prismaAdmin.product.findMany({ where: { storeId: { in: [b.storeId, outlet2.id] } }, orderBy: { id: 'asc' } }),
      prismaAdmin.ingredient.findMany({ where: { storeId: { in: [b.storeId, outlet2.id] } }, orderBy: { id: 'asc' } }),
      prismaAdmin.category.findMany({ where: { storeId: { in: [b.storeId, outlet2.id] } }, orderBy: { id: 'asc' } }),
    ]));

    const rows = [row(2, 'Es Kopi', { category: 'Kopi', price: 20000, ingredientName: 'Gula', quantity: 5, unit: 'g', ingredientCost: 15 })];
    const preview = await a.call('POST', '/products/import/preview', body(rows));
    expect(preview.data.summary).toMatchObject({ newMenus: 1, newIngredients: 1 });
    expect(preview.data.issues).toEqual([]);
    expect(JSON.stringify(preview.data)).not.toMatch(/99999|88888/);
    const saved = await a.call('POST', '/products/import', body(rows));
    expect(saved.data.saved).toEqual({ menus: 1, ingredients: 1, failed: [] });
    expect(await prismaAdmin.auditLog.count({ where: { tenantId: a.tenantId, entityType: 'product_import' } })).toBe(1);

    const exported = await a.call('GET', '/products/export');
    expect(exported.data.rows).toEqual([
      { menuName: 'Es Kopi', category: 'Kopi', price: 20000, description: '', channels: ['POS', 'QR', 'WEB'], isActive: true, ingredientName: 'Gula', quantity: 5, unit: 'g', ingredientCost: 15 },
    ]);
    const otherAfter = JSON.stringify(await Promise.all([
      prismaAdmin.product.findMany({ where: { storeId: { in: [b.storeId, outlet2.id] } }, orderBy: { id: 'asc' } }),
      prismaAdmin.ingredient.findMany({ where: { storeId: { in: [b.storeId, outlet2.id] } }, orderBy: { id: 'asc' } }),
      prismaAdmin.category.findMany({ where: { storeId: { in: [b.storeId, outlet2.id] } }, orderBy: { id: 'asc' } }),
    ]));
    expect(otherAfter).toBe(otherBefore);

    // Muatan palsu: harga pecahan dan satuan tak dikenal ditolak skema; satuan beda / bahan nonaktif = galat tanpa perubahan.
    const before = await counts(a);
    expect((await a.call('POST', '/products/import', body([row(2, 'X', { category: 'Kopi', price: 1500.5 })]))).status).toBe(400);
    expect((await a.call('POST', '/products/import', { rows: [{ ...row(2, 'X', { category: 'Kopi', price: 1500 }), unit: 'kg' }], rowErrors: [] })).status).toBe(400);
    await prismaAdmin.ingredient.create({ data: { tenantId: a.tenantId, storeId: a.storeId, name: 'Sirup', baseUnit: 'ml', isActive: false } });
    const fake = await a.call('POST', '/products/import', body([
      row(2, 'Es Kopi', { category: 'Kopi', price: 20000, ingredientName: 'Gula', quantity: 5, unit: 'ml' }),
      row(3, 'Es Sirup', { category: 'Kopi', price: 9000, ingredientName: 'Sirup', quantity: 5, unit: 'ml' }),
    ]));
    expect(fake.data.issues.map((i: { row: number; level: string; message: string }) => [i.row, i.level, i.message])).toEqual([
      [2, 'ERROR', expect.stringContaining('berbeda dengan yang tersimpan "g"')],
      [3, 'ERROR', expect.stringContaining('nonaktif')],
    ]);
    expect(fake.data.saved.menus).toBe(0);
    const after = await counts(a);
    expect({ ...after, ingredients: after.ingredients - 1 }).toEqual(before);
  });

  it('d: ekspor > 100 menu tanpa batas halaman, termasuk nonaktif; ekspor lalu impor ulang = 0 perubahan', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const rows: ProductImportRow[] = [
      row(2, 'Menu Resep', { category: 'Utama', price: 30000, description: 'Isi; koma, "kutip"', channels: ['QR'], ingredientName: 'Bahan 1', quantity: 0.125, unit: 'g', ingredientCost: 18.5 }),
      row(3, 'Menu Resep', { ingredientName: 'Bahan 2', quantity: 1000.123, unit: 'ml', ingredientCost: 0.0001 }),
      row(4, 'Menu Resep', { ingredientName: 'Bahan 3', quantity: 1.125, unit: 'pcs', ingredientCost: 1250000 }),
      row(5, 'Menu Nonaktif', { category: 'Utama', price: 1000, status: 'INACTIVE' }),
    ];
    for (let i = 0; i < 118; i += 1) rows.push(row(6 + i, `Menu ${String(i).padStart(3, '0')}`, { category: 'Banyak', price: 1000 + i }));
    const imported = await shop.call('POST', '/products/import', body(rows));
    expect(imported.data.saved.failed).toEqual([]);
    expect(imported.data.saved.menus).toBe(120);

    const exported = await shop.call('GET', '/products/export');
    const out = exported.data.rows as ProductExportRow[];
    expect(new Set(out.map((r) => r.menuName)).size).toBe(120);
    expect(out.filter((r) => r.menuName === 'Menu Resep').map((r) => [r.ingredientName, r.quantity, r.unit, r.ingredientCost])).toEqual([
      ['Bahan 1', 0.125, 'g', 18.5],
      ['Bahan 2', 1000.123, 'ml', 0.0001],
      ['Bahan 3', 1.125, 'pcs', 1250000],
    ]);
    expect(out.find((r) => r.menuName === 'Menu Nonaktif')).toMatchObject({ isActive: false, ingredientName: null, quantity: null });
    expect(out.map((r) => r.menuName)).toEqual([...out.map((r) => r.menuName)].sort((x, y) => x.localeCompare(y)));

    const before = await counts(shop);
    for (const update of [false, true]) {
      const preview = await shop.call('POST', '/products/import/preview', body(toImportRows(out), update));
      expect(preview.data.summary).toMatchObject({ newMenus: 0, updatedMenus: 0, skippedMenus: 0, ingredientPriceChanges: 0 });
      expect(preview.data.issues.filter((i: { level: string }) => i.level === 'ERROR')).toEqual([]);
      await shop.call('POST', '/products/import', body(toImportRows(out), update));
    }
    expect(await counts(shop)).toEqual(before);
    expect((await shop.call('GET', '/products/export')).data.rows).toEqual(out);
  });
});
