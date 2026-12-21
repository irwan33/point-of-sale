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

describe.runIf(dbAvailable)('cash counts', () => {
  let app: TestApp;
  const tokens: Record<string, string> = {};
  let cashFixtureId = '';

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

    const cash = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/equity',
      payload: {
        date: dateString(new Date()),
        type: 'SETORAN_TUNAI',
        amount: 100_000,
        paymentMethod: 'CASH',
        description: 'E2E-CASH fixture modal',
      },
    });
    expect(cash.statusCode).toBe(200);
    cashFixtureId = cash.json().data.id as string;
  });

  async function cleanup(): Promise<void> {
    await prismaAdmin.cashCount.deleteMany({
      where: { tenantId: KOPISORE, note: { startsWith: 'E2E-CASH' } },
    });
    await prismaAdmin.expense.deleteMany({
      where: { tenantId: KOPISORE, description: { startsWith: 'Penyesuaian kas: E2E-CASH' } },
    });
    await prismaAdmin.otherIncome.deleteMany({
      where: { tenantId: KOPISORE, description: { startsWith: 'Penyesuaian kas: E2E-CASH' } },
    });
  }

  afterEach(cleanup);
  afterAll(async () => {
    await cleanup();
    if (cashFixtureId) {
      await prismaAdmin.ownerEquityEntry.deleteMany({ where: { id: cashFixtureId } });
    }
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

  async function cashNow(role = 'OWNER'): Promise<number> {
    const period = currentPeriod();
    const response = await request(role, {
      url: `/api/v1/reports/financial?from=${period.from}&to=${period.to}&asOf=${period.to}`,
    });
    expect(response.statusCode).toBe(200);
    return response.json().data.balance.assets.current.cash as number;
  }

  it.each([
    ['OWNER', 200],
    ['MANAGER', 200],
    ['CASHIER', 403],
    ['KITCHEN', 403],
  ] as const)('GET /cash-counts role %s -> %s', async (role, expected) => {
    expect((await request(role, { url: '/api/v1/cash-counts' })).statusCode).toBe(expected);
  });

  it.each([
    ['OWNER', true],
    ['MANAGER', true],
    ['CASHIER', false],
    ['KITCHEN', false],
  ] as const)('POST /cash-counts role %s -> %s', async (role, allowed) => {
    const response = await request(role, {
      method: 'POST',
      url: '/api/v1/cash-counts',
      payload: {
        date: dateString(new Date()),
        source: 'LAKI_KASIR'.replace('LAKI', 'LACI'),
        countedAmount: 1_000,
        note: `E2E-CASH-ROLE-${role}`,
      },
    });
    expect(response.statusCode).toBe(allowed ? 200 : 403);
  });

  it('selisih kas dihitung, penyesuaian membuat Expense, void mengembalikan angka', async () => {
    const system = await cashNow();
    const counted = system - 50_000;
    const created = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/cash-counts',
      payload: {
        date: dateString(new Date()),
        source: 'LACI_KASIR',
        countedAmount: counted,
        note: 'E2E-CASH-ADJUST',
      },
    });
    expect(created.statusCode).toBe(200);
    const count = created.json().data as { id: string; difference: number };
    expect(count.difference).toBeCloseTo(-50_000, 2);

    const managerAdjust = await request('MANAGER', {
      method: 'POST',
      url: `/api/v1/cash-counts/${count.id}/adjustment`,
      payload: { note: 'E2E-CASH penyesuaian' },
    });
    expect(managerAdjust.statusCode).toBe(403);

    const adjust = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/cash-counts/${count.id}/adjustment`,
      payload: { note: 'E2E-CASH penyesuaian' },
    });
    expect(adjust.statusCode).toBe(200);
    expect(adjust.json().data.adjustmentExpenseId).toBeTruthy();

    const afterAdjust = await cashNow();
    expect(afterAdjust).toBeCloseTo(counted, 2);

    const voidAdjust = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/cash-counts/${count.id}/void-adjustment`,
      payload: { reason: 'E2E-CASH batalkan penyesuaian' },
    });
    expect(voidAdjust.statusCode).toBe(200);

    const restored = await cashNow();
    expect(restored).toBeCloseTo(system, 2);
  });

  it('kas sistem memotong pembayaran di akhir hari WIB, bukan tengah malam UTC', async () => {
    const store = await prismaAdmin.store.findFirstOrThrow({ where: { tenantId: KOPISORE } });
    const key = `E2E-CASH-TZ-${Date.now()}`;
    // 2025-06-15T18:00Z = 16 Juni 01:00 WIB: milik hari berikutnya, padahal tanggal UTC-nya masih 15 Juni.
    const order = await prismaAdmin.order.create({
      data: {
        tenantId: KOPISORE,
        storeId: store.id,
        orderNo: key.slice(-32),
        idempotencyKey: key,
        channel: 'POS',
        type: 'TAKEAWAY',
        subtotal: 12_345,
        total: 12_345,
        payments: {
          create: {
            tenantId: KOPISORE,
            method: 'CASH',
            amount: 12_345,
            status: 'PAID',
            createdAt: new Date('2025-06-15T18:00:00.000Z'),
          },
        },
      },
    });
    try {
      const system = await cashNow();
      const created = await request('OWNER', {
        method: 'POST',
        url: '/api/v1/cash-counts',
        payload: {
          date: dateString(new Date()),
          source: 'LACI_KASIR',
          countedAmount: system,
          note: 'E2E-CASH-TZ',
        },
      });
      expect(created.statusCode, created.body).toBe(200);
      expect(created.json().data.difference).toBeCloseTo(0, 2);
    } finally {
      await prismaAdmin.order.delete({ where: { id: order.id } });
    }
  });

  it('selisih lebih membuat OtherIncome dan void mengembalikan kas', async () => {
    const system = await cashNow();
    const counted = system + 50_000;
    const created = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/cash-counts',
      payload: {
        date: dateString(new Date()),
        source: 'LACI_KASIR',
        countedAmount: counted,
        note: 'E2E-CASH-SURPLUS',
      },
    });
    expect(created.statusCode).toBe(200);
    const count = created.json().data as { id: string; difference: number };
    expect(count.difference).toBeCloseTo(50_000, 2);

    const adjust = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/cash-counts/${count.id}/adjustment`,
      payload: { note: 'E2E-CASH surplus' },
    });
    expect(adjust.statusCode).toBe(200);
    expect(adjust.json().data.adjustmentOtherIncomeId).toBeTruthy();
    expect(await cashNow()).toBeCloseTo(counted, 2);

    await request('OWNER', {
      method: 'POST',
      url: `/api/v1/cash-counts/${count.id}/void-adjustment`,
      payload: { reason: 'E2E-CASH batalkan surplus' },
    });
    expect(await cashNow()).toBeCloseTo(system, 2);
  });
});
