import { describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';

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
const KOPISORE = '00000000-0000-0000-0000-000000000001';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

describe.runIf(dbAvailable)('financial report access and consistency', () => {
  it.each([
    ['OWNER', 200],
    ['MANAGER', 200],
    ['CASHIER', 403],
    ['KITCHEN', 403],
  ] as const)('role %s mendapatkan status %s', async (role, expected) => {
    const app = await buildApp();
    await app.ready();

    try {
      const staff = await prismaAdmin.staff.findFirst({
        where: { tenantId: KOPISORE, role, isActive: true },
        select: { id: true, tenantId: true, storeId: true, name: true, role: true },
      });

      if (!staff) {
        return;
      }

      const token = app.jwt.sign({
        sub: staff.id,
        tenantId: staff.tenantId,
        storeId: staff.storeId,
        name: staff.name,
        role: staff.role,
      });

      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/reports/financial?from=${today()}&to=${today()}&asOf=${today()}`,
        headers: {
          host: 'kopisore.localhost',
          authorization: `Bearer ${token}`,
        },
      });

      expect(response.statusCode).toBe(expected);
    } finally {
      await app.close();
    }
  });

  it('owner mendapatkan laporan konsisten tanpa plug modal', async () => {
    const app = await buildApp();
    await app.ready();

    try {
      const staff = await prismaAdmin.staff.findFirst({
        where: { tenantId: KOPISORE, role: 'OWNER', isActive: true },
        select: { id: true, tenantId: true, storeId: true, name: true, role: true },
      });

      if (!staff) {
        return;
      }

      const token = app.jwt.sign({
        sub: staff.id,
        tenantId: staff.tenantId,
        storeId: staff.storeId,
        name: staff.name,
        role: staff.role,
      });

      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/reports/financial?from=${today()}&to=${today()}&asOf=${today()}`,
        headers: {
          host: 'kopisore.localhost',
          authorization: `Bearer ${token}`,
        },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<{
        data: {
          balance: {
            equity: { ownerCapital: number | null; total: number | null };
            isBalanced: boolean | null;
          };
          cashflow: {
            supplierPaymentsAvailable: boolean;
            operating: { supplierPayments: number };
            closingCash: number;
            cashAtPeriodEnd: number;
            isReconciled: boolean;
          };
          income: { expenseDataAvailable: boolean };
        };
      }>().data;

      expect(typeof body.balance.equity.ownerCapital).toBe('number');
      expect(typeof body.balance.equity.total).toBe('number');
      expect(typeof body.balance.isBalanced).toBe('boolean');
      expect(body.cashflow.supplierPaymentsAvailable).toBe(true);
      expect(body.cashflow.operating.supplierPayments).toBeGreaterThanOrEqual(0);
      expect(body.cashflow.closingCash).toBeCloseTo(body.cashflow.cashAtPeriodEnd, 2);
      expect(body.cashflow.isReconciled).toBe(true);
      expect(typeof body.income.expenseDataAvailable).toBe('boolean');
    } finally {
      await app.close();
    }
  });
});
