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

describe.runIf(dbAvailable)('tutup periode dengan pesanan pending', () => {
  let app: TestApp;
  let token = '';
  let orderId = '';
  const orderNo = `E2E-PENDING-${Date.now()}`;
  const now = new Date();
  const yearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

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
    const store = await prismaAdmin.store.findFirstOrThrow({
      where: { tenantId: KOPISORE },
      select: { id: true },
    });
    const order = await prismaAdmin.order.create({
      data: {
        tenantId: KOPISORE,
        storeId: store.id,
        orderNo,
        idempotencyKey: `IDEM-${orderNo}`,
        channel: 'POS',
        type: 'TAKEAWAY',
        subtotal: 10_000,
        total: 10_000,
        status: 'PENDING_CONFIRMATION',
        paymentStatus: 'UNPAID',
      },
      select: { id: true },
    });
    orderId = order.id;
  });

  afterAll(async () => {
    await prismaAdmin.periodClose.deleteMany({ where: { tenantId: KOPISORE, yearMonth } });
    if (orderId) await prismaAdmin.order.deleteMany({ where: { id: orderId } });
    await app.close();
  });

  function close(payload: Record<string, unknown>) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/period-closes',
      headers: { host: 'kopisore.localhost', authorization: `Bearer ${token}` },
      payload: { yearMonth, note: 'E2E-PENDING', skipCashCountReason: 'E2E-CASH', ...payload },
    });
  }

  it('menolak tanpa alasan dan menampilkan nomor pesanan', async () => {
    const response = await close({});
    expect(response.statusCode).toBe(400);
    expect(response.json().error.message).toContain(orderNo);
    expect(response.json().error.details.pendingOrderNos).toContain(orderNo);
  });

  it('OWNER dapat melewati dengan alasan yang tercatat di audit log', async () => {
    const response = await close({ skipPendingOrdersReason: 'E2E-PENDING sengaja dilewati' });
    expect(response.statusCode).toBe(200);

    const audit = await prismaAdmin.auditLog.findFirst({
      where: {
        tenantId: KOPISORE,
        entityType: 'period_close',
        action: { contains: 'Menutup periode' },
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.metadata).toMatchObject({
      skippedPendingOrdersReason: 'E2E-PENDING sengaja dilewati',
      pendingOrderNos: [orderNo],
    });
  });
});
