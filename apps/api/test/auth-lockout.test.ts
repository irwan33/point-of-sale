import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { hashPin } from '../src/lib/password';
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

describe.runIf(dbAvailable)('lockout PIN', () => {
  let app: TestApp;
  let staffId = '';

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    const store = await prismaAdmin.store.findFirstOrThrow({
      where: { tenantId: KOPISORE },
      select: { id: true },
    });
    const staff = await prismaAdmin.staff.create({
      data: {
        tenantId: KOPISORE,
        storeId: store.id,
        name: `E2E-LOCK-${Date.now()}`,
        role: 'CASHIER',
        pinHash: await hashPin('1111'),
        isActive: true,
        mustChangePin: false,
        pinUpdatedAt: new Date(),
      },
      select: { id: true },
    });
    staffId = staff.id;
  });

  afterAll(async () => {
    if (staffId) {
      await prismaAdmin.staff.deleteMany({ where: { id: staffId } });
    }
    await app.close();
  });

  function login(pin: string, ip = '127.0.0.1') {
    return app.inject({
      method: 'POST',
      url: '/api/v1/auth/staff/login',
      remoteAddress: ip,
      headers: { host: 'kopisore.localhost' },
      payload: { staffId, pin },
    });
  }

  it('mengunci setelah 5 percobaan salah dan menolak PIN benar saat terkunci', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await login('9999')).statusCode).toBe(401);
    }

    const locked = await login('1111');
    expect(locked.statusCode).toBe(401);
    expect(locked.json().error.message).toContain('terkunci');

    const staff = await prismaAdmin.staff.findUniqueOrThrow({
      where: { id: staffId },
      select: { failedPinAttempts: true, lockedUntil: true },
    });
    expect(staff.failedPinAttempts).toBe(5);
    expect(staff.lockedUntil).not.toBeNull();
    expect(staff.lockedUntil!.getTime()).toBeGreaterThan(Date.now());

    const audit = await prismaAdmin.auditLog.findFirst({
      where: {
        tenantId: KOPISORE,
        entityType: 'staff',
        entityId: staffId,
        action: { contains: 'dikunci' },
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.metadata).toMatchObject({ lockMinutes: 15, source: 'LOGIN' });
  });

  it('lockout berlipat menjadi 1 jam lalu 24 jam', async () => {
    const cases = [
      { failed: 4, minutes: 15 },
      { failed: 9, minutes: 60 },
      { failed: 14, minutes: 1440 },
    ];

    for (const [index, testCase] of cases.entries()) {
      await prismaAdmin.staff.update({
        where: { id: staffId },
        data: { failedPinAttempts: testCase.failed, lockedUntil: null },
      });
      const before = Date.now();
      expect((await login('9999', `10.0.0.${index + 1}`)).statusCode).toBe(401);
      const staff = await prismaAdmin.staff.findUniqueOrThrow({
        where: { id: staffId },
        select: { lockedUntil: true },
      });
      const minutes = Math.round((staff.lockedUntil!.getTime() - before) / 60_000);
      expect(minutes).toBeGreaterThanOrEqual(testCase.minutes - 1);
      expect(minutes).toBeLessThanOrEqual(testCase.minutes + 1);
    }
  });

  it('membatasi percobaan gagal per IP', async () => {
    const ip = '10.9.9.9';
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await prismaAdmin.staff.update({
        where: { id: staffId },
        data: { lockedUntil: null },
      });
      expect((await login('9999', ip)).statusCode).toBe(401);
    }
    const limited = await login('1111', ip);
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error.message).toContain('alamat ini');
  });
});
