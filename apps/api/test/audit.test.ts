import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';

import { useRealClock, useTestClock } from './clock';

// Tanggal bisnis dihitung dari "hari ini": jam uji tetap agar hasil tidak bergantung pada tanggal menjalankan tes.
useTestClock('2025-06-15T05:00:00.000Z');
afterAll(() => useRealClock());

type TestApp = Awaited<ReturnType<typeof buildApp>>;
const KOPISORE = '00000000-0000-0000-0000-000000000001';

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

describe.runIf(dbAvailable)('ingredient cost audit and HPP dry-run', () => {
  let app: TestApp;
  let token = '';

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    const owner = await prismaAdmin.staff.findFirstOrThrow({
      where: { tenantId: KOPISORE, role: 'OWNER', isActive: true },
      select: { id: true, tenantId: true, storeId: true, name: true, role: true },
    });
    token = app.jwt.sign({ sv: 1,
      sub: owner.id,
      tenantId: owner.tenantId,
      storeId: owner.storeId,
      name: owner.name,
      role: owner.role,
    });

    const biji = await prismaAdmin.ingredient.findFirstOrThrow({
      where: { tenantId: KOPISORE, name: 'Biji kopi' },
      select: { id: true },
    });
    const supplier = await request('/api/v1/suppliers', {
      method: 'POST',
      payload: { name: `E2E-AUDIT-SUP-${Date.now()}`, contact: '' },
    });
    expect(supplier.statusCode).toBe(200);
    const purchase = await request('/api/v1/purchases', {
      method: 'POST',
      payload: {
        supplierId: supplier.json().data.id,
        date: new Date().toISOString().slice(0, 10),
        reference: `E2E-AUDIT-BIJI-${Date.now()}`,
        items: [{ ingredientId: biji.id, quantity: 1, unit: 'kg', unitCost: 180_000 }],
        confirmPriceDeviation: true,
      },
    });
    expect(purchase.statusCode).toBe(200);
  });

  afterAll(async () => {
    await app.close();
  });

  function request(
    url: string,
    options: { method?: 'GET' | 'POST'; payload?: unknown } = {},
  ) {
    return app.inject({
      method: options.method ?? 'GET',
      url,
      headers: { host: 'kopisore.localhost', authorization: `Bearer ${token}` },
      ...(options.payload ? { payload: options.payload as object } : {}),
    });
  }

  it('menampilkan movement dan konversi satuan Biji Kopi', async () => {
    const response = await request('/api/v1/reports/ingredient-cost-audit');
    expect(response.statusCode).toBe(200);
    const body = response.json().data as {
      ingredients: Array<{
        name: string;
        baseUnit: string;
        units: Array<{ name: string; conversionFactor: number }>;
        movements: Array<{ inputUnit: string | null; runningAverage: number }>;
      }>;
    };
    const biji = body.ingredients.find((ingredient) => ingredient.name === 'Biji kopi');
    expect(biji).toBeTruthy();
    expect(biji?.baseUnit).toBe('g');
    expect(biji?.units.some((unit) => unit.name === 'kg' && unit.conversionFactor === 1000)).toBe(
      true,
    );
    expect(biji?.movements.some((movement) => movement.inputUnit === 'kg')).toBe(true);
    expect(biji?.movements.some((movement) => movement.runningAverage > 0)).toBe(true);

    const bodyWithAudit = response.json().data as {
      ingredients: Array<{
        name: string;
        costMismatch: boolean;
        costDifference: number;
        replayedCost: number;
      }>;
      productsWithoutRecipe: unknown[];
      zeroHppOrders: unknown[];
      purchaseSpikes: unknown[];
      ingredientsWithoutCostBounds: unknown[];
      productsWithUntrackedRecipe: unknown[];
    };
    const bijiAudit = bodyWithAudit.ingredients.find(
      (ingredient) => ingredient.name === 'Biji kopi',
    );
    expect(typeof bijiAudit?.costMismatch).toBe('boolean');
    expect(typeof bijiAudit?.costDifference).toBe('number');
    expect(Array.isArray(bodyWithAudit.productsWithoutRecipe)).toBe(true);
    expect(Array.isArray(bodyWithAudit.zeroHppOrders)).toBe(true);
    expect(Array.isArray(bodyWithAudit.purchaseSpikes)).toBe(true);
    expect(Array.isArray(bodyWithAudit.ingredientsWithoutCostBounds)).toBe(true);
    expect(Array.isArray(bodyWithAudit.productsWithUntrackedRecipe)).toBe(true);
    expect('medianCost' in (bijiAudit as object)).toBe(false);
  });

  it('dry-run backfill tidak mengubah hppAmount pesanan', async () => {
    const before = await prismaAdmin.order.aggregate({
      where: { tenantId: KOPISORE, status: { not: 'CANCELLED' } },
      _sum: { hppAmount: true },
      _count: { _all: true },
    });
    const response = await request('/api/v1/reports/hpp-backfill/dry-run');
    expect(response.statusCode).toBe(200);
    const body = response.json().data as {
      dryRun: boolean;
      orders: Array<{ oldHpp: number; newHpp: number; difference: number }>;
      summary: { orderCount: number; oldHpp: number };
    };
    expect(body.dryRun).toBe(true);
    expect(body.orders.length).toBe(body.summary.orderCount);

    const after = await prismaAdmin.order.aggregate({
      where: { tenantId: KOPISORE, status: { not: 'CANCELLED' } },
      _sum: { hppAmount: true },
      _count: { _all: true },
    });
    expect(String(after._sum.hppAmount)).toBe(String(before._sum.hppAmount));
    expect(after._count._all).toBe(before._count._all);
  });
});
