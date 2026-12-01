import { randomUUID } from 'node:crypto';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';

import { useRealClock, useTestClock } from './clock';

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
  return { from: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`, to: dateString(now) };
}
function yesterday(): string {
  const date = new Date();
  date.setDate(date.getDate() - 1);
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

describe.runIf(dbAvailable)('fixed assets and loans', () => {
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

  async function cleanup(): Promise<void> {
    const assets = await prismaAdmin.fixedAsset.findMany({
      where: { tenantId: KOPISORE, name: { startsWith: 'E2E-TEST' } },
      select: { id: true },
    });
    const ids = assets.map((asset) => asset.id);
    if (ids.length > 0) {
      await prismaAdmin.ownerEquityEntry.deleteMany({ where: { fixedAssetId: { in: ids } } });
      await prismaAdmin.fixedAsset.deleteMany({ where: { id: { in: ids } } });
    }
    await prismaAdmin.loan.deleteMany({
      where: { tenantId: KOPISORE, lender: { startsWith: 'E2E-TEST' } },
    });
  }

  afterEach(cleanup);
  afterAll(async () => {
    await cleanup();
    await app.close();
  });

  function request(role: string, options: { method?: string; url: string; payload?: unknown }) {
    return app.inject({
      method: (options.method ?? 'GET') as 'GET' | 'POST',
      url: options.url,
      headers: { host: 'kopisore.localhost', authorization: `Bearer ${tokens[role]}` },
      ...(options.payload ? { payload: options.payload as object } : {}),
    });
  }

  async function financial(role: string, from: string, to: string, asOf = to) {
    const response = await request(role, {
      url: `/api/v1/reports/financial?from=${from}&to=${to}&asOf=${asOf}`,
    });
    expect(response.statusCode).toBe(200);
    return response.json().data as {
      income: { netProfit: number; expenses: { depreciation: number }; interestExpense: number };
      balance: {
        assets: {
          current: { cash: number; inventory: number };
          fixed: { equipment: number; accumulatedDepreciation: number; netBookValue: number; total: number };
          total: number;
        };
        liabilities: {
          bankLoan: number;
          shortTerm: number | null;
          longTerm: number;
          unclassified: number;
          interestPayable: number;
          total: number;
        };
        equity: { ownerCapital: number; retainedEarnings: number; total: number };
        totalLiabilitiesAndEquity: number;
        isBalanced: boolean;
        difference: number;
      };
      cashflow: {
        operating: { interest: number };
        investing: { equipmentPurchase: number };
        financing: { debtReceived: number; debtPaid: number };
        closingCash: number;
      };
    };
  }

  async function createAsset(options: {
    name: string;
    cost: number;
    life?: number;
    fundingSource?: 'KAS' | 'UTANG' | 'SETORAN_PEMILIK';
    loanId?: string;
    date?: string;
  }) {
    const response = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/fixed-assets',
      payload: {
        name: options.name,
        acquisitionDate: options.date ?? dateString(new Date()),
        cost: options.cost,
        usefulLifeMonths: options.life ?? 12,
        salvageValue: 0,
        fundingSource: options.fundingSource ?? 'KAS',
        ...(options.loanId ? { loanId: options.loanId } : {}),
      },
    });
    expect(response.statusCode).toBe(200);
    return response.json().data as { id: string };
  }

  async function createLoan(
    principal = 1_000_000,
    options: { tenorMonths?: number; annualRatePercent?: number } = {},
  ) {
    const response = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/loans',
      payload: {
        lender: `E2E-TEST-LENDER-${Date.now()}`,
        principal,
        disbursementDate: dateString(new Date()),
        annualRatePercent: options.annualRatePercent ?? 12,
        tenorMonths: options.tenorMonths ?? 12,
      },
    });
    expect(response.statusCode).toBe(200);
    return response.json().data as {
      id: string;
      installments: Array<{
        id: string;
        principalAmount: number;
        interestAmount: number;
        status: string;
      }>;
    };
  }

  it.each([
    ['OWNER', 200],
    ['MANAGER', 200],
    ['CASHIER', 403],
    ['KITCHEN', 403],
  ] as const)('GET aset/pinjaman role %s -> %s', async (role, expected) => {
    expect((await request(role, { url: '/api/v1/fixed-assets?limit=5' })).statusCode).toBe(expected);
    expect((await request(role, { url: '/api/v1/loans?limit=5' })).statusCode).toBe(expected);
  });

  it.each([
    ['OWNER', true],
    ['MANAGER', false],
    ['CASHIER', false],
    ['KITCHEN', false],
  ] as const)('POST aset/pinjaman role %s -> %s', async (role, allowed) => {
    const asset = await request(role, {
      method: 'POST',
      url: '/api/v1/fixed-assets',
      payload: {
        name: `E2E-TEST-ASSET-ROLE-${role}`,
        acquisitionDate: dateString(new Date()),
        cost: 12_000,
        usefulLifeMonths: 12,
        salvageValue: 0,
        fundingSource: 'KAS',
      },
    });
    expect(asset.statusCode).toBe(allowed ? 200 : 403);

    const loan = await request(role, {
      method: 'POST',
      url: '/api/v1/loans',
      payload: {
        lender: `E2E-TEST-LOAN-ROLE-${role}-${Date.now()}`,
        principal: 10_000,
        disbursementDate: dateString(new Date()),
        annualRatePercent: 0,
        tenorMonths: 12,
      },
    });
    expect(loan.statusCode).toBe(allowed ? 200 : 403);
  });

  it('aset tunai Rp1.200.000 disusutkan Rp100.000/bulan dan kas turun sekali', async () => {
    const period = currentPeriod();
    const before = await financial('OWNER', period.from, period.to);
    const yesterdayBefore = await financial('OWNER', period.from, period.to, yesterday());
    const asset = await createAsset({ name: 'E2E-TEST-PERALATAN', cost: 1_200_000 });

    const after = await financial('OWNER', period.from, period.to);
    expect(after.balance.assets.current.cash).toBe(before.balance.assets.current.cash - 1_200_000);
    expect(after.balance.assets.fixed.equipment).toBe(
      before.balance.assets.fixed.equipment + 1_200_000,
    );
    expect(after.balance.assets.fixed.accumulatedDepreciation).toBe(
      before.balance.assets.fixed.accumulatedDepreciation + 100_000,
    );
    expect(after.balance.assets.fixed.netBookValue).toBe(
      before.balance.assets.fixed.netBookValue + 1_100_000,
    );
    expect(after.income.expenses.depreciation).toBe(
      before.income.expenses.depreciation + 100_000,
    );
    expect(after.income.netProfit).toBe(before.income.netProfit - 100_000);
    expect(after.cashflow.investing.equipmentPurchase).toBe(
      before.cashflow.investing.equipmentPurchase + 1_200_000,
    );
    expect(after.cashflow.closingCash).toBe(before.cashflow.closingCash - 1_200_000);
    expect(after.balance.isBalanced).toBe(true);

    const beforeAcquisition = await financial(
      'OWNER',
      period.from,
      period.to,
      yesterday(),
    );
    expect(beforeAcquisition.balance.assets.fixed.equipment).toBe(
      yesterdayBefore.balance.assets.fixed.equipment,
    );
    expect(beforeAcquisition.balance.assets.fixed.accumulatedDepreciation).toBe(
      yesterdayBefore.balance.assets.fixed.accumulatedDepreciation,
    );

    const voided = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/fixed-assets/${asset.id}/void`,
      payload: { reason: 'E2E void aset' },
    });
    expect(voided.statusCode).toBe(200);

    const restored = await financial('OWNER', period.from, period.to);
    expect(restored.balance.assets.current.cash).toBe(before.balance.assets.current.cash);
    expect(restored.income.netProfit).toBe(before.income.netProfit);
  });

  it('aset dari setoran pemilik tidak mengubah kas dan menambah modal', async () => {
    const period = currentPeriod();
    const before = await financial('OWNER', period.from, period.to);
    const asset = await createAsset({
      name: 'E2E-TEST-ASET-MODAL',
      cost: 300_000,
      fundingSource: 'SETORAN_PEMILIK',
    });

    const after = await financial('OWNER', period.from, period.to);
    expect(after.balance.assets.current.cash).toBe(before.balance.assets.current.cash);
    expect(after.balance.equity.ownerCapital).toBe(
      before.balance.equity.ownerCapital + 300_000,
    );
    expect(after.balance.assets.fixed.netBookValue).toBe(
      before.balance.assets.fixed.netBookValue + 275_000,
    );
    expect(after.balance.isBalanced).toBe(true);

    await request('OWNER', {
      method: 'POST',
      url: `/api/v1/fixed-assets/${asset.id}/void`,
      payload: { reason: 'E2E void aset modal' },
    });
    const restored = await financial('OWNER', period.from, period.to);
    expect(restored.balance.equity.ownerCapital).toBe(before.balance.equity.ownerCapital);
  });

  it('jadwal angsuran: total pokok sama, pembayaran menandai PAID, jangka pendek/panjang terpisah', async () => {
    const period = currentPeriod();
    const before = await financial('OWNER', period.from, period.to);
    const created = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/loans',
      payload: {
        lender: `E2E-TEST-SCHEDULE-${Date.now()}`,
        principal: 240_000,
        disbursementDate: dateString(new Date()),
        annualRatePercent: 12,
        tenorMonths: 24,
        installmentMethod: 'POKOK_TETAP',
        accrueInterest: false,
      },
    });
    expect(created.statusCode).toBe(200);
    const loan = created.json().data as {
      id: string;
      installments: Array<{
        id: string;
        principalAmount: number;
        interestAmount: number;
        status: string;
      }>;
    };

    expect(loan.installments).toHaveLength(24);
    const totalPrincipal = loan.installments.reduce(
      (total, installment) => total + installment.principalAmount,
      0,
    );
    expect(totalPrincipal).toBeCloseTo(240_000, 2);

    const report = await financial('OWNER', period.from, period.to);
    expect(report.balance.liabilities.bankLoan).toBeCloseTo(
      before.balance.liabilities.bankLoan + 240_000,
      2,
    );
    expect(report.balance.liabilities.shortTerm ?? 0).toBeGreaterThan(0);
    expect(
      (report.balance.liabilities.shortTerm ?? 0) +
        report.balance.liabilities.longTerm +
        report.balance.liabilities.unclassified -
        before.balance.liabilities.bankLoan,
    ).toBeCloseTo(240_000, 2);

    const first = loan.installments[0]!;
    const payment = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/loans/${loan.id}/payments`,
      payload: {
        date: dateString(new Date()),
        principalAmount: first.principalAmount,
        interestAmount: first.interestAmount,
        method: 'TRANSFER',
        installmentId: first.id,
      },
    });
    expect(payment.statusCode).toBe(200);
    const paidInstallment = (payment.json().data.installments as Array<{ id: string; status: string }>).find(
      (installment) => installment.id === first.id,
    );
    expect(paidInstallment?.status).toBe('PAID');
  });

  it('jadwal angsuran manual dapat diubah selama belum ada pembayaran', async () => {
    const created = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/loans',
      payload: {
        lender: `E2E-TEST-MANUAL-${Date.now()}`,
        principal: 120_000,
        disbursementDate: dateString(new Date()),
        annualRatePercent: 12,
        tenorMonths: 12,
        installmentMethod: 'POKOK_TETAP',
        accrueInterest: false,
      },
    });
    const loan = created.json().data as { id: string; installments: Array<{ id: string }> };

    const mismatch = await request('OWNER', {
      method: 'PUT',
      url: `/api/v1/loans/${loan.id}/installments`,
      payload: {
        installments: [
          { dueDate: dateString(new Date()), principalAmount: 50_000, interestAmount: 1_000 },
        ],
      },
    });
    expect(mismatch.statusCode).toBe(400);

    const updated = await request('OWNER', {
      method: 'PUT',
      url: `/api/v1/loans/${loan.id}/installments`,
      payload: {
        installments: [
          { dueDate: dateString(new Date()), principalAmount: 40_000, interestAmount: 1_000 },
          { dueDate: dateString(new Date()), principalAmount: 80_000, interestAmount: 2_000 },
        ],
      },
    });
    expect(updated.statusCode).toBe(200);
    expect((updated.json().data.installments as unknown[]).length).toBe(2);

    const paid = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/loans/${loan.id}/payments`,
      payload: {
        date: dateString(new Date()),
        principalAmount: 1_000,
        interestAmount: 0,
        method: 'TRANSFER',
      },
    });
    expect(paid.statusCode).toBe(200);
    const locked = await request('OWNER', {
      method: 'PUT',
      url: `/api/v1/loans/${loan.id}/installments`,
      payload: {
        installments: [
          { dueDate: dateString(new Date()), principalAmount: 120_000, interestAmount: 0 },
        ],
      },
    });
    expect(locked.statusCode).toBe(409);
  });

  describe('akrual bunga pada tanggal tetap', () => {
    // Tanggal 1: laporan "bulan ini" adalah periode satu hari (from = to).
    beforeAll(() => useTestClock('2025-04-01T03:00:00.000Z'));
    afterAll(() => useRealClock());

    async function accrualLoan() {
      const created = await request('OWNER', {
        method: 'POST',
        url: '/api/v1/loans',
        payload: {
          lender: `E2E-TEST-ACCRUAL-${randomUUID()}`,
          principal: 1_200_000,
          disbursementDate: '2025-01-01',
          annualRatePercent: 12,
          tenorMonths: 6,
          installmentMethod: 'POKOK_TETAP',
          accrueInterest: true,
        },
      });
      expect(created.statusCode).toBe(200);
      return created.json().data as { installments: Array<{ dueDate: string; interestAmount: number | string }> };
    }

    it('akrual bunga pinjaman menambah bunga terutang pada laporan', async () => {
      const before = await financial('OWNER', '2025-03-01', '2025-04-01');
      await accrualLoan();
      const after = await financial('OWNER', '2025-03-01', '2025-04-01');
      expect(after.income.interestExpense).toBeGreaterThan(before.income.interestExpense);
      expect(after.balance.liabilities.interestPayable).toBeGreaterThan(before.balance.liabilities.interestPayable);
      expect(after.income.netProfit).toBeLessThan(before.income.netProfit);
    });

    it('periode satu hari (from = to) menghitung angsuran yang jatuh tempo hari itu', async () => {
      const before = await financial('OWNER', '2025-04-01', '2025-04-01');
      const loan = await accrualLoan();
      const due = loan.installments.find((installment) => installment.dueDate === '2025-04-01');
      expect(Number(due?.interestAmount)).toBeGreaterThan(0);
      const after = await financial('OWNER', '2025-04-01', '2025-04-01');
      expect(after.income.interestExpense - before.income.interestExpense).toBeCloseTo(Number(due?.interestAmount), 2);
    });
  });

  it('pembayaran angsuran mencatat variance terhadap jadwal', async () => {
    const period = currentPeriod();
    const before = await financial('OWNER', period.from, period.to);
    const loan = await createLoan(120_000, { tenorMonths: 12, annualRatePercent: 12 });
    const first = loan.installments[0]!;

    const payment = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/loans/${loan.id}/payments`,
      payload: {
        date: dateString(new Date()),
        principalAmount: first.principalAmount,
        interestAmount: first.interestAmount + 500,
        method: 'TRANSFER',
        installmentId: first.id,
      },
    });
    expect(payment.statusCode).toBe(200);
    expect(payment.json().data.payments[0].varianceAmount).toBeCloseTo(500, 2);

    const after = await financial('OWNER', period.from, period.to);
    expect(after.income.interestExpense).toBeCloseTo(
      before.income.interestExpense + first.interestAmount + 500,
      2,
    );
  });

  it('pencairan pinjaman menaikkan kas dan utang tanpa mengubah laba', async () => {
    const period = currentPeriod();
    const before = await financial('OWNER', period.from, period.to);
    await createLoan(1_000_000);

    const after = await financial('OWNER', period.from, period.to);
    expect(after.income.netProfit).toBe(before.income.netProfit);
    expect(after.balance.assets.current.cash).toBe(before.balance.assets.current.cash + 1_000_000);
    expect(after.balance.liabilities.bankLoan).toBeCloseTo(
      before.balance.liabilities.bankLoan + 1_000_000,
      2,
    );
    expect(after.cashflow.financing.debtReceived).toBe(
      before.cashflow.financing.debtReceived + 1_000_000,
    );
  });

  it('pembayaran pokok dan bunga mengurangi kas/utang serta mengakui beban bunga', async () => {
    const period = currentPeriod();
    const loan = await createLoan(1_000_000);
    const beforePayment = await financial('OWNER', period.from, period.to);

    const payment = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/loans/${loan.id}/payments`,
      payload: {
        date: dateString(new Date()),
        principalAmount: 100_000,
        interestAmount: 10_000,
        method: 'TRANSFER',
      },
    });
    expect(payment.statusCode).toBe(200);

    const after = await financial('OWNER', period.from, period.to);
    expect(after.balance.assets.current.cash).toBe(
      beforePayment.balance.assets.current.cash - 110_000,
    );
    expect(after.balance.liabilities.bankLoan).toBe(
      beforePayment.balance.liabilities.bankLoan - 100_000,
    );
    expect(after.income.interestExpense).toBe(
      beforePayment.income.interestExpense + 10_000,
    );
    expect(after.income.netProfit).toBe(beforePayment.income.netProfit - 10_000);
    expect(after.cashflow.operating.interest).toBe(
      beforePayment.cashflow.operating.interest + 10_000,
    );
    expect(after.cashflow.financing.debtPaid).toBe(
      beforePayment.cashflow.financing.debtPaid + 100_000,
    );
  });

  it('pembayaran pokok melebihi pinjaman ditolak', async () => {
    const loan = await createLoan(100_000);
    const response = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/loans/${loan.id}/payments`,
      payload: {
        date: dateString(new Date()),
        principalAmount: 100_001,
        interestAmount: 0,
        method: 'TRANSFER',
      },
    });
    expect(response.statusCode).toBe(400);
  });

  it('void pinjaman mengembalikan laporan ke baseline', async () => {
    const period = currentPeriod();
    const baseline = await financial('OWNER', period.from, period.to);
    const loan = await createLoan(1_000_000);

    const voided = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/loans/${loan.id}/void`,
      payload: { reason: 'E2E void pinjaman' },
    });
    expect(voided.statusCode).toBe(200);

    const after = await financial('OWNER', period.from, period.to);
    expect(after.balance.assets.current.cash).toBe(baseline.balance.assets.current.cash);
    expect(after.balance.liabilities.bankLoan).toBe(baseline.balance.liabilities.bankLoan);
    expect(after.income.netProfit).toBe(baseline.income.netProfit);
  });

  it('identitas aset = kewajiban + ekuitas pada beberapa tanggal posisi', async () => {
    await createLoan(500_000);
    await createAsset({ name: 'E2E-TEST-IDENTITY', cost: 240_000 });
    const period = currentPeriod();

    for (const asOf of [yesterday(), dateString(new Date())]) {
      const report = await financial('OWNER', period.from, period.to, asOf);
      expect(report.balance.isBalanced).toBe(true);
      expect(report.balance.assets.total).toBeCloseTo(
        report.balance.totalLiabilitiesAndEquity,
        2,
      );
    }
  });

  it('tenant lain tidak dapat membaca aset/pinjaman tenant ini', async () => {
    const otherTenant = await prismaAdmin.tenant.findFirst({
      where: { slug: 'kopi-senja' },
      select: { id: true },
    });
    if (!otherTenant) return;

    const foreignAsset = await prismaAdmin.fixedAsset.create({
      data: {
        tenantId: otherTenant.id,
        name: 'E2E-TEST-FOREIGN-ASSET',
        acquisitionDate: new Date(`${dateString(new Date())}T00:00:00.000Z`),
        cost: 10_000,
        usefulLifeMonths: 12,
        salvageValue: 0,
        fundingSource: 'KAS',
      },
    });
    const foreignLoan = await prismaAdmin.loan.create({
      data: {
        tenantId: otherTenant.id,
        lender: 'E2E-TEST-FOREIGN-LOAN',
        principal: 10_000,
        disbursementDate: new Date(`${dateString(new Date())}T00:00:00.000Z`),
        annualRatePercent: 0,
        tenorMonths: 12,
      },
    });

    const assets = await request('OWNER', { url: '/api/v1/fixed-assets?limit=100' });
    const assetIds = (assets.json().data as Array<{ id: string }>).map((row) => row.id);
    expect(assetIds).not.toContain(foreignAsset.id);

    const loans = await request('OWNER', { url: '/api/v1/loans?limit=100' });
    const loanIds = (loans.json().data as Array<{ id: string }>).map((row) => row.id);
    expect(loanIds).not.toContain(foreignLoan.id);

    await prismaAdmin.fixedAsset.delete({ where: { id: foreignAsset.id } });
    await prismaAdmin.loan.delete({ where: { id: foreignLoan.id } });
  });
});
