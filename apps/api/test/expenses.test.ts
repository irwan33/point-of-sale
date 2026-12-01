import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';

import { useRealClock, useTestClock } from './clock';

// Tanggal bisnis dihitung dari "hari ini": jam uji tetap agar hasil tidak bergantung pada tanggal menjalankan tes.
useTestClock('2025-06-15T05:00:00.000Z');
afterAll(() => useRealClock());

type TestApp = Awaited<ReturnType<typeof buildApp>>;

const KOPISORE = '00000000-0000-0000-0000-000000000001';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function dateString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function currentPeriod(): { from: string; to: string } {
  const now = new Date();
  return {
    from: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`,
    to: dateString(now),
  };
}

function previousMonthPeriod(): { from: string; to: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const end = new Date(now.getFullYear(), now.getMonth(), 0);
  return { from: dateString(start), to: dateString(end) };
}

function shiftToday(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return dateString(date);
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

describe.runIf(dbAvailable)('expense module', () => {
  let app: TestApp;
  const tokens: Record<string, string> = {};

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
  });

  afterEach(async () => {
    await prismaAdmin.expense.deleteMany({
      where: { description: { startsWith: 'E2E-TEST' } },
    });
    await prismaAdmin.payment.deleteMany({ where: { reference: 'E2E-REFUND' } });
  });

  afterAll(async () => {
    await prismaAdmin.expense.deleteMany({
      where: { description: { startsWith: 'E2E-TEST' } },
    });
    await prismaAdmin.payment.deleteMany({ where: { reference: 'E2E-REFUND' } });
    await app.close();
  });

  function request(role: string, options: { method?: string; url: string; payload?: unknown }) {
    return app.inject({
      method: (options.method ?? 'GET') as 'GET' | 'POST' | 'PATCH',
      url: options.url,
      headers: {
        host: 'kopisore.localhost',
        authorization: `Bearer ${tokens[role]}`,
      },
      ...(options.payload ? { payload: options.payload as object } : {}),
    });
  }

  async function financial(
    role: string,
    from: string,
    to: string,
    asOf = to,
  ): Promise<{
    income: { netProfit: number; revenue: { total: number }; expenseDataAvailable: boolean };
    balance: { assets: { current: { cash: number } } };
    cashflow: {
      openingCash: number;
      closingCash: number;
      cashAtPeriodEnd: number;
      operating: { receipts: number };
    };
  }> {
    const response = await request(role, {
      url: `/api/v1/reports/financial?from=${from}&to=${to}&asOf=${asOf}`,
    });
    expect(response.statusCode).toBe(200);
    return response.json().data;
  }

  it.each([
    ['OWNER', 200],
    ['MANAGER', 200],
    ['CASHIER', 403],
    ['KITCHEN', 403],
  ] as const)('GET /expenses role %s -> %s', async (role, expected) => {
    const response = await request(role, { url: '/api/v1/expenses?limit=5' });
    expect(response.statusCode).toBe(expected);
  });

  it.each([
    ['OWNER', true],
    ['MANAGER', true],
    ['CASHIER', false],
    ['KITCHEN', false],
  ] as const)('POST /expenses role %s -> %s', async (role, allowed) => {
    const response = await request(role, {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: shiftToday(0),
        category: 'LAINNYA',
        description: `E2E-TEST-ROLE-${role}`,
        amount: 1_000,
        paymentMethod: 'CASH',
      },
    });

    expect(response.statusCode).toBe(allowed ? 200 : 403);
  });

  it('beban SEWA menurunkan laba dan kas; input penyusutan manual ditolak', async () => {
    const period = previousMonthPeriod();
    const baseline = await financial('OWNER', period.from, period.to);
    expect(baseline.income.expenseDataAvailable).toBe(false);

    const sewa = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: period.to,
        category: 'SEWA',
        description: 'E2E-TEST-SEWA',
        amount: 100_000,
        paymentMethod: 'TRANSFER',
      },
    });
    expect(sewa.statusCode).toBe(200);
    const sewaExpenseId = sewa.json().data.id as string;

    const afterSewa = await financial('OWNER', period.from, period.to);
    expect(afterSewa.income.netProfit).toBe(baseline.income.netProfit - 100_000);
    expect(afterSewa.cashflow.closingCash).toBe(baseline.cashflow.closingCash - 100_000);
    expect(afterSewa.balance.assets.current.cash).toBe(
      baseline.balance.assets.current.cash - 100_000,
    );
    expect(afterSewa.income.expenseDataAvailable).toBe(true);

    const depreciation = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: period.to,
        category: 'PENYUSUTAN',
        description: 'E2E-TEST-PENYUSUTAN',
        amount: 50_000,
        paymentMethod: 'LAINNYA',
      },
    });
    expect(depreciation.statusCode).toBe(400);

    const voidSewa = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/expenses/${sewaExpenseId}/void`,
      payload: { reason: 'E2E void sewa' },
    });
    expect(voidSewa.statusCode).toBe(200);

    const restored = await financial('OWNER', period.from, period.to);
    expect(restored.income.netProfit).toBe(baseline.income.netProfit);
    expect(restored.cashflow.closingCash).toBe(baseline.cashflow.closingCash);
    expect(restored.income.expenseDataAvailable).toBe(false);
  });

  it('beban di luar periode tidak masuk laba, beban sebelum periode mengubah kas awal', async () => {
    const period = currentPeriod();
    const baseline = await financial('OWNER', period.from, period.to);

    const previousMonth = previousMonthPeriod();
    const beforePeriod = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: previousMonth.to,
        category: 'LAINNYA',
        description: 'E2E-TEST-OPENING',
        amount: 25_000,
        paymentMethod: 'CASH',
      },
    });
    expect(beforePeriod.statusCode).toBe(200);

    const afterOpeningExpense = await financial('OWNER', period.from, period.to);
    expect(afterOpeningExpense.income.netProfit).toBe(baseline.income.netProfit);
    expect(afterOpeningExpense.cashflow.openingCash).toBe(baseline.cashflow.openingCash - 25_000);
    expect(afterOpeningExpense.cashflow.closingCash).toBe(baseline.cashflow.closingCash - 25_000);

    await request('OWNER', {
      method: 'POST',
      url: `/api/v1/expenses/${await prismaAdmin.expense.findFirstOrThrow({
        where: { description: 'E2E-TEST-OPENING' },
        select: { id: true },
      }).then((row) => row.id)}/void`,
      payload: { reason: 'E2E cleanup opening' },
    });

    const periodBefore = previousMonthPeriod();
    const baselinePrevious = await financial('OWNER', periodBefore.from, periodBefore.to);

    const outside = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: period.to,
        category: 'LAINNYA',
        description: 'E2E-TEST-OUTSIDE',
        amount: 10_000,
        paymentMethod: 'CASH',
      },
    });
    expect(outside.statusCode).toBe(200);

    const afterOutside = await financial('OWNER', periodBefore.from, periodBefore.to);
    expect(afterOutside.income.netProfit).toBe(baselinePrevious.income.netProfit);
    expect(afterOutside.cashflow.closingCash).toBe(baselinePrevious.cashflow.closingCash);
  });

  it('refund mengurangi pendapatan dan kas secara bersamaan', async () => {
    const period = currentPeriod();
    const before = await financial('OWNER', period.from, period.to);

    const order = await prismaAdmin.order.findFirst({
      where: { tenantId: KOPISORE, paymentStatus: 'PAID' },
      select: { id: true },
    });

    if (!order) {
      return;
    }

    const refund = await prismaAdmin.payment.create({
      data: {
        tenantId: KOPISORE,
        orderId: order.id,
        method: 'CASH',
        amount: 10_000,
        status: 'REFUNDED',
        reference: 'E2E-REFUND',
      },
    });

    const after = await financial('OWNER', period.from, period.to);
    expect(after.income.revenue.total).toBe(before.income.revenue.total - 10_000);
    expect(after.cashflow.closingCash).toBe(before.cashflow.closingCash - 10_000);
    expect(after.balance.assets.current.cash).toBe(before.balance.assets.current.cash - 10_000);

    await prismaAdmin.payment.delete({ where: { id: refund.id } });
  });

  it('tenant lain tidak dapat membaca beban tenant ini', async () => {
    const otherTenant = await prismaAdmin.tenant.findFirst({
      where: { slug: 'kopi-senja' },
      select: { id: true },
    });

    if (!otherTenant) {
      return;
    }

    const foreignExpense = await prismaAdmin.expense.create({
      data: {
        tenantId: otherTenant.id,
        date: new Date(`${shiftToday(0)}T00:00:00.000Z`),
        category: 'SEWA',
        description: 'E2E-TEST-FOREIGN',
        amount: 77_000,
        paymentMethod: 'CASH',
      },
    });

    const response = await request('OWNER', { url: '/api/v1/expenses?limit=100' });
    expect(response.statusCode).toBe(200);
    const ids = (response.json().data.items as Array<{ id: string }>).map((item) => item.id);
    expect(ids).not.toContain(foreignExpense.id);

    await prismaAdmin.expense.delete({ where: { id: foreignExpense.id } });
  });

  it.each([
    ['OWNER', true],
    ['MANAGER', true],
    ['CASHIER', false],
    ['KITCHEN', false],
  ] as const)('PATCH dan void /expenses role %s -> %s', async (role, allowed) => {
    const first = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: shiftToday(0),
        category: 'LAINNYA',
        description: `E2E-TEST-PATCH-${role}`,
        amount: 2_000,
        paymentMethod: 'CASH',
      },
    });
    expect(first.statusCode).toBe(200);
    const patchId = first.json().data.id as string;

    const patch = await request(role, {
      method: 'PATCH',
      url: `/api/v1/expenses/${patchId}`,
      payload: { description: `E2E-TEST-PATCH-${role}-UPDATED` },
    });
    expect(patch.statusCode).toBe(allowed ? 200 : 403);

    const second = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: shiftToday(0),
        category: 'LAINNYA',
        description: `E2E-TEST-VOID-${role}`,
        amount: 3_000,
        paymentMethod: 'CASH',
      },
    });
    expect(second.statusCode).toBe(200);
    const voidId = second.json().data.id as string;

    const voidResponse = await request(role, {
      method: 'POST',
      url: `/api/v1/expenses/${voidId}/void`,
      payload: { reason: `E2E void ${role}` },
    });
    expect(voidResponse.statusCode).toBe(allowed ? 200 : 403);
  });

  it('MANAGER tidak dapat void beban lebih dari 7 hari, OWNER dapat', async () => {
    const oldDate = shiftToday(-10);
    const created = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: oldDate,
        category: 'LAINNYA',
        description: 'E2E-TEST-OLD',
        amount: 5_000,
        paymentMethod: 'CASH',
      },
    });
    expect(created.statusCode).toBe(200);
    const expenseId = created.json().data.id as string;

    const managerVoid = await request('MANAGER', {
      method: 'POST',
      url: `/api/v1/expenses/${expenseId}/void`,
      payload: { reason: 'E2E manager void old' },
    });
    expect(managerVoid.statusCode).toBe(403);

    const ownerVoid = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/expenses/${expenseId}/void`,
      payload: { reason: 'E2E owner void old' },
    });
    expect(ownerVoid.statusCode).toBe(200);
  });

  it('tolak tanggal masa depan dan nominal tidak valid', async () => {
    const future = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: shiftToday(1),
        category: 'LAINNYA',
        description: 'E2E-TEST-FUTURE',
        amount: 1_000,
        paymentMethod: 'CASH',
      },
    });
    expect(future.statusCode).toBe(400);

    const zero = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: shiftToday(0),
        category: 'LAINNYA',
        description: 'E2E-TEST-ZERO',
        amount: 0,
        paymentMethod: 'CASH',
      },
    });
    expect(zero.statusCode).toBe(400);
  });
});
