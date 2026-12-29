import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { FEATURE_ROUTES } from '../src/lib/feature-routes';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

const ID = randomUUID();
// Body sah per rute: validasi skema berjalan sebelum gerbang paket.
const bodyFor = (method: string, url: string) =>
  method === 'GET' ? undefined
    : url.endsWith('/modifier-groups') ? { name: 'Uji', options: [{ name: 'A' }] }
    : url.endsWith('/modifier-options') ? { name: 'Uji' }
    : { modifierIds: [] };
// Satu permintaan nyata per entri FEATURE_ROUTES, ditambah gerbang lama (/tables, resep) dan Neraca.
const GATED: ReadonlyArray<readonly ['GET' | 'PUT' | 'POST', string]> = [
  ['GET', '/ingredients'],
  ['GET', '/stock-movements'],
  ['GET', '/reports/waste'],
  ['GET', '/reports/ingredient-usage'],
  ['GET', '/reports/stock-reconciliation'],
  ['GET', '/reports/ingredient-cost-audit'],
  ['GET', '/reports/hpp-backfill/dry-run'],
  ['GET', '/modifiers'],
  ['GET', '/modifier-groups'],
  ['PUT', `/products/${ID}/modifiers`],
  ['POST', `/products/${ID}/modifier-groups`],
  ['POST', `/products/${ID}/modifier-options`],
  ['GET', '/service-requests'],
  ['GET', '/suppliers'],
  ['GET', '/purchases'],
  ['GET', '/cash-counts'],
  ['GET', '/period-closes'],
  ['GET', '/fixed-assets'],
  ['GET', '/loans'],
  ['GET', '/equity'],
  ['GET', '/audit-logs'],
  ['GET', '/dashboard/businesses'],
  ['GET', '/tables'],
  ['GET', `/products/${ID}/hpp`],
  ['GET', '/reports/financial?asOf=2026-12-01'],
];

describe('BASIC: endpoint di luar paket 402 fitur_tidak_tersedia', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  it('setiap entri daftar endpoint terbatas punya kasus uji', () => {
    const urls = GATED.map(([, url]) => url.replace(ID, ':id'));
    expect(FEATURE_ROUTES.filter((route) => !urls.some((url) => url.startsWith(route.prefix)))).toEqual([]);
  });

  it('BASIC: Inventori, modifier, Neraca, Meja dan QR, Pembelian, Hitung kas, Tutup periode, Aset, Pinjaman, Modal, Audit, multi-usaha = 402', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const denied: string[] = [];
    for (const [method, url] of GATED) {
      const res = await shop.call(method, url, bodyFor(method, url));
      if (res.status !== 402 || res.error?.code !== 'fitur_tidak_tersedia') denied.push(`${method} ${url} -> ${res.status}`);
    }
    expect(denied).toEqual([]);
  });

  it('Expert (USAHA): tidak satu pun endpoint itu 402', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const blocked: string[] = [];
    for (const [method, url] of GATED) {
      const res = await shop.call(method, url, bodyFor(method, url));
      if (res.status === 402) blocked.push(`${method} ${url}`);
    }
    expect(blocked).toEqual([]);
  });

  it('BASIC: endpoint isi BASIC tetap 200 (beranda, produk, pesanan, laporan, laba rugi, biaya, tagihan, pengaturan)', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const urls = ['/dashboard', '/dashboard/revenue', '/products', '/categories', '/orders', '/reports/summary', '/reports/top-products', '/reports/sales-by-channel', '/reports/financial', '/expenses', '/billing/overview', '/store', '/staff', '/entitlements'];
    const statuses = Object.fromEntries(await Promise.all(urls.map(async (url) => [url, (await shop.call('GET', url)).status])));
    expect(statuses).toEqual(Object.fromEntries(urls.map((url) => [url, 200])));
  });

  it('BASIC: produk tanpa resep, bahan, dan modifier; HPP dari cost_price; pesanan dengan modifier 402', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const category = await shop.call('POST', '/categories', { name: 'Kopi' });
    const created = await shop.call('POST', '/products', { categoryId: category.data.id, name: 'Americano', price: 20_000, costPrice: 5_000, stockQty: 100 });
    const product = (await shop.call('GET', `/products/${created.data.id}`)).data;
    expect(product).toMatchObject({ isTracked: false, recipe: [], modifiers: [], capacity: 100, limitingIngredient: null, hpp: 5_000, marginPercent: 75, stockStatus: 'AVAILABLE' });
    const list = (await shop.call('GET', '/products?channel=POS&available=true')).data as Array<{ id: string }>;
    expect(list.map((item) => item.id)).toContain(created.data.id);

    const order = await shop.call('POST', '/orders', { idempotencyKey: randomUUID(), channel: 'POS', type: 'TAKEAWAY', paymentMethod: 'CASH', lines: [{ productId: created.data.id, quantity: 1, modifierIds: [randomUUID()] }] });
    expect(order.status).toBe(402);
    expect(order.error.code).toBe('fitur_tidak_tersedia');
  });

  it('Expert: cost_price menjadi HPP cadangan hanya untuk produk tanpa resep', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const category = await shop.call('POST', '/categories', { name: 'Kopi' });
    const created = await shop.call('POST', '/products', { categoryId: category.data.id, name: 'Air', price: 10_000, isTracked: false, costPrice: 2_000 });
    expect((await shop.call('GET', `/products/${created.data.id}`)).data).toMatchObject({ hpp: 2_000, marginPercent: 80 });
  });

  it('Beranda BASIC: produk belum punya HPP menggantikan stok menipis', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    const category = await shop.call('POST', '/categories', { name: 'Kopi' });
    await shop.call('POST', '/products', { categoryId: category.data.id, name: 'Tanpa HPP', price: 10_000, stockQty: 100 });
    await shop.call('POST', '/products', { categoryId: category.data.id, name: 'Ada HPP', price: 10_000, costPrice: 3_000, stockQty: 100 });
    const { data } = await shop.call('GET', '/dashboard');
    expect(data.lowIngredients).toEqual([]);
    expect(data.badProducts.map((product: { name: string }) => product.name)).toEqual(['Tanpa HPP']);
    expect(data.kpis.badProducts).toBe(1);
  });
});
