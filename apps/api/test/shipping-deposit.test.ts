import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { localDateString } from '../src/lib/time';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

// P-011b: ongkir titipan kurir (kriteria 1-8). Jam asli dipakai: createdAt dari Prisma/DB tidak ikut jam palsu vitest.
type TestApp = Awaited<ReturnType<typeof buildApp>>;
type Call = Awaited<ReturnType<typeof tenantOnPlan>>['call'];

const shiftDay = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const TODAY = localDateString(new Date(), 'WIB');
const YESTERDAY = shiftDay(TODAY, -1);
const TOMORROW = shiftDay(TODAY, 1);
const FIN = `/reports/financial?from=${TODAY.slice(0, 8)}01&to=${TODAY}&asOf=${TODAY}`;
const REPORT = `/reports/shipping?from=${TODAY}&to=${TODAY}`;
const HANDOVERS = '/shipping-handovers';
const PRICE = 100_000;
const COST = 30_000;

describe.sequential('P-011b titipan ongkir', () => {
  let app: TestApp;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  async function shop(plan: 'USAHA' | 'BASIC' = 'USAHA') {
    const t = await tenantOnPlan(app, plan, tenantIds);
    await prismaAdmin.storeSetting.updateMany({
      where: { tenantId: t.tenantId },
      data: { serviceRate: 0, taxRate: 0, rounding: 0, hoursEnabled: false, paymentMethods: { CASH: true, QRIS: true, CARD: true, UNPAID: true, COMPLIMENT: true } },
    });
    // Tanpa resep agar Expert bisa menjual; HPP manual (costPrice) hanya Basic, karena di Expert HPP tanpa persediaan membuat neraca timpang.
    const categoryId = randomUUID();
    const productId = randomUUID();
    await prismaAdmin.category.create({ data: { id: categoryId, tenantId: t.tenantId, storeId: t.storeId, name: 'Makanan' } });
    await prismaAdmin.product.create({
      data: {
        id: productId, tenantId: t.tenantId, storeId: t.storeId, categoryId, name: 'Nasi Box', price: PRICE, costPrice: plan === 'BASIC' ? COST : null, isTracked: false, stockQty: 500,
        channels: { create: [{ tenantId: t.tenantId, channel: 'POS', isPublished: true }] },
      },
    });
    const sell = async (shippingAmount: number, extra: Record<string, unknown> = {}) => {
      const res = await t.call('POST', '/orders', {
        idempotencyKey: randomUUID(), channel: 'POS', type: shippingAmount > 0 ? 'DELIVERY' : 'TAKEAWAY', paymentMethod: 'CASH',
        lines: [{ productId, quantity: 1 }], ...(shippingAmount > 0 ? { shippingAmount } : {}), ...extra,
      });
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      return res.data.order as { id: string; orderNo: string; total: number };
    };
    // Kas sistem versi computeSystemCash: pencocokan kas dengan kas fisik 0 -> selisih = -kas sistem.
    const systemCash = async () => {
      const res = await t.call('POST', '/cash-counts', { date: TODAY, source: 'LACI_KASIR', countedAmount: 0, note: 'QA ongkir sistem' });
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      return -res.data.difference as number;
    };
    const count = async (countedAmount: number) => {
      const res = await t.call('POST', '/cash-counts', { date: TODAY, source: 'LACI_KASIR', countedAmount, note: 'QA ongkir laci' });
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      return res.data.difference as number;
    };
    const handover = (amount: unknown, date: string = TODAY, call: Call = t.call) => call('POST', HANDOVERS, { date, amount, note: 'Kurir Andi' });
    const report = async (url = REPORT) => {
      const res = await t.call('GET', url);
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      return res.data;
    };
    const financial = async () => {
      // Basic tidak punya Neraca: asOf memicu 402, jadi hanya rentang periode.
      const res = await t.call('GET', plan === 'BASIC' ? FIN.replace(/&asOf=.*/, '') : FIN);
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      return res.data;
    };
    return { ...t, productId, sell, systemCash, count, handover, report, financial };
  }

  async function staff(t: { tenantId: string; storeId: string; ownerId: string; slug: string }, role: 'CASHIER' | 'KITCHEN' | 'MANAGER'): Promise<Call> {
    const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: t.ownerId } });
    const s = await prismaAdmin.staff.create({
      data: { tenantId: t.tenantId, storeId: t.storeId, name: `${role} uji`, role, pinHash: owner.pinHash, isActive: true, pinUpdatedAt: new Date() },
    });
    const token = app.jwt.sign({ sv: s.sessionVersion, sub: s.id, tenantId: t.tenantId, storeId: t.storeId, name: s.name, role });
    return async (method, url, payload) => {
      const res = await app.inject({ method, url: `/api/v1${url}`, headers: { host: `${t.slug}.localhost`, authorization: `Bearer ${token}` }, payload });
      const body = res.body ? res.json() : {};
      return { status: res.statusCode, data: body.data, error: body.error };
    };
  }

  it('1: penjualan 100.000 (bukan 112.000) di laba rugi, Beranda, dan laporan penjualan; HPP dan laba sama; pembayaran 112.000', async () => {
    const s = await shop('BASIC');
    const order = await s.sell(12_000);
    expect(order.total).toBe(112_000);
    const payments = await prismaAdmin.payment.findMany({ where: { orderId: order.id, status: 'PAID' } });
    expect(payments.reduce((sum, p) => sum + Number(p.amount), 0)).toBe(112_000);

    const { income } = await s.financial();
    expect(income.revenue.total).toBe(100_000);
    expect(income.revenue.food + income.revenue.beverages).toBe(100_000);
    expect(income.cogs).toBe(COST);
    expect(income.grossProfit).toBe(70_000);
    expect(income.netProfit).toBe(70_000);

    const dashboard = await s.call('GET', '/dashboard');
    expect(dashboard.status).toBe(200);
    expect(dashboard.data.kpis.revenueToday).toBe(100_000);

    const summary = await s.call('GET', `/reports/summary?from=${TODAY}&to=${TODAY}`);
    expect(summary.data).toMatchObject({ revenue: 100_000, hpp: COST, grossProfit: 70_000 });

    const byChannel = await s.call('GET', `/reports/sales-by-channel?from=${TODAY}&to=${TODAY}`);
    const pos = (byChannel.data as { channel: string; total: number; paidTotal: number }[]).find((r) => r.channel === 'POS');
    expect(pos).toMatchObject({ total: 100_000, paidTotal: 100_000 });
  });

  it('2: kas fisik X+112.000 -> selisih 0; tanpa serah X+100.000 -> -12.000 tanpa biaya; dengan serah 12.000 X+100.000 -> 0', async () => {
    const s = await shop();
    const x = await s.systemCash();
    await s.sell(12_000);
    expect(await s.count(x + 112_000)).toBe(0);
    expect(await s.count(x + 100_000)).toBe(-12_000);
    expect(await prismaAdmin.expense.count({ where: { tenantId: s.tenantId } })).toBe(0);
    const h = await s.handover(12_000);
    expect(h.status, JSON.stringify(h.error)).toBe(200);
    expect(await s.count(x + 100_000)).toBe(0);
    expect(await prismaAdmin.expense.count({ where: { tenantId: s.tenantId } })).toBe(0);
  });

  it('3: serah 0, pecahan, negatif, melebihi saldo, atau tanggal masa depan ditolak 400 dengan pesan', async () => {
    const s = await shop();
    await s.sell(12_000);
    for (const [amount, date] of [[0, TODAY], [1.5, TODAY], [-1, TODAY], [12_001, TODAY], [1_000, TOMORROW]] as const) {
      const res = await s.handover(amount, date);
      expect(res.status, `${amount} ${date}`).toBe(400);
      expect(res.error.message).toBeTruthy();
    }
    expect(await prismaAdmin.shippingHandover.count({ where: { tenantId: s.tenantId } })).toBe(0);
  });

  it('3: dua serah 8.000 bersamaan pada saldo 12.000 -> hanya satu berhasil; batal dengan alasan mengembalikan kas dan saldo', async () => {
    const s = await shop();
    await s.sell(12_000);
    const cashBefore = await s.systemCash();
    const results = await Promise.all([s.handover(8_000), s.handover(8_000)]);
    expect(results.map((r) => r.status).filter((st) => st === 200)).toHaveLength(1);
    expect(results.find((r) => r.status !== 200)?.status).toBeGreaterThanOrEqual(400);
    expect(await prismaAdmin.shippingHandover.count({ where: { tenantId: s.tenantId } })).toBe(1);
    expect(await s.systemCash()).toBe(cashBefore - 8_000);
    expect((await s.report()).closingBalance).toBe(4_000);

    const id = results.find((r) => r.status === 200)?.data.id as string;
    expect((await s.call('POST', `${HANDOVERS}/${id}/void`, { reason: '' })).status).toBe(400);
    const voided = await s.call('POST', `${HANDOVERS}/${id}/void`, { reason: 'Salah catat' });
    expect(voided.status, JSON.stringify(voided.error)).toBe(200);
    expect(voided.data.voidedAt).toBeTruthy();
    expect(await s.systemCash()).toBe(cashBefore);
    expect((await s.report()).closingBalance).toBe(12_000);
    expect((await s.call('POST', `${HANDOVERS}/${id}/void`, { reason: 'Batal lagi' })).status).toBeGreaterThanOrEqual(400);
  });

  it('4: arus kas memisah penerimaan penjualan, titipan ongkir diterima, serah ongkir; kas akhir = computeSystemCash', async () => {
    const s = await shop();
    await s.sell(12_000);
    expect((await s.handover(5_000)).status).toBe(200);
    const { cashflow, balance } = await s.financial();
    expect(cashflow.operating.receipts).toBe(100_000);
    expect(cashflow.operating.shippingReceived).toBe(12_000);
    expect(cashflow.operating.shippingHandedOver).toBe(5_000);
    expect(cashflow.operating.other).toBe(0);
    expect(cashflow.netChange).toBe(107_000);
    const system = await s.systemCash();
    expect(system).toBe(107_000);
    expect(cashflow.closingCash).toBe(system);
    expect(cashflow.cashAtPeriodEnd).toBe(system);
    expect(cashflow.isReconciled).toBe(true);
    expect(balance.assets.current.cash).toBe(system);
    expect((await s.financial()).income.expenses.total).toBe(0);
  });

  it('5: neraca Expert "Titipan ongkir" 12.000 lalu 0 setelah serah; persamaan seimbang', async () => {
    const s = await shop();
    await s.sell(12_000);
    let { balance } = await s.financial();
    expect(balance.liabilities.shippingDeposit).toBe(12_000);
    expect(balance.isBalanced).toBe(true);
    expect(balance.assets.total).toBe(balance.totalLiabilitiesAndEquity);
    expect((await s.handover(12_000)).status).toBe(200);
    ({ balance } = await s.financial());
    expect(balance.liabilities.shippingDeposit).toBe(0);
    expect(balance.isBalanced).toBe(true);
  });

  it('5: paket Basic tetap bisa serah dan laporan ongkir, tanpa neraca', async () => {
    const s = await shop('BASIC');
    await s.sell(12_000);
    expect((await s.handover(12_000)).status).toBe(200);
    expect((await s.report()).closingBalance).toBe(0);
    expect((await s.financial()).balance).toBeNull();
    expect((await s.financial()).income.revenue.total).toBe(100_000);
  });

  it('6: laporan ongkir 40.000/10.000/20.000/10.000 dengan potongan hari zona waktu toko', async () => {
    const s = await shop();
    const orders = [];
    for (const amount of [12_000, 10_000, 8_000, 10_000]) orders.push(await s.sell(amount));
    const refund = await s.call('POST', `/orders/${orders[3]!.orderNo}/refund`, { reason: 'Pelanggan batal' });
    expect(refund.status, JSON.stringify(refund.error)).toBe(200);
    expect((await s.handover(20_000)).status).toBe(200);
    const outside = await s.sell(5_000);
    // Kemarin 17:30Z = hari ini 00:30 WIB (masuk); hari ini 17:30Z = besok 00:30 WIB (keluar) walau tanggal UTC-nya hari ini.
    const move = async (orderId: string, at: string) => {
      const when = new Date(at);
      await prismaAdmin.order.update({ where: { id: orderId }, data: { createdAt: when, confirmedAt: when } });
      await prismaAdmin.payment.updateMany({ where: { orderId }, data: { createdAt: when, paidAt: when } });
    };
    await move(orders[0]!.id, `${YESTERDAY}T17:30:00.000Z`);
    await move(outside.id, `${TODAY}T17:30:00.000Z`);

    const r = await s.report();
    expect(r).toMatchObject({ openingBalance: 0, received: 40_000, returned: 10_000, handedOver: 20_000, closingBalance: 10_000, orderCount: 4 });
    expect(r.closingBalance).toBe(r.openingBalance + r.received - r.returned - r.handedOver);
    expect(r.days).toEqual([{ date: TODAY, received: 40_000, returned: 10_000, handedOver: 20_000, orderCount: 4 }]);
    const prev = await s.report(`/reports/shipping?from=${YESTERDAY}&to=${YESTERDAY}`);
    expect(prev).toMatchObject({ received: 0, closingBalance: 0, orderCount: 0 });
  });

  it('keamanan: pesanan yang sudah di-refund tidak bisa dibayar lagi (ongkir tidak terhitung diterima dua kali)', async () => {
    const s = await shop();
    const order = await s.sell(12_000);
    expect((await s.call('POST', `/orders/${order.orderNo}/refund`, { reason: 'Pelanggan batal' })).status).toBe(200);
    const again = await s.call('POST', `/orders/${order.orderNo}/payments`, { method: 'CASH' });
    expect(again.status).toBe(409);
    expect((await s.report())).toMatchObject({ received: 12_000, returned: 12_000, closingBalance: 0 });
  });

  it('keamanan: jumlah pembayaran harus sama dengan total pesanan', async () => {
    const s = await shop();
    const order = await s.sell(12_000, { paymentMethod: 'UNPAID' });
    const less = await s.call('POST', `/orders/${order.orderNo}/payments`, { method: 'CASH', amount: 5_000 });
    expect(less.status).toBe(400);
    expect(JSON.stringify(less.error)).toContain('Jumlah pembayaran harus sama dengan total pesanan.');
    const exact = await s.call('POST', `/orders/${order.orderNo}/payments`, { method: 'CASH', amount: order.total });
    expect(exact.status, JSON.stringify(exact.error)).toBe(200);
    expect((await s.report()).received).toBe(12_000);
  });

  it('7: batal pesanan lunas berongkir mengurangi titipan, kas, dan penjualan; saldo negatif diizinkan; belum lunas tidak mengubah saldo', async () => {
    const s = await shop();
    const paid = await s.sell(12_000);
    const cashPaid = await s.systemCash();
    expect((await s.handover(12_000)).status).toBe(200);
    const cancel = await s.call('POST', `/orders/${paid.orderNo}/cancel`, { reason: 'Pelanggan batal', returnStock: false });
    expect(cancel.status, JSON.stringify(cancel.error)).toBe(200);
    expect(cancel.data.paymentStatus).toBe('REFUNDED');
    expect(await s.systemCash()).toBe(cashPaid - 12_000 - 112_000);
    expect((await s.report()).closingBalance).toBe(-12_000);
    expect((await s.financial()).income.revenue.total).toBe(0);

    await s.sell(7_000, { paymentMethod: 'UNPAID' });
    expect((await s.report()).closingBalance).toBe(-12_000);
    expect((await s.report()).received).toBe(12_000);
  });

  it('8: tenant B tidak melihat atau membatalkan serah tenant A dan saldonya kosong', async () => {
    const a = await shop();
    const b = await shop('BASIC');
    await a.sell(12_000);
    const h = await a.handover(5_000);
    expect(h.status).toBe(200);
    const list = await b.call('GET', HANDOVERS);
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.data)).not.toContain(h.data.id);
    expect((await b.call('POST', `${HANDOVERS}/${h.data.id}/void`, { reason: 'Coba tenant lain' })).status).toBe(404);
    expect(await b.report()).toMatchObject({ received: 0, handedOver: 0, closingBalance: 0 });
    expect((await b.handover(5_000)).status).toBe(400);
    expect(await prismaAdmin.shippingHandover.findUniqueOrThrow({ where: { id: h.data.id } })).toMatchObject({ voidedAt: null });
  });

  it('8: kasir boleh mencatat serah (keputusan pemilik) tapi 403 untuk batal dan laporan; dapur 403 semuanya; manajer boleh semuanya', async () => {
    const s = await shop();
    await s.sell(12_000);
    const cashier = await staff(s, 'CASHIER');
    const kitchen = await staff(s, 'KITCHEN');
    const manager = await staff(s, 'MANAGER');
    const byCashier = await s.handover(3_000, TODAY, cashier);
    expect(byCashier.status, JSON.stringify(byCashier.error)).toBe(200);
    const id = byCashier.data.id as string;
    expect((await s.handover(1_000, TODAY, kitchen)).status).toBe(403);
    for (const call of [cashier, kitchen]) {
      expect((await call('POST', `${HANDOVERS}/${id}/void`, { reason: 'Tidak boleh' })).status).toBe(403);
      expect((await call('GET', REPORT)).status).toBe(403);
    }
    expect((await manager('GET', REPORT)).status).toBe(200);
    expect((await manager('POST', `${HANDOVERS}/${id}/void`, { reason: 'Manajer batalkan' })).status).toBe(200);
    expect((await s.report()).closingBalance).toBe(12_000);
  });

  it('8: serah dan batal serah pada bulan yang sudah ditutup ditolak PERIOD_CLOSED', async () => {
    const s = await shop();
    await s.sell(12_000);
    const h = await s.handover(2_000);
    expect(h.status).toBe(200);
    await prismaAdmin.periodClose.create({ data: { tenantId: s.tenantId, yearMonth: TODAY.slice(0, 7), closedById: s.ownerId, note: 'QA ongkir tutup' } });
    const created = await s.handover(1_000);
    expect(created.status).toBe(409);
    expect(created.error.code).toBe('PERIOD_CLOSED');
    const voided = await s.call('POST', `${HANDOVERS}/${h.data.id}/void`, { reason: 'Bulan tutup' });
    expect(voided.status).toBe(409);
    expect(voided.error.code).toBe('PERIOD_CLOSED');
    expect(await prismaAdmin.shippingHandover.count({ where: { tenantId: s.tenantId, voidedAt: null } })).toBe(1);
  });
});
