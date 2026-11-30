import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
const KOPISORE = '00000000-0000-0000-0000-000000000001';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}
function dateString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function currentYearMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
}
function previousMonthDate(): string {
  const now = new Date();
  return dateString(new Date(now.getFullYear(), now.getMonth() - 1, 15));
}
function today(): string {
  return dateString(new Date());
}

async function databaseReachable(): Promise<boolean> {
  try {
    await Promise.race([
      prismaAdmin.$queryRaw`SELECT 1`,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1_500)),
    ]);
    return true;
  } catch {
    return false;
  }
}

const dbAvailable = await databaseReachable();

describe.runIf(dbAvailable).sequential('period close', () => {
  let app: TestApp;
  const tokens: Record<string, string> = {};
  const yearMonth = currentYearMonth();
  const todayDate = today();
  const oldDate = previousMonthDate();
  const ids: Record<string, string> = {};
  const orderNo = `E2E-PERIOD-ORDER-${Date.now()}`;
  let closeId = '';

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    for (const role of ['OWNER', 'MANAGER', 'CASHIER', 'KITCHEN'] as const) {
      const staff = await prismaAdmin.staff.findFirst({
        where: { tenantId: KOPISORE, role, isActive: true },
        select: { id: true, tenantId: true, storeId: true, name: true, role: true },
      });
      if (staff) {
        tokens[role] = app.jwt.sign({ sv: 1,
          sub: staff.id,
          tenantId: staff.tenantId,
          storeId: staff.storeId,
          name: staff.name,
          role: staff.role,
        });
      }
    }

    const ingredient = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/ingredients',
      payload: {
        name: `E2E-PERIOD-BAHAN-${Date.now()}`,
        baseUnit: 'g',
        costPerBaseUnit: 180,
        initialStock: 10,
        purchaseUnits: [{ name: 'kg', conversionFactor: 1_000 }],
      },
    });
    ids.ingredient = ingredient.json().data.id as string;

    const supplier = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/suppliers',
      payload: { name: `E2E-PERIOD-SUP-${Date.now()}`, contact: '' },
    });
    ids.supplier = supplier.json().data.id as string;

    const expense = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: todayDate,
        category: 'LAINNYA',
        description: 'E2E-PERIOD expense',
        amount: 1_000,
        paymentMethod: 'CASH',
      },
    });
    expect(expense.statusCode).toBe(200);
    ids.expense = expense.json().data.id as string;

    const oldExpense = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: oldDate,
        category: 'LAINNYA',
        description: 'E2E-PERIOD old expense',
        amount: 1_000,
        paymentMethod: 'CASH',
      },
    });
    expect(oldExpense.statusCode).toBe(200);
    ids.oldExpense = oldExpense.json().data.id as string;

    const asset = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/fixed-assets',
      payload: {
        name: `E2E-PERIOD-ASSET-${Date.now()}`,
        acquisitionDate: todayDate,
        cost: 1_000,
        usefulLifeMonths: 12,
        salvageValue: 0,
        fundingSource: 'SETORAN_PEMILIK',
      },
    });
    expect(asset.statusCode).toBe(200);
    ids.asset = asset.json().data.id as string;

    const equity = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/equity',
      payload: {
        date: todayDate,
        type: 'SETORAN_TUNAI',
        amount: 1_000,
        paymentMethod: 'CASH',
        description: 'E2E-PERIOD modal',
      },
    });
    expect(equity.statusCode).toBe(200);
    ids.equity = equity.json().data.id as string;

    const loan = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/loans',
      payload: {
        lender: `E2E-PERIOD-LOAN-${Date.now()}`,
        principal: 1_000,
        disbursementDate: todayDate,
        annualRatePercent: 0,
        tenorMonths: 12,
      },
    });
    expect(loan.statusCode).toBe(200);
    ids.loan = loan.json().data.id as string;

    const cashCount = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/cash-counts',
      payload: {
        date: todayDate,
        source: 'LACI_KASIR',
        countedAmount: 0,
        note: 'E2E-PERIOD cash count',
      },
    });
    expect(cashCount.statusCode).toBe(200);
    ids.cashCount = cashCount.json().data.id as string;

    const store = await prismaAdmin.store.findFirstOrThrow({
      where: { tenantId: KOPISORE },
      select: { id: true },
    });
    const order = await prismaAdmin.order.create({
      data: {
        tenantId: KOPISORE,
        storeId: store.id,
        orderNo,
        idempotencyKey: `E2E-PERIOD-${Date.now()}`,
        channel: 'POS',
        type: 'TAKEAWAY',
        subtotal: 15_000,
        total: 15_000,
        status: 'CONFIRMED',
        paymentStatus: 'UNPAID',
        confirmedAt: new Date(),
      },
      select: { id: true },
    });
    ids.order = order.id;

    const purchase = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/purchases',
      payload: {
        supplierId: ids.supplier,
        date: todayDate,
        reference: `E2E-PERIOD-PUR-${Date.now()}`,
        items: [{ ingredientId: ids.ingredient, quantity: 1, unit: 'kg', unitCost: 180_000 }],
        confirmPriceDeviation: true,
      },
    });
    expect(purchase.statusCode).toBe(200);
    ids.purchase = purchase.json().data.id as string;

    const balance = await request('OWNER', {
      url: `/api/v1/reports/financial?from=${yearMonth}-01&to=${todayDate}&asOf=${todayDate}`,
    });
    const difference = (balance.json().data.balance.difference as number) ?? 0;
    if (difference > 0.01) {
      const balancing = await request('OWNER', {
        method: 'POST',
        url: '/api/v1/equity',
        payload: {
          date: todayDate,
          type: 'SETORAN_ASET',
          amount: difference,
          paymentMethod: 'LAINNYA',
          description: 'E2E-PERIOD balancing fixture',
        },
      });
      expect(balancing.statusCode).toBe(200);
      ids.balancingEquity = balancing.json().data.id as string;
    }

    const closed = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/period-closes',
      payload: {
        yearMonth,
        note: 'E2E-PERIOD',
        skipCashCountReason: 'E2E-PERIOD belum ada kas fisik',
      },
    });
    expect(closed.statusCode).toBe(200);
    closeId = closed.json().data.id as string;
  });

  afterAll(async () => {
    if (closeId) {
      const active = await prismaAdmin.periodClose.findFirst({
        where: { tenantId: KOPISORE, yearMonth, reopenedAt: null },
      });
      if (active) {
        await request('OWNER', {
          method: 'POST',
          url: `/api/v1/period-closes/${active.id}/reopen`,
          payload: { reason: 'E2E-PERIOD cleanup reopen', pin: '2468' },
        });
      }
    }
    await prismaAdmin.periodClose.deleteMany({ where: { tenantId: KOPISORE, yearMonth } });
    if (ids.purchase) {
      await prismaAdmin.stockMovement.deleteMany({ where: { purchaseId: ids.purchase } });
      await prismaAdmin.purchase.deleteMany({ where: { id: ids.purchase } });
    }
    if (ids.supplier) {
      await prismaAdmin.supplier.deleteMany({ where: { id: ids.supplier } });
    }
    if (ids.loan) {
      await prismaAdmin.loan.deleteMany({ where: { id: ids.loan } });
    }
    if (ids.asset) {
      await prismaAdmin.ownerEquityEntry.deleteMany({ where: { fixedAssetId: ids.asset } });
      await prismaAdmin.fixedAsset.deleteMany({ where: { id: ids.asset } });
    }
    if (ids.equity) {
      await prismaAdmin.ownerEquityEntry.deleteMany({ where: { id: ids.equity } });
    }
    if (ids.balancingEquity) {
      await prismaAdmin.ownerEquityEntry.deleteMany({ where: { id: ids.balancingEquity } });
    }
    await prismaAdmin.expense.deleteMany({
      where: { tenantId: KOPISORE, description: { startsWith: 'E2E-PERIOD' } },
    });
    await prismaAdmin.cashCount.deleteMany({
      where: { tenantId: KOPISORE, note: 'E2E-PERIOD cash count' },
    });
    if (ids.order) {
      await prismaAdmin.order.deleteMany({ where: { id: ids.order } });
    }
    if (ids.ingredient) {
      await prismaAdmin.stockMovement.deleteMany({ where: { ingredientId: ids.ingredient } });
      await prismaAdmin.ingredient.deleteMany({ where: { id: ids.ingredient } });
    }
    await app.close();
  });

  function request(role: string, options: { method?: string; url: string; payload?: unknown }) {
    return app.inject({
      method: (options.method ?? 'GET') as 'GET' | 'POST' | 'PATCH' | 'PUT',
      url: options.url,
      headers: { host: 'kopisore.localhost', authorization: `Bearer ${tokens[role]}` },
      ...(options.payload ? { payload: options.payload as object } : {}),
    });
  }

  it('hanya OWNER yang bisa menutup periode', async () => {
    for (const role of ['MANAGER', 'CASHIER', 'KITCHEN'] as const) {
      const response = await request(role, {
        method: 'POST',
        url: '/api/v1/period-closes',
        payload: {
          yearMonth,
          note: 'E2E-PERIOD',
          skipCashCountReason: 'E2E-PERIOD belum ada kas fisik',
        },
      });
      expect(response.statusCode).toBe(403);
    }
  });

  it.each([
    ['beban', '/api/v1/expenses', { date: todayDate, category: 'LAINNYA', description: 'E2E-PERIOD create expense', amount: 1_000, paymentMethod: 'CASH' }],
    ['aset', '/api/v1/fixed-assets', { name: 'E2E-PERIOD create asset', acquisitionDate: todayDate, cost: 1_000, usefulLifeMonths: 12, salvageValue: 0, fundingSource: 'SETORAN_PEMILIK' }],
    ['ekuitas', '/api/v1/equity', { date: todayDate, type: 'SETORAN_TUNAI', amount: 1_000, paymentMethod: 'CASH', description: 'E2E-PERIOD create equity' }],
    ['pinjaman', '/api/v1/loans', { lender: 'E2E-PERIOD create loan', principal: 1_000, disbursementDate: todayDate, annualRatePercent: 0, tenorMonths: 12 }],
    ['kas fisik', '/api/v1/cash-counts', { date: todayDate, source: 'LACI_KASIR', countedAmount: 1_000, note: 'E2E-PERIOD create count' }],
  ] as const)('create %s ditolak saat periode tertutup', async (_label, url, payload) => {
    const response = await request('OWNER', { method: 'POST', url, payload });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('PERIOD_CLOSED');
  });

  it('create pembelian ditolak saat periode tertutup', async () => {
    const response = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/purchases',
      payload: {
        supplierId: ids.supplier,
        date: todayDate,
        reference: 'E2E-PERIOD purchase create',
        items: [{ ingredientId: ids.ingredient, quantity: 1, unit: 'g', unitCost: 180 }],
      },
    });
    expect(response.statusCode).toBe(409);
  });

  it('update beban ditolak saat periode tertutup', async () => {
    const response = await request('OWNER', {
      method: 'PATCH',
      url: `/api/v1/expenses/${ids.expense}`,
      payload: { description: 'E2E-PERIOD update' },
    });
    expect(response.statusCode).toBe(409);
  });

  it('memindahkan tanggal dari periode terbuka ke tertutup ditolak', async () => {
    const response = await request('OWNER', {
      method: 'PATCH',
      url: `/api/v1/expenses/${ids.oldExpense}`,
      payload: { date: todayDate },
    });
    expect(response.statusCode).toBe(409);
  });

  it('memindahkan tanggal dari periode tertutup ke terbuka ditolak', async () => {
    const response = await request('OWNER', {
      method: 'PATCH',
      url: `/api/v1/expenses/${ids.expense}`,
      payload: { date: oldDate },
    });
    expect(response.statusCode).toBe(409);
  });

  it.each([
    ['beban', () => `/api/v1/expenses/${ids.expense}/void`, { reason: 'E2E-PERIOD void expense' }],
    ['ekuitas', () => `/api/v1/equity/${ids.equity}/void`, { reason: 'E2E-PERIOD void equity' }],
    ['aset', () => `/api/v1/fixed-assets/${ids.asset}/void`, { reason: 'E2E-PERIOD void asset' }],
    ['pinjaman', () => `/api/v1/loans/${ids.loan}/void`, { reason: 'E2E-PERIOD void loan' }],
    ['pembelian', () => `/api/v1/purchases/${ids.purchase}/void`, { reason: 'E2E-PERIOD void purchase' }],
    ['kas fisik', () => `/api/v1/cash-counts/${ids.cashCount}/void`, { reason: 'E2E-PERIOD void count' }],
  ] as const)('void %s ditolak saat periode tertutup', async (_label, url, payload) => {
    const response = await request('OWNER', { method: 'POST', url: url(), payload });
    expect(response.statusCode).toBe(409);
  });

  it('pembayaran pinjaman ditolak saat periode tertutup', async () => {
    const response = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/loans/${ids.loan}/payments`,
      payload: { date: todayDate, principalAmount: 1_000, interestAmount: 0, method: 'TRANSFER' },
    });
    expect(response.statusCode).toBe(409);
  });

  it('pembayaran dan refund pembelian ditolak saat periode tertutup', async () => {
    const payment = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/purchases/${ids.purchase}/payments`,
      payload: { date: todayDate, amount: 1_000, method: 'CASH' },
    });
    expect(payment.statusCode).toBe(409);

    const refund = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/purchases/${ids.purchase}/refunds`,
      payload: { date: todayDate, amount: 1_000, method: 'CASH' },
    });
    expect(refund.statusCode).toBe(409);
  });

  it('penyesuaian kas fisik ditolak saat periode tertutup', async () => {
    const response = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/cash-counts/${ids.cashCount}/adjustment`,
      payload: { note: 'E2E-PERIOD count adjustment' },
    });
    expect(response.statusCode).toBe(409);
  });

  it('pembayaran, refund, dan perubahan status pesanan ditolak saat periode tertutup', async () => {
    const payment = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/orders/${orderNo}/payments`,
      payload: { method: 'CASH' },
    });
    expect(payment.statusCode).toBe(409);

    const refund = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/orders/${orderNo}/refund`,
      payload: { reason: 'E2E-PERIOD refund order' },
    });
    expect(refund.statusCode).toBe(409);

    const status = await request('OWNER', {
      method: 'PATCH',
      url: `/api/v1/orders/${orderNo}/status`,
      payload: { status: 'PREPARING', note: '' },
    });
    expect(status.statusCode).toBe(409);
  });

  it('mutasi stok bertanggal ditolak saat periode tertutup', async () => {
    const adjustment = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/ingredients/${ids.ingredient}/adjustment`,
      payload: { newPhysicalStock: 1, reason: 'E2E-PERIOD stock adjustment' },
    });
    expect(adjustment.statusCode).toBe(409);

    const waste = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/ingredients/${ids.ingredient}/waste`,
      payload: { quantity: 1, reason: 'Kedaluwarsa', note: 'E2E-PERIOD waste' },
    });
    expect(waste.statusCode).toBe(409);

    const restock = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/ingredients/${ids.ingredient}/restock`,
      payload: { quantity: 1, purchasePrice: 180, note: 'E2E-PERIOD restock' },
    });
    expect(restock.statusCode).toBe(409);
  });

  it('PUT jadwal angsuran ditolak saat periode tertutup', async () => {
    const response = await request('OWNER', {
      method: 'PUT',
      url: `/api/v1/loans/${ids.loan}/installments`,
      payload: {
        installments: [{ dueDate: todayDate, principalAmount: 1_000, interestAmount: 0 }],
      },
    });
    expect(response.statusCode).toBe(409);
  });

  it('reopen butuh OWNER dan transaksi kembali diizinkan setelah reopen', async () => {
    const managerReopen = await request('MANAGER', {
      method: 'POST',
      url: `/api/v1/period-closes/${closeId}/reopen`,
      payload: { reason: 'E2E-PERIOD manager reopen', pin: '2468' },
    });
    expect(managerReopen.statusCode).toBe(403);

    const wrongPin = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/period-closes/${closeId}/reopen`,
      payload: { reason: 'E2E-PERIOD wrong pin', pin: '0000' },
    });
    expect(wrongPin.statusCode).toBe(401);

    const ownerReopen = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/period-closes/${closeId}/reopen`,
      payload: { reason: 'E2E-PERIOD owner reopen', pin: '2468' },
    });
    expect(ownerReopen.statusCode).toBe(200);

    const allowed = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: todayDate,
        category: 'LAINNYA',
        description: 'E2E-PERIOD expense after reopen',
        amount: 1_000,
        paymentMethod: 'CASH',
      },
    });
    expect(allowed.statusCode).toBe(200);
  });
});
