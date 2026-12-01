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
  return { from: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`, to: dateString(now) };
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

describe.runIf(dbAvailable)('owner equity module', () => {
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
    await prismaAdmin.ownerEquityEntry.deleteMany({
      where: { tenantId: KOPISORE, description: { startsWith: 'E2E-TEST' } },
    });
  });

  afterAll(async () => {
    await prismaAdmin.ownerEquityEntry.deleteMany({
      where: { tenantId: KOPISORE, description: { startsWith: 'E2E-TEST' } },
    });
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
      income: { netProfit: number };
      balance: {
        assets: { current: { cash: number; inventory: number }; total: number };
        liabilities: { total: number };
        equity: { ownerCapital: number; retainedEarnings: number; total: number };
        totalLiabilitiesAndEquity: number;
        isBalanced: boolean;
      };
      cashflow: { closingCash: number };
    };
  }

  async function createEquity(
    type: string,
    amount: number,
    description: string,
    paymentMethod = 'TRANSFER',
    date = dateString(new Date()),
  ) {
    const response = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/equity',
      payload: { date, type, amount, paymentMethod, description },
    });
    expect(response.statusCode).toBe(200);
    return response.json().data as { id: string };
  }

  it.each([
    ['OWNER', 200],
    ['MANAGER', 200],
    ['CASHIER', 403],
    ['KITCHEN', 403],
  ] as const)('GET /equity role %s -> %s', async (role, expected) => {
    const response = await request(role, { url: '/api/v1/equity?limit=5' });
    expect(response.statusCode).toBe(expected);
  });

  it.each([
    ['OWNER', true],
    ['MANAGER', false],
    ['CASHIER', false],
    ['KITCHEN', false],
  ] as const)('POST /equity role %s -> %s', async (role, allowed) => {
    const response = await request(role, {
      method: 'POST',
      url: '/api/v1/equity',
      payload: {
        date: dateString(new Date()),
        type: 'SETORAN_TUNAI',
        amount: 1_000,
        paymentMethod: 'CASH',
        description: `E2E-TEST-ROLE-${role}`,
      },
    });
    expect(response.statusCode).toBe(allowed ? 200 : 403);
  });

  it('setoran tunai Rp500.000 menaikkan kas, modal, dan ekuitas tanpa mengubah laba', async () => {
    const period = currentPeriod();
    const before = await financial('OWNER', period.from, period.to);
    const entry = await createEquity('SETORAN_TUNAI', 500_000, 'E2E-TEST-TUNAI');

    const after = await financial('OWNER', period.from, period.to);
    expect(after.income.netProfit).toBe(before.income.netProfit);
    expect(after.balance.assets.current.cash).toBe(before.balance.assets.current.cash + 500_000);
    expect(after.balance.equity.ownerCapital).toBe(
      before.balance.equity.ownerCapital + 500_000,
    );
    expect(after.balance.equity.total).toBe(before.balance.equity.total + 500_000);

    const voided = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/equity/${entry.id}/void`,
      payload: { reason: 'E2E void tunai' },
    });
    expect(voided.statusCode).toBe(200);
  });

  it('prive Rp50.000 menurunkan kas dan modal tanpa mengubah laba', async () => {
    const period = currentPeriod();
    const before = await financial('OWNER', period.from, period.to);
    await createEquity('PRIVE', 50_000, 'E2E-TEST-PRIVE', 'CASH');

    const after = await financial('OWNER', period.from, period.to);
    expect(after.income.netProfit).toBe(before.income.netProfit);
    expect(after.balance.assets.current.cash).toBe(before.balance.assets.current.cash - 50_000);
    expect(after.balance.equity.ownerCapital).toBe(
      before.balance.equity.ownerCapital - 50_000,
    );
  });

  it('setoran persediaan awal otomatis sama dengan OPENING_BALANCE dan menyeimbangkan neraca', async () => {
    const period = currentPeriod();
    const equityList = await request('OWNER', { url: '/api/v1/equity?limit=5' });
    const openingValue = equityList.json().data.openingBalanceValue as number;
    expect(openingValue).toBeGreaterThan(0);

    const before = await financial('OWNER', period.from, period.to);
    const alreadyApplied = Boolean(equityList.json().data.openingBalanceApplied);

    if (!alreadyApplied) {
      await createEquity('SETORAN_PERSEDIAAN_AWAL', openingValue, 'E2E-TEST-OPENING', 'LAINNYA');
    }

    const after = await financial('OWNER', period.from, period.to);
    expect(after.balance.assets.current.cash).toBe(before.balance.assets.current.cash);
    expect(after.balance.equity.ownerCapital).toBe(
      alreadyApplied ? before.balance.equity.ownerCapital : before.balance.equity.ownerCapital + openingValue,
    );
    expect(after.balance.isBalanced).toBe(true);
    expect(after.balance.totalLiabilitiesAndEquity).toBe(after.balance.assets.total);

    const duplicate = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/equity',
      payload: {
        date: dateString(new Date()),
        type: 'SETORAN_PERSEDIAAN_AWAL',
        amount: openingValue,
        paymentMethod: 'LAINNYA',
        description: 'E2E-TEST-OPENING-DUP',
      },
    });
    expect(duplicate.statusCode).toBe(409);
  });

  it('laba ditahan kumulatif tidak berubah saat periode laporan dipilih sebagian', async () => {
    const now = new Date();
    const today = dateString(now);
    const monthStart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
    const partialStart = dateString(new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - 2)));

    const full = await financial('OWNER', monthStart, today);
    const partial = await financial('OWNER', partialStart, today);
    expect(partial.balance.equity.retainedEarnings).toBe(
      full.balance.equity.retainedEarnings,
    );
  });

  it('identitas aset = kewajiban + ekuitas terpenuhi pada beberapa tanggal posisi', async () => {
    const equityList = await request('OWNER', { url: '/api/v1/equity?limit=5' });
    const openingValue = equityList.json().data.openingBalanceValue as number;
    if (!equityList.json().data.openingBalanceApplied) {
      await createEquity('SETORAN_PERSEDIAAN_AWAL', openingValue, 'E2E-TEST-OPENING-2', 'LAINNYA');
    }

    const today = dateString(new Date());
    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterday = dateString(yesterdayDate);
    const period = currentPeriod();

    for (const asOf of [yesterday, today]) {
      const report = await financial('OWNER', period.from, period.to, asOf);
      expect(report.balance.isBalanced).toBe(true);
      expect(report.balance.assets.total).toBeCloseTo(report.balance.totalLiabilitiesAndEquity, 2);
    }
  });

  it('tenant lain tidak dapat membaca modal tenant ini', async () => {
    const otherTenant = await prismaAdmin.tenant.findFirst({
      where: { slug: 'kopi-senja' },
      select: { id: true },
    });
    if (!otherTenant) return;

    const foreign = await prismaAdmin.ownerEquityEntry.create({
      data: {
        tenantId: otherTenant.id,
        date: new Date(`${dateString(new Date())}T00:00:00.000Z`),
        type: 'SETORAN_TUNAI',
        amount: 99_000,
        paymentMethod: 'CASH',
        description: 'E2E-TEST-FOREIGN',
      },
    });

    const response = await request('OWNER', { url: '/api/v1/equity?limit=100' });
    const ids = (response.json().data.items as Array<{ id: string }>).map((item) => item.id);
    expect(ids).not.toContain(foreign.id);

    await prismaAdmin.ownerEquityEntry.delete({ where: { id: foreign.id } });
  });
});
