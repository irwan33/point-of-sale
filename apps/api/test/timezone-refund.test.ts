import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';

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

describe.runIf(dbAvailable).sequential('zona waktu dan refund terlambat', () => {
  let app: TestApp;
  let token = '';
  let storeId = '';
  const createdOrders: string[] = [];
  const periodYearMonth = '2026-06';
  let closeId = '';

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    const owner = await prismaAdmin.staff.findFirstOrThrow({
      where: { tenantId: KOPISORE, role: 'OWNER', isActive: true },
      select: { id: true, tenantId: true, storeId: true, name: true, role: true },
    });
    storeId = owner.storeId;
    token = app.jwt.sign({ sv: 1,
      sub: owner.id,
      tenantId: owner.tenantId,
      storeId: owner.storeId,
      name: owner.name,
      role: owner.role,
    });

    const close = await prismaAdmin.periodClose.create({
      data: {
        tenantId: KOPISORE,
        yearMonth: periodYearMonth,
        closedById: owner.id,
        note: 'E2E-TZ closed June',
      },
      select: { id: true },
    });
    closeId = close.id;
  });

  afterAll(async () => {
    if (createdOrders.length > 0) {
      await prismaAdmin.order.deleteMany({ where: { id: { in: createdOrders } } });
    }
    await prismaAdmin.periodClose.deleteMany({ where: { id: closeId } });
    await app.close();
  });

  async function createOrder(input: {
    orderNo: string;
    createdAt: Date;
    paymentStatus: 'PAID' | 'UNPAID';
    paymentCreatedAt?: Date;
    total?: number;
  }): Promise<string> {
    const total = input.total ?? 15_000;
    const order = await prismaAdmin.order.create({
      data: {
        tenantId: KOPISORE,
        storeId,
        orderNo: input.orderNo,
        idempotencyKey: `IDEM-${input.orderNo}`,
        channel: 'POS',
        type: 'TAKEAWAY',
        subtotal: total,
        total,
        hppAmount: 0,
        status: 'CONFIRMED',
        paymentStatus: input.paymentStatus,
        confirmedAt: input.createdAt,
        createdAt: input.createdAt,
        items: {
          create: {
            tenantId: KOPISORE,
            nameSnapshot: 'E2E TZ Item',
            unitPrice: total,
            quantity: 1,
            lineTotal: total,
          },
        },
      },
      select: { id: true },
    });
    createdOrders.push(order.id);

    if (input.paymentStatus === 'PAID') {
      const paidAt = input.paymentCreatedAt ?? input.createdAt;
      await prismaAdmin.payment.create({
        data: {
          tenantId: KOPISORE,
          orderId: order.id,
          method: 'CASH',
          amount: total,
          status: 'PAID',
          paidAt,
          createdAt: paidAt,
        },
      });
    }

    return order.id;
  }

  function request(options: { method?: 'GET' | 'POST' | 'PATCH'; url: string; payload?: unknown }) {
    return app.inject({
      method: options.method ?? 'GET',
      url: options.url,
      headers: { host: 'kopisore.localhost', authorization: `Bearer ${token}` },
      ...(options.payload ? { payload: options.payload as object } : {}),
    });
  }

  async function revenueForMonth(from: string, to: string): Promise<number> {
    const response = await request({
      url: `/api/v1/reports/financial?from=${from}&to=${to}&asOf=${to}`,
    });
    expect(response.statusCode).toBe(200);
    return response.json().data.income.revenue.total as number;
  }

  it('transaksi 23:59 WIB masuk Juni dan 00:01 WIB masuk Juli', async () => {
    await createOrder({
      orderNo: `E2E-TZ-JUN-${Date.now()}`,
      createdAt: new Date('2026-06-30T16:59:00.000Z'),
      paymentStatus: 'PAID',
    });
    await createOrder({
      orderNo: `E2E-TZ-JUL-${Date.now()}`,
      createdAt: new Date('2026-06-30T17:01:00.000Z'),
      paymentStatus: 'PAID',
    });

    await expect(revenueForMonth('2026-06-01', '2026-06-30')).resolves.toBe(15_000);
    await expect(revenueForMonth('2026-07-01', '2026-07-31')).resolves.toBe(15_000);
  });

  it('guard periode tertutup memakai tanggal lokal pesanan', async () => {
    const juneOrder = await prismaAdmin.order.findFirstOrThrow({
      where: { orderNo: { startsWith: 'E2E-TZ-JUN-' } },
      select: { orderNo: true },
    });
    const julyOrder = await prismaAdmin.order.findFirstOrThrow({
      where: { orderNo: { startsWith: 'E2E-TZ-JUL-' } },
      select: { orderNo: true },
    });

    const blocked = await request({
      method: 'PATCH',
      url: `/api/v1/orders/${juneOrder.orderNo}/status`,
      payload: { status: 'PREPARING', note: '' },
    });
    expect(blocked.statusCode).toBe(409);

    const allowed = await request({
      method: 'PATCH',
      url: `/api/v1/orders/${julyOrder.orderNo}/status`,
      payload: { status: 'PREPARING', note: '' },
    });
    expect(allowed.statusCode).toBe(200);
  });

  it('pembayaran dan refund terlambat memakai tanggal tindakan', async () => {
    const unpaid = await createOrder({
      orderNo: `E2E-TZ-LATE-PAY-${Date.now()}`,
      createdAt: new Date('2026-06-29T10:00:00.000Z'),
      paymentStatus: 'UNPAID',
    });
    const paid = await createOrder({
      orderNo: `E2E-TZ-LATE-REFUND-${Date.now()}`,
      createdAt: new Date('2026-06-29T11:00:00.000Z'),
      paymentStatus: 'PAID',
    });
    const unpaidOrder = await prismaAdmin.order.findUniqueOrThrow({
      where: { id: unpaid },
      select: { orderNo: true },
    });
    const paidOrder = await prismaAdmin.order.findUniqueOrThrow({
      where: { id: paid },
      select: { orderNo: true },
    });

    const payment = await request({
      method: 'POST',
      url: `/api/v1/orders/${unpaidOrder.orderNo}/payments`,
      payload: { method: 'CASH' },
    });
    expect(payment.statusCode).toBe(200);

    const refund = await request({
      method: 'POST',
      url: `/api/v1/orders/${paidOrder.orderNo}/refund`,
      payload: { reason: 'E2E-TZ late refund' },
    });
    expect(refund.statusCode).toBe(200);

    const latePayment = await prismaAdmin.payment.findFirstOrThrow({
      where: { orderId: unpaid, status: 'PAID' },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    expect(latePayment.createdAt.getTime()).toBeGreaterThan(
      new Date('2026-07-01T00:00:00.000Z').getTime(),
    );

    const refundPayment = await prismaAdmin.payment.findFirstOrThrow({
      where: { orderId: paid, status: 'REFUNDED' },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, reference: true },
    });
    expect(refundPayment.createdAt.getTime()).toBeGreaterThan(
      new Date('2026-07-01T00:00:00.000Z').getTime(),
    );
    expect(refundPayment.reference).toContain(paidOrder.orderNo);

    const now = new Date();
    const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const report = await request({
      url: `/api/v1/reports/financial?from=${monthStart}&to=${today}&asOf=${today}`,
    });
    expect(report.statusCode).toBe(200);
    expect(report.json().data.income.revenue.refundPriorPeriod).toBe(15_000);
    expect(report.json().data.income.revenue.total).toBe(15_000);
    expect(report.json().data.meta.notes.join(' ')).toContain('tanggal tindakan');
    await expect(revenueForMonth('2026-06-01', '2026-06-30')).resolves.toBe(30_000);
  });
});
