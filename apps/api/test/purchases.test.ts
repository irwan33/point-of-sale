import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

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

describe.runIf(dbAvailable)('purchase module', () => {
  let app: TestApp;
  const tokens: Record<string, string> = {};
  let ingredient: { id: string; baseUnit: string; currentStock: string };
  let supplierCounter = 0;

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

    const created = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/ingredients',
      payload: {
        name: `E2E-TEST-BAHAN-${Date.now()}`,
        baseUnit: 'g',
        costPerBaseUnit: 180,
        minStock: 0,
        initialStock: 100,
        purchaseUnits: [{ name: 'kg', conversionFactor: 1_000 }],
      },
    });
    expect(created.statusCode).toBe(200);
    const body = created.json().data as {
      id: string;
      baseUnit: string;
      currentStock: number;
    };
    ingredient = {
      id: body.id,
      baseUnit: body.baseUnit,
      currentStock: String(body.currentStock),
    };
  });

  async function cleanup(): Promise<void> {
    const purchases = await prismaAdmin.purchase.findMany({
      where: {
        tenantId: KOPISORE,
        OR: [
          { reference: { startsWith: 'E2E-TEST' } },
          { supplier: { name: { startsWith: 'E2E-TEST' } } },
        ],
      },
      select: { id: true },
    });
    const ids = purchases.map((purchase) => purchase.id);

    if (ids.length > 0) {
      await prismaAdmin.stockMovement.deleteMany({ where: { purchaseId: { in: ids } } });
      await prismaAdmin.purchase.deleteMany({ where: { id: { in: ids } } });
    }
    await prismaAdmin.supplier.deleteMany({
      where: { tenantId: KOPISORE, name: { startsWith: 'E2E-TEST' } },
    });

  }

  afterEach(cleanup);
  afterAll(async () => {
    await cleanup();
    const testIngredients = await prismaAdmin.ingredient.findMany({
      where: { tenantId: KOPISORE, name: { startsWith: 'E2E-TEST-BAHAN' } },
      select: { id: true },
    });
    const ingredientIds = testIngredients.map((row) => row.id);
    if (ingredientIds.length > 0) {
      await prismaAdmin.stockMovement.deleteMany({
        where: { ingredientId: { in: ingredientIds } },
      });
      await prismaAdmin.ingredient.deleteMany({ where: { id: { in: ingredientIds } } });
    }
    await app.close();
  });

  function request(role: string, options: { method?: string; url: string; payload?: unknown }) {
    return app.inject({
      method: (options.method ?? 'GET') as 'GET' | 'POST' | 'PATCH' | 'DELETE',
      url: options.url,
      headers: {
        host: 'kopisore.localhost',
        authorization: `Bearer ${tokens[role]}`,
      },
      ...(options.payload ? { payload: options.payload as object } : {}),
    });
  }

  async function financial(role: string, from: string, to: string, asOf = to) {
    const response = await request(role, {
      url: `/api/v1/reports/financial?from=${from}&to=${to}&asOf=${asOf}`,
    });
    expect(response.statusCode).toBe(200);
    return response.json().data as {
      income: { netProfit: number; cogs: number };
      balance: {
        assets: { current: { cash: number; inventory: number } };
        liabilities: { tradePayable: number };
      };
      cashflow: {
        operating: { supplierPayments: number; receipts: number };
        closingCash: number;
        openingCash: number;
        cashAtPeriodEnd: number;
      };
    };
  }

  async function createSupplier(): Promise<string> {
    supplierCounter += 1;
    const response = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/suppliers',
      payload: { name: `E2E-TEST-SUP-${Date.now()}-${supplierCounter}`, contact: '08123' },
    });
    expect(response.statusCode).toBe(200);
    return response.json().data.id as string;
  }

  async function createPurchase(
    supplierId: string,
    options: { date?: string; reference?: string; amount?: number } = {},
  ): Promise<{ id: string; totalAmount: number }> {
    const response = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/purchases',
      payload: {
        supplierId,
        date: options.date ?? dateString(new Date()),
        reference: options.reference ?? `E2E-TEST-${Date.now()}`,
        items: [
          {
            ingredientId: ingredient.id,
            quantity: 10,
            unit: ingredient.baseUnit,
            unitCost: options.amount ?? 10_000,
          },
        ],
        confirmPriceDeviation: true,
      },
    });
    expect(response.statusCode).toBe(200);
    return response.json().data;
  }

  async function pay(purchaseId: string, amount: number, date?: string): Promise<void> {
    const response = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/purchases/${purchaseId}/payments`,
      payload: { date: date ?? dateString(new Date()), amount, method: 'CASH' },
    });
    expect(response.statusCode).toBe(200);
  }

  it.each([
    ['OWNER', 200],
    ['MANAGER', 200],
    ['CASHIER', 403],
    ['KITCHEN', 403],
  ] as const)('GET /purchases role %s -> %s', async (role, expected) => {
    const response = await request(role, { url: '/api/v1/purchases?limit=5' });
    expect(response.statusCode).toBe(expected);
  });

  it.each([
    ['OWNER', true],
    ['MANAGER', true],
    ['CASHIER', false],
    ['KITCHEN', false],
  ] as const)('POST /suppliers role %s -> %s', async (role, allowed) => {
    const response = await request(role, {
      method: 'POST',
      url: '/api/v1/suppliers',
      payload: { name: `E2E-TEST-SUP-ROLE-${role}-${Date.now()}`, contact: '' },
    });
    expect(response.statusCode).toBe(allowed ? 200 : 403);
  });

  it.each([
    ['OWNER', true],
    ['MANAGER', true],
    ['CASHIER', false],
    ['KITCHEN', false],
  ] as const)('POST /purchases role %s -> %s', async (role, allowed) => {
    const supplierId = await createSupplier();
    const response = await request(role, {
      method: 'POST',
      url: '/api/v1/purchases',
      payload: {
        supplierId,
        date: dateString(new Date()),
        reference: `E2E-TEST-ROLE-${role}-${Date.now()}`,
        items: [
          {
            ingredientId: ingredient.id,
            quantity: 1,
            unit: ingredient.baseUnit,
            unitCost: 1_000,
          },
        ],
        confirmPriceDeviation: true,
      },
    });
    expect(response.statusCode).toBe(allowed ? 200 : 403);
  });

  it.each([
    ['OWNER', true],
    ['MANAGER', true],
    ['CASHIER', false],
    ['KITCHEN', false],
  ] as const)('PATCH/DELETE supplier dan payment/void role %s -> %s', async (role, allowed) => {
    const supplierId = await createSupplier();
    const patch = await request(role, {
      method: 'PATCH',
      url: `/api/v1/suppliers/${supplierId}`,
      payload: { contact: '08999' },
    });
    expect(patch.statusCode).toBe(allowed ? 200 : 403);

    const deleteSupplier = await request(role, {
      method: 'DELETE',
      url: `/api/v1/suppliers/${supplierId}`,
    });
    expect(deleteSupplier.statusCode).toBe(allowed ? 200 : 403);

    const paymentSupplier = await createSupplier();
    const paymentPurchase = await createPurchase(paymentSupplier, { amount: 1_000 });
    const paymentResponse = await request(role, {
      method: 'POST',
      url: `/api/v1/purchases/${paymentPurchase.id}/payments`,
      payload: { date: dateString(new Date()), amount: 500, method: 'CASH' },
    });
    expect(paymentResponse.statusCode).toBe(allowed ? 200 : 403);

    const voidSupplier = await createSupplier();
    const voidPurchase = await createPurchase(voidSupplier, { amount: 1_000 });
    const voidResponse = await request(role, {
      method: 'POST',
      url: `/api/v1/purchases/${voidPurchase.id}/void`,
      payload: { reason: `E2E void role ${role}` },
    });
    expect(voidResponse.statusCode).toBe(allowed ? 200 : 403);
  });

  it('pembelian 1 kg dikonversi benar ke satuan dasar gram', async () => {
    const before = await prismaAdmin.ingredient.findUniqueOrThrow({
      where: { id: ingredient.id },
      select: { currentStock: true, costPerBaseUnit: true },
    });
    const supplierId = await createSupplier();
    const response = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/purchases',
      payload: {
        supplierId,
        date: dateString(new Date()),
        reference: `E2E-TEST-KG-${Date.now()}`,
        items: [
          {
            ingredientId: ingredient.id,
            quantity: 1,
            unit: 'kg',
            unitCost: 100_000,
          },
        ],
        confirmPriceDeviation: true,
      },
    });
    expect(response.statusCode).toBe(200);
    const after = await prismaAdmin.ingredient.findUniqueOrThrow({
      where: { id: ingredient.id },
      select: { currentStock: true, costPerBaseUnit: true },
    });
    expect(Number(after.currentStock)).toBeCloseTo(Number(before.currentStock) + 1_000, 3);
    const expected =
      (Number(before.currentStock) * Number(before.costPerBaseUnit) + 1_000 * 100) /
      (Number(before.currentStock) + 1_000);
    expect(Number(after.costPerBaseUnit)).toBeCloseTo(expected, 3);

    const costAudit = await prismaAdmin.auditLog.findFirst({
      where: {
        tenantId: KOPISORE,
        entityType: 'ingredient',
        entityId: ingredient.id,
        action: { contains: 'Mengubah biaya bahan' },
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(costAudit?.metadata).toMatchObject({
      source: 'PURCHASE',
      oldCost: Number(before.costPerBaseUnit),
      newCost: Number(after.costPerBaseUnit),
    });
    expect(costAudit?.actorName).toBe('Pemilik');
  });

  it('menolak pembelian jika stok > 0 tetapi costPerBaseUnit 0', async () => {
    const supplierId = await createSupplier();
    const zeroCost = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/ingredients',
      payload: {
        name: `E2E-TEST-BAHAN-ZERO-${Date.now()}`,
        baseUnit: 'g',
        costPerBaseUnit: 0,
        initialStock: 10,
        purchaseUnits: [],
      },
    });
    expect(zeroCost.statusCode).toBe(200);
    const zeroId = zeroCost.json().data.id as string;

    const response = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/purchases',
      payload: {
        supplierId,
        date: dateString(new Date()),
        reference: `E2E-TEST-ZERO-COST-${Date.now()}`,
        items: [
          { ingredientId: zeroId, quantity: 1, unit: 'g', unitCost: 1_000 },
        ],
      },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.message).toContain('rekonsiliasi biaya');
  });

  it('menolak pembelian di luar batas biaya bahan yang diatur', async () => {
    const before = await prismaAdmin.ingredient.findUniqueOrThrow({
      where: { id: ingredient.id },
      select: { minCostPerBaseUnit: true, maxCostPerBaseUnit: true },
    });
    const supplierId = await createSupplier();
    await request('OWNER', {
      method: 'PATCH',
      url: `/api/v1/ingredients/${ingredient.id}`,
      payload: { minCostPerBaseUnit: 1, maxCostPerBaseUnit: 10 },
    });

    try {
      const response = await request('OWNER', {
        method: 'POST',
        url: '/api/v1/purchases',
        payload: {
          supplierId,
          date: dateString(new Date()),
          reference: `E2E-TEST-BOUNDS-${Date.now()}`,
          items: [
            {
              ingredientId: ingredient.id,
              quantity: 1,
              unit: ingredient.baseUnit,
              unitCost: 1_000,
            },
          ],
          confirmPriceDeviation: true,
        },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.message).toContain('di luar batas biaya');
    } finally {
      await request('OWNER', {
        method: 'PATCH',
        url: `/api/v1/ingredients/${ingredient.id}`,
        payload: {
          minCostPerBaseUnit: before.minCostPerBaseUnit,
          maxCostPerBaseUnit: before.maxCostPerBaseUnit,
        },
      });
    }
  });

  it('menolak harga menyimpang dan mencatat konfirmasi di audit log', async () => {
    const supplierId = await createSupplier();
    const fixture = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/ingredients',
      payload: {
        name: `E2E-TEST-BAHAN-DEVIASI-${Date.now()}`,
        baseUnit: 'g',
        costPerBaseUnit: 180,
        initialStock: 100,
        purchaseUnits: [],
      },
    });
    expect(fixture.statusCode).toBe(200);
    const fixtureId = fixture.json().data.id as string;
    const payload = {
      supplierId,
      date: dateString(new Date()),
      reference: `E2E-TEST-DEVIASI-${Date.now()}`,
      items: [{ ingredientId: fixtureId, quantity: 20, unit: 'g', unitCost: 10_000 }],
    };

    const rejected = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/purchases',
      payload,
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json().error.message).toContain('confirmPriceDeviation');

    const confirmed = await request('OWNER', {
      method: 'POST',
      url: '/api/v1/purchases',
      payload: { ...payload, confirmPriceDeviation: true },
    });
    expect(confirmed.statusCode).toBe(200);
    const purchaseId = confirmed.json().data.id as string;

    const audit = await prismaAdmin.auditLog.findFirst({
      where: {
        tenantId: KOPISORE,
        entityType: 'purchase',
        entityId: purchaseId,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.metadata).toMatchObject({
      priceDeviationConfirmed: true,
    });
  });

  it('dua pembelian harga berbeda memperbarui biaya rata-rata tertimbang bahan', async () => {
    const before = await prismaAdmin.ingredient.findUniqueOrThrow({
      where: { id: ingredient.id },
      select: { currentStock: true, costPerBaseUnit: true },
    });
    const supplierId = await createSupplier();
    await createPurchase(supplierId, { amount: 1_000 });
    await createPurchase(supplierId, { amount: 3_000 });

    const after = await prismaAdmin.ingredient.findUniqueOrThrow({
      where: { id: ingredient.id },
      select: { currentStock: true, costPerBaseUnit: true },
    });

    const expected =
      (Number(before.currentStock) * Number(before.costPerBaseUnit) + 10 * 1_000 + 10 * 3_000) /
      (Number(before.currentStock) + 20);

    expect(Number(after.currentStock)).toBeCloseTo(Number(before.currentStock) + 20, 4);
    expect(Number(after.costPerBaseUnit)).toBeCloseTo(expected, 3);
  });

  it('pembelian lunas menurunkan kas, menaikkan persediaan, utang nol, laba tetap', async () => {
    const period = currentPeriod();
    const before = await financial('OWNER', period.from, period.to);
    const supplierId = await createSupplier();
    const purchase = await createPurchase(supplierId, { amount: 10_000 });
    expect(purchase.totalAmount).toBe(100_000);

    await pay(purchase.id, 100_000);

    const after = await financial('OWNER', period.from, period.to);
    expect(after.income.netProfit).toBe(before.income.netProfit);
    expect(after.income.cogs).toBe(before.income.cogs);
    expect(after.balance.assets.current.cash).toBe(before.balance.assets.current.cash - 100_000);
    expect(after.balance.assets.current.inventory).toBe(
      before.balance.assets.current.inventory + 100_000,
    );
    expect(after.balance.liabilities.tradePayable).toBe(before.balance.liabilities.tradePayable);
    expect(after.cashflow.operating.supplierPayments).toBe(
      before.cashflow.operating.supplierPayments + 100_000,
    );
  });

  it('pembelian belum bayar menaikkan utang dan persediaan tanpa mengubah kas/laba', async () => {
    const period = currentPeriod();
    const before = await financial('OWNER', period.from, period.to);
    const supplierId = await createSupplier();
    const purchase = await createPurchase(supplierId, { amount: 10_000 });

    const after = await financial('OWNER', period.from, period.to);
    expect(after.income.netProfit).toBe(before.income.netProfit);
    expect(after.balance.assets.current.cash).toBe(before.balance.assets.current.cash);
    expect(after.balance.assets.current.inventory).toBe(
      before.balance.assets.current.inventory + 100_000,
    );
    expect(after.balance.liabilities.tradePayable).toBe(
      before.balance.liabilities.tradePayable + purchase.totalAmount,
    );
  });

  it('pembayaran sebagian menjadi PARTIAL lalu PAID dan utang turun', async () => {
    const supplierId = await createSupplier();
    const purchase = await createPurchase(supplierId, { amount: 10_000 });

    await pay(purchase.id, 40_000);
    const partial = await request('OWNER', { url: '/api/v1/purchases?limit=100' });
    const partialRow = (partial.json().data.items as Array<{ id: string; status: string }>).find(
      (row) => row.id === purchase.id,
    );
    expect(partialRow?.status).toBe('PARTIAL');

    await pay(purchase.id, 60_000);
    const paid = await request('OWNER', { url: '/api/v1/purchases?limit=100' });
    const paidRow = (paid.json().data.items as Array<{ id: string; status: string }>).find(
      (row) => row.id === purchase.id,
    );
    expect(paidRow?.status).toBe('PAID');
  });

  it('pembayaran melebihi total ditolak', async () => {
    const supplierId = await createSupplier();
    const purchase = await createPurchase(supplierId, { amount: 10_000 });
    const response = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/purchases/${purchase.id}/payments`,
      payload: { date: dateString(new Date()), amount: 100_001, method: 'CASH' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('void pembelian berbayar diblokir sampai dana dikembalikan pemasok', async () => {
    const period = currentPeriod();
    const baseline = await financial('OWNER', period.from, period.to);
    const supplierId = await createSupplier();
    const purchase = await createPurchase(supplierId, { amount: 10_000 });
    await pay(purchase.id, 40_000);

    const blocked = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/purchases/${purchase.id}/void`,
      payload: { reason: 'E2E void pembelian' },
    });
    expect(blocked.statusCode).toBe(400);

    const refund = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/purchases/${purchase.id}/refunds`,
      payload: { date: dateString(new Date()), amount: 40_000, method: 'TRANSFER' },
    });
    expect(refund.statusCode).toBe(200);

    const voided = await request('OWNER', {
      method: 'POST',
      url: `/api/v1/purchases/${purchase.id}/void`,
      payload: { reason: 'E2E void pembelian' },
    });
    expect(voided.statusCode).toBe(200);

    const after = await financial('OWNER', period.from, period.to);
    expect(after.income.netProfit).toBe(baseline.income.netProfit);
    expect(after.balance.assets.current.cash).toBe(baseline.balance.assets.current.cash);
    expect(after.balance.assets.current.inventory).toBe(
      baseline.balance.assets.current.inventory,
    );
    expect(after.balance.liabilities.tradePayable).toBe(baseline.balance.liabilities.tradePayable);
  });

  it('pembelian dan pembayaran di luar periode memengaruhi laporan sesuai tanggal', async () => {
    const current = currentPeriod();
    const previous = previousMonthPeriod();
    const supplierId = await createSupplier();
    const purchase = await createPurchase(supplierId, {
      date: previous.to,
      amount: 10_000,
    });

    const currentBeforePayment = await financial('OWNER', current.from, current.to);
    expect(currentBeforePayment.balance.liabilities.tradePayable).toBeGreaterThanOrEqual(
      purchase.totalAmount,
    );

    await pay(purchase.id, 100_000, current.to);

    const currentAfterPayment = await financial('OWNER', current.from, current.to);
    expect(currentAfterPayment.balance.liabilities.tradePayable).toBe(
      currentBeforePayment.balance.liabilities.tradePayable - 100_000,
    );
    expect(currentAfterPayment.cashflow.operating.supplierPayments).toBe(
      currentBeforePayment.cashflow.operating.supplierPayments + 100_000,
    );

    const previousAfterPayment = await financial('OWNER', previous.from, previous.to);
    expect(previousAfterPayment.cashflow.operating.supplierPayments).toBe(0);
    expect(previousAfterPayment.balance.liabilities.tradePayable).toBeGreaterThanOrEqual(
      purchase.totalAmount,
    );
  });

  it('persediaan historis berbeda untuk tanggal sebelum dan sesudah pembelian', async () => {
    const beforeYesterday = await financial('OWNER', currentPeriod().from, dateString(new Date()), yesterday());
    const supplierId = await createSupplier();
    await createPurchase(supplierId, { amount: 10_000 });
    const afterYesterday = await financial('OWNER', currentPeriod().from, dateString(new Date()), yesterday());
    const afterToday = await financial('OWNER', currentPeriod().from, dateString(new Date()));

    expect(afterYesterday.balance.assets.current.inventory).toBe(
      beforeYesterday.balance.assets.current.inventory,
    );
    expect(afterToday.balance.assets.current.inventory).not.toBe(
      afterYesterday.balance.assets.current.inventory,
    );
    expect(afterToday.balance.assets.current.inventory).toBeGreaterThan(
      afterYesterday.balance.assets.current.inventory,
    );
  });

  it('tenant lain tidak dapat membaca pembelian tenant ini', async () => {
    const otherTenant = await prismaAdmin.tenant.findFirst({
      where: { slug: 'kopi-senja' },
      select: { id: true },
    });
    if (!otherTenant) {
      return;
    }

    const otherSupplier = await prismaAdmin.supplier.create({
      data: { tenantId: otherTenant.id, name: `E2E-TEST-FOREIGN-${Date.now()}`, contact: '' },
    });
    const foreign = await prismaAdmin.purchase.create({
      data: {
        tenantId: otherTenant.id,
        supplierId: otherSupplier.id,
        date: new Date(`${dateString(new Date())}T00:00:00.000Z`),
        reference: 'E2E-TEST-FOREIGN',
        totalAmount: 50_000,
      },
    });

    const response = await request('OWNER', { url: '/api/v1/purchases?limit=100' });
    const ids = (response.json().data.items as Array<{ id: string }>).map((item) => item.id);
    expect(ids).not.toContain(foreign.id);

    await prismaAdmin.purchase.delete({ where: { id: foreign.id } });
    await prismaAdmin.supplier.delete({ where: { id: otherSupplier.id } });
  });
});
