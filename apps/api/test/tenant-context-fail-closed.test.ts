import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
type Snapshot = Record<string, unknown>;

const TENANT_ERRORS = [
  'Handoff harus melalui subdomain tenant.',
  'Login staf harus melalui subdomain tenant.',
  'Akses publik harus melalui subdomain tenant.',
  'Toko untuk tenant ini belum tersedia.',
];

describe('konteks tenant gagal-tertutup', () => {
  let app: TestApp;
  let ownerId = '';
  let tenantId = '';
  let tableToken = '';
  let productId = '';
  let orderNo = '';
  let handoffId = '';
  let handoffCode = '';
  let identityId = '';
  let fixtureStartedAt = new Date();

  beforeAll(async () => {
    fixtureStartedAt = new Date();
    app = await buildApp();
    await app.ready();
    const owner = await prismaAdmin.staff.findFirstOrThrow({
      where: { role: 'OWNER', isActive: true, tenant: { slug: 'kopisore' } },
    });
    ownerId = owner.id;
    tenantId = owner.tenantId;
    tableToken = (
      await prismaAdmin.tableToken.findFirstOrThrow({
        where: { revokedAt: null, table: { tenantId, isActive: true } },
      })
    ).token;
    // Produk yang bisa dipesan lewat QR meja: terbit di kanal QR dan (tanpa pelacakan stok atau punya resep).
    productId = (
      await prismaAdmin.product.findFirstOrThrow({
        where: {
          tenantId,
          isActive: true,
          channels: { some: { channel: 'QR', isPublished: true } },
          OR: [{ isTracked: false }, { recipeItems: { some: {} } }],
        },
        orderBy: { name: 'asc' },
      })
    ).id;
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/public/orders',
      headers: { host: 'kopisore.localhost' },
      remoteAddress: '10.80.0.2',
      payload: {
        idempotencyKey: `fail-closed-${randomUUID().slice(0, 8)}`,
        channel: 'TABLE_QR',
        tableToken,
        lines: [{ productId, quantity: 1 }],
      },
    });
    expect(created.statusCode, created.body).toBeLessThan(300);
    orderNo = created.json().data.order.orderNo as string;
    expect(orderNo).toMatch(/^\S{3,32}$/);
    identityId = (
      await prismaAdmin.accountIdentity.create({
        data: {
          email: 'fail-closed@example.com',
          emailVerified: true,
          name: 'Fail Closed',
        },
      })
    ).id;
    await prismaAdmin.staffIdentity.create({ data: { tenantId, staffId: ownerId, identityId } });
    handoffCode = randomBytes(32).toString('base64url');
    handoffId = (
      await prismaAdmin.handoffCode.create({
        data: {
          codeHash: createHash('sha256').update(handoffCode).digest('hex'),
          identityId,
          staffId: ownerId,
          tenantId,
          tenantSlug: 'kopisore',
          expiresAt: new Date(Date.now() + 60_000),
        },
      })
    ).id;
  });

  afterAll(async () => {
    if (orderNo) await prismaAdmin.order.deleteMany({ where: { tenantId, orderNo } });
    await prismaAdmin.tableSession.deleteMany({ where: { tenantId, createdAt: { gte: fixtureStartedAt } } });
    if (!identityId) return app.close();
    await prismaAdmin.handoffCode.deleteMany({ where: { identityId } });
    await prismaAdmin.staffIdentity.deleteMany({ where: { identityId } });
    await prismaAdmin.accountIdentity.deleteMany({ where: { id: identityId } });
    await app.close();
  });

  async function snapshot(): Promise<Snapshot> {
    const [orders, sessions, requests, refreshTokens, owner, handoff, events] = await Promise.all([
      prismaAdmin.order.count({ where: { tenantId } }),
      prismaAdmin.tableSession.count({ where: { tenantId } }),
      prismaAdmin.serviceRequest.count({ where: { tenantId } }),
      prismaAdmin.refreshToken.count({ where: { userId: ownerId } }),
      prismaAdmin.staff.findUniqueOrThrow({
        where: { id: ownerId },
        select: { failedPinAttempts: true, lockedUntil: true },
      }),
      prismaAdmin.handoffCode.findUniqueOrThrow({ where: { id: handoffId }, select: { usedAt: true } }),
      prismaAdmin.order.findFirstOrThrow({
        where: { tenantId, orderNo },
        select: { status: true, paymentStatus: true },
      }),
    ]);
    return { orders, sessions, requests, refreshTokens, owner, handoff, events };
  }

  const routes = (): Array<{ name: string; method: 'GET' | 'POST'; url: string; payload?: object }> => [
    { name: 'handoff', method: 'GET', url: `/api/v1/auth/handoff?code=${handoffCode}` },
    { name: 'login PIN staf', method: 'POST', url: '/api/v1/auth/staff/login', payload: { staffId: ownerId, pin: '0000' } },
    { name: 'daftar staf publik', method: 'GET', url: '/api/v1/public/staff' },
    { name: 'profil toko', method: 'GET', url: '/api/v1/public/store' },
    { name: 'konteks meja', method: 'GET', url: `/api/v1/public/table-context/${tableToken}` },
    { name: 'menu', method: 'GET', url: `/api/v1/public/menu?token=${tableToken}` },
    { name: 'sesi meja', method: 'POST', url: '/api/v1/public/sessions', payload: { tableToken } },
    {
      name: 'buat pesanan',
      method: 'POST',
      url: '/api/v1/public/orders',
      payload: {
        idempotencyKey: `fail-closed-${randomUUID().slice(0, 8)}`,
        channel: 'TABLE_QR',
        tableToken,
        lines: [{ productId, quantity: 1 }],
      },
    },
    { name: 'daftar pesanan', method: 'GET', url: `/api/v1/public/orders?token=${tableToken}` },
    { name: 'detail pesanan', method: 'GET', url: `/api/v1/public/orders/${orderNo}?token=${tableToken}` },
    { name: 'batal pesanan', method: 'POST', url: `/api/v1/public/orders/${orderNo}/cancel?token=${tableToken}` },
    {
      name: 'bayar pesanan',
      method: 'POST',
      url: `/api/v1/public/orders/${orderNo}/pay?token=${tableToken}`,
      payload: { method: 'QRIS' },
    },
    {
      name: 'panggil pelayan',
      method: 'POST',
      url: '/api/v1/public/service-requests',
      payload: { tableToken, type: 'WAITER' },
    },
  ];

  it.each(['localhost', 'localhost:3000'])('menolak semua rute bertenant pada host %s tanpa efek samping', async (host) => {
    for (const route of routes()) {
      const before = await snapshot();
      const response = await app.inject({
        method: route.method,
        url: route.url,
        headers: { host },
        remoteAddress: '10.80.0.1',
        ...(route.payload ? { payload: route.payload } : {}),
      });
      expect(response.statusCode, route.name).toBeGreaterThanOrEqual(400);
      expect(response.statusCode, route.name).toBeLessThan(500);
      expect(TENANT_ERRORS, route.name).toContain(response.json().error.message);
      expect(response.headers['set-cookie'], route.name).toBeUndefined();
      expect(response.headers.location, route.name).toBeUndefined();
      expect(await snapshot(), route.name).toEqual(before);
    }
  });
});
