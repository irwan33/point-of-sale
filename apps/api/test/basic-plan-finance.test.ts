import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

describe('BASIC: HPP manual, BELANJA_BAHAN, Laba Rugi dan Arus Kas', () => {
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
    const sell = async (productId: string, quantity: number) => {
      const res = await shop.call('POST', '/orders', { idempotencyKey: randomUUID(), channel: 'POS', type: 'TAKEAWAY', paymentMethod: 'CASH', lines: [{ productId, quantity }] });
      expect(res.status).toBe(200);
      return prismaAdmin.order.findUniqueOrThrow({ where: { id: res.data.order.id } });
    };
    return { ...shop, categoryId: category.data.id as string, sell };
  }

  it('hppAmount = qty x cost_price saat konfirmasi dan tidak berubah saat HPP produk diubah', async () => {
    const shop = await basicShop();
    const product = await shop.call('POST', '/products', { categoryId: shop.categoryId, name: 'Kopi susu', price: 18_000, costPrice: 6_000, stockQty: 100 });
    expect(product.status).toBe(200);
    expect(product.data.costPrice).toBe(6_000);
    const order = await shop.sell(product.data.id, 2);
    expect(order.confirmedAt).not.toBeNull();
    expect(Number(order.hppAmount)).toBe(12_000);

    expect((await shop.call('PATCH', `/products/${product.data.id}`, { costPrice: 9_000 })).status).toBe(200);
    const again = await prismaAdmin.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(Number(again.hppAmount)).toBe(12_000);
    expect(Number((await shop.sell(product.data.id, 1)).hppAmount)).toBe(9_000);
  });

  it('produk tanpa HPP: hppAmount 0 dan Laba Rugi memberi peringatan pesanan tanpa HPP', async () => {
    const shop = await basicShop();
    const product = await shop.call('POST', '/products', { categoryId: shop.categoryId, name: 'Roti', price: 10_000, stockQty: 100 });
    expect(product.data.costPrice).toBeNull();
    expect(Number((await shop.sell(product.data.id, 1)).hppAmount)).toBe(0);
    const report = await shop.call('GET', '/reports/financial');
    expect(report.data.income.zeroHppOrderCount).toBe(1);
  });

  it('BELANJA_BAHAN masuk Arus Kas, tidak masuk Laba Rugi; tanpa Neraca dan tanpa saldo kas awal/akhir', async () => {
    const shop = await basicShop();
    const product = await shop.call('POST', '/products', { categoryId: shop.categoryId, name: 'Teh', price: 20_000, costPrice: 5_000, stockQty: 100 });
    await shop.sell(product.data.id, 10);
    const today = (await shop.call('GET', '/reports/financial')).data.meta.to as string;
    expect((await shop.call('POST', '/expenses', { date: today, category: 'BELANJA_BAHAN', amount: 40_000, paymentMethod: 'CASH' })).status).toBe(200);
    expect((await shop.call('POST', '/expenses', { date: today, category: 'GAJI', amount: 30_000, paymentMethod: 'CASH' })).status).toBe(200);

    const { data } = await shop.call('GET', '/reports/financial');
    expect(data.income.revenue.total).toBe(200_000);
    expect(data.income.cogs).toBe(50_000);
    expect(data.income.expenses.total).toBe(30_000);
    expect(data.income.netProfit).toBe(120_000);
    expect(data.cashflow.operating.rawMaterials).toBe(40_000);
    expect(data.cashflow.netChange).toBe(200_000 - 40_000 - 30_000);
    expect(data.balance).toBeNull();
    expect(data.cashflow.openingCash).toBeNull();
    expect(data.cashflow.closingCash).toBeNull();
  });

  it('paket dengan modul Pembelian (Expert) menolak kategori BELANJA_BAHAN dengan 400', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const today = (await shop.call('GET', '/reports/financial')).data.meta.to as string;
    const res = await shop.call('POST', '/expenses', { date: today, category: 'BELANJA_BAHAN', amount: 40_000 });
    expect(res.status).toBe(400);
    expect(await prismaAdmin.expense.count({ where: { tenantId: shop.tenantId } })).toBe(0);
  });
});
