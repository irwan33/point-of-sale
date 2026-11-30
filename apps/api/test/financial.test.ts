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

      const token = app.jwt.sign({ sv: 1,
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

  it('peringatan HPP 0 hanya menghitung pesanan PAID, terkonfirmasi, dalam periode', async () => {
    const app = await buildApp();
    await app.ready();
    const stamp = Date.now();
    const createdIds: string[] = [];

    try {
      const owner = await prismaAdmin.staff.findFirstOrThrow({
        where: { tenantId: KOPISORE, role: 'OWNER', isActive: true },
        select: { id: true, tenantId: true, storeId: true, name: true, role: true },
      });
      const store = await prismaAdmin.store.findFirstOrThrow({
        where: { tenantId: KOPISORE },
        select: { id: true },
      });
      const token = app.jwt.sign({ sv: 1,
        sub: owner.id,
        tenantId: owner.tenantId,
        storeId: owner.storeId,
        name: owner.name,
        role: owner.role,
      });

      const fixtures = [
        { paymentStatus: 'PAID' as const, status: 'CONFIRMED' as const, confirmed: true, total: 15_000 },
        { paymentStatus: 'PAID' as const, status: 'CONFIRMED' as const, confirmed: true, total: 20_000 },
        { paymentStatus: 'UNPAID' as const, status: 'PENDING_CONFIRMATION' as const, confirmed: false, total: 25_000 },
        { paymentStatus: 'REFUNDED' as const, status: 'CONFIRMED' as const, confirmed: true, total: 30_000 },
      ];

      for (const [index, fixture] of fixtures.entries()) {
        const order = await prismaAdmin.order.create({
          data: {
            tenantId: KOPISORE,
            storeId: store.id,
            orderNo: `E2E-HPP-${stamp}-${index}`,
            idempotencyKey: `E2E-HPP-${stamp}-${index}`,
            channel: 'POS',
            type: 'TAKEAWAY',
            subtotal: fixture.total,
            total: fixture.total,
            hppAmount: 0,
            status: fixture.status,
            paymentStatus: fixture.paymentStatus,
            confirmedAt: fixture.confirmed ? new Date() : null,
          },
          select: { id: true },
        });
        createdIds.push(order.id);
      }

      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/reports/financial?from=${today().slice(0, 7)}-01&to=${today()}&asOf=${today()}`,
        headers: { host: 'kopisore.localhost', authorization: `Bearer ${token}` },
      });
      expect(response.statusCode).toBe(200);
      const income = response.json().data.income as {
        zeroHppOrderCount: number;
        zeroHppRevenue: number;
      };
      expect(income.zeroHppOrderCount).toBe(2);
      expect(income.zeroHppRevenue).toBe(35_000);
    } finally {
      if (createdIds.length > 0) {
        await prismaAdmin.order.deleteMany({ where: { id: { in: createdIds } } });
      }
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

      const token = app.jwt.sign({ sv: 1,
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
