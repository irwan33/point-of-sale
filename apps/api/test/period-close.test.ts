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

describe.runIf(dbAvailable)('period close', () => {
  let app: TestApp;
  const tokens: Record<string, string> = {};
  const yearMonth = currentYearMonth();

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    for (const role of ['OWNER', 'MANAGER', 'CASHIER', 'KITCHEN'] as const) {
      const staff = await prismaAdmin.staff.findFirst({
        where: { tenantId: KOPISORE, role, isActive: true },
        select: { id: true, tenantId: true, storeId: true, name: true, role: true },
      });
      if (staff) {
        tokens[role] = app.jwt.sign({
          sub: staff.id,
          tenantId: staff.tenantId,
          storeId: staff.storeId,
          name: staff.name,
          role: staff.role,
        });
      }
    }
  });

  afterAll(async () => {
    await prismaAdmin.periodClose.deleteMany({
      where: { tenantId: KOPISORE, yearMonth },
    });
    await prismaAdmin.expense.deleteMany({
      where: { tenantId: KOPISORE, description: { startsWith: 'E2E-PERIOD' } },
    });
    await prismaAdmin.cashCount.deleteMany({
      where: { tenantId: KOPISORE, note: 'E2E-PERIOD cash count' },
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

  it('hanya OWNER yang bisa menutup, transaksi tertutup ditolak, reopen butuh alasan', async () => {
    const managerClose = await request('MANAGER', {
      method: 'POST',
      url: '/api/v1/period-closes',
      payload: {
        yearMonth,
        note: 'E2E-PERIOD',
        skipCashCountReason: 'E2E-PERIOD belum ada kas fisik',
      },
    });
    expect(managerClose.statusCode).toBe(403);

    for (const role of ['CASHIER', 'KITCHEN'] as const) {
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

    const preCount = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/cash-counts',
      payload: {
        date: dateString(new Date()),
        source: 'LACI_KASIR',
        countedAmount: 0,
        note: 'E2E-PERIOD cash count',
      },
    });
    expect(preCount.statusCode).toBe(200);
    const preCountId = preCount.json().data.id as string;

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
    const closeId = closed.json().data.id as string;

    const today = dateString(new Date());
    const expense = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: today,
        category: 'LAINNYA',
        description: 'E2E-PERIOD expense',
        amount: 1_000,
        paymentMethod: 'CASH',
      },
    });
    expect(expense.statusCode).toBe(409);
    expect(expense.json().error.code).toBe('PERIOD_CLOSED');

    const asset = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/fixed-assets',
      payload: {
        name: 'E2E-PERIOD asset',
        acquisitionDate: today,
        cost: 1_000,
        usefulLifeMonths: 12,
        salvageValue: 0,
        fundingSource: 'KAS',
      },
    });
    expect(asset.statusCode).toBe(409);

    const equity = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/equity',
      payload: {
        date: today,
        type: 'SETORAN_TUNAI',
        amount: 1_000,
        paymentMethod: 'CASH',
        description: 'E2E-PERIOD modal',
      },
    });
    expect(equity.statusCode).toBe(409);

    const loan = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/loans',
      payload: {
        lender: 'E2E-PERIOD loan',
        principal: 1_000,
        disbursementDate: today,
        annualRatePercent: 0,
        tenorMonths: 12,
      },
    });
    expect(loan.statusCode).toBe(409);

    const cashCount = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/cash-counts',
      payload: {
        date: today,
        source: 'LACI_KASIR',
        countedAmount: 1_000,
        note: 'E2E-PERIOD kas',
      },
    });
    expect(cashCount.statusCode).toBe(409);

    const supplierList = await request('OWNER', { url: '/api/v1/suppliers' });
    const supplierId = (supplierList.json().data as Array<{ id: string }>)[0]?.id;
    const ingredientList = await request('OWNER', {
      url: '/api/v1/ingredients?limit=100&active=true',
    });
    const ingredient = (
      ingredientList.json().data as Array<{ id: string; baseUnit: string }>
    )[0];
    if (supplierId && ingredient) {
      expect(
        (
          await request('OWNER', {
            method: 'POST',
            url: '/api/v1/purchases',
            payload: {
              supplierId,
              date: today,
              reference: 'E2E-PERIOD purchase create',
              items: [
                {
                  ingredientId: ingredient.id,
                  quantity: 1,
                  unit: ingredient.baseUnit,
                  unitCost: 1_000,
                },
              ],
            },
          })
        ).statusCode,
      ).toBe(409);
    }

    expect(
      (
        await request('OWNER', {
          method: 'POST',
          url: `/api/v1/cash-counts/${preCountId}/adjustment`,
          payload: { note: 'E2E-PERIOD count adjustment' },
        })
      ).statusCode,
    ).toBe(409);

    const expenses = await request('OWNER', { url: '/api/v1/expenses?limit=100' });
    const expenseId = (expenses.json().data.items as Array<{ id: string }>)[0]?.id;
    if (expenseId) {
      expect(
        (
          await request('OWNER', {
            method: 'PATCH',
            url: `/api/v1/expenses/${expenseId}`,
            payload: { description: 'E2E-PERIOD update' },
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await request('OWNER', {
            method: 'POST',
            url: `/api/v1/expenses/${expenseId}/void`,
            payload: { reason: 'E2E-PERIOD void' },
          })
        ).statusCode,
      ).toBe(409);
    }

    const equityList = await request('OWNER', { url: '/api/v1/equity?limit=100' });
    const equityId = (equityList.json().data.items as Array<{ id: string }>)[0]?.id;
    if (equityId) {
      expect(
        (
          await request('OWNER', {
            method: 'POST',
            url: `/api/v1/equity/${equityId}/void`,
            payload: { reason: 'E2E-PERIOD equity void' },
          })
        ).statusCode,
      ).toBe(409);
    }

    const assetList = await request('OWNER', { url: '/api/v1/fixed-assets?limit=100' });
    const assetId = (assetList.json().data as Array<{ id: string; status: string }>).find(
      (asset) => asset.status === 'ACTIVE',
    )?.id;
    if (assetId) {
      expect(
        (
          await request('OWNER', {
            method: 'POST',
            url: `/api/v1/fixed-assets/${assetId}/void`,
            payload: { reason: 'E2E-PERIOD asset void' },
          })
        ).statusCode,
      ).toBe(409);
    }

    const loanList = await request('OWNER', { url: '/api/v1/loans?limit=100' });
    const loanId = (loanList.json().data as Array<{ id: string; status: string }>).find(
      (loan) => loan.status !== 'VOID',
    )?.id;
    if (loanId) {
      expect(
        (
          await request('OWNER', {
            method: 'POST',
            url: `/api/v1/loans/${loanId}/payments`,
            payload: {
              date: dateString(new Date()),
              principalAmount: 1_000,
              interestAmount: 0,
              method: 'TRANSFER',
            },
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await request('OWNER', {
            method: 'POST',
            url: `/api/v1/loans/${loanId}/void`,
            payload: { reason: 'E2E-PERIOD loan void' },
          })
        ).statusCode,
      ).toBe(409);
    }

    const purchaseList = await request('OWNER', { url: '/api/v1/purchases?limit=100' });
    const purchaseId = (purchaseList.json().data.items as Array<{ id: string; status: string }>).find(
      (purchase) => purchase.status !== 'VOID',
    )?.id;
    if (purchaseId) {
      expect(
        (
          await request('OWNER', {
            method: 'POST',
            url: `/api/v1/purchases/${purchaseId}/payments`,
            payload: { date: dateString(new Date()), amount: 1_000, method: 'CASH' },
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await request('OWNER', {
            method: 'POST',
            url: `/api/v1/purchases/${purchaseId}/refunds`,
            payload: { date: dateString(new Date()), amount: 1_000, method: 'CASH' },
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await request('OWNER', {
            method: 'POST',
            url: `/api/v1/purchases/${purchaseId}/void`,
            payload: { reason: 'E2E-PERIOD purchase void' },
          })
        ).statusCode,
      ).toBe(409);
    }

    expect(
      (
        await request('OWNER', {
          method: 'POST',
          url: `/api/v1/cash-counts/${preCountId}/void`,
          payload: { reason: 'E2E-PERIOD count void' },
        })
      ).statusCode,
    ).toBe(409);

    const managerReopen = await request('MANAGER', {
      method: 'POST',
      url: `/api/v1/period-closes/${closeId}/reopen`,
      payload: { reason: 'E2E-PERIOD manager reopen' },
    });
    expect(managerReopen.statusCode).toBe(403);

    const ownerReopen = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/period-closes/${closeId}/reopen`,
      payload: { reason: 'E2E-PERIOD owner reopen' },
    });
    expect(ownerReopen.statusCode).toBe(200);

    const allowed = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/expenses',
      payload: {
        date: today,
        category: 'LAINNYA',
        description: 'E2E-PERIOD expense after reopen',
        amount: 1_000,
        paymentMethod: 'CASH',
      },
    });
    expect(allowed.statusCode).toBe(200);
  });
});
