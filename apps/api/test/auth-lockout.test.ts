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

  function login(pin: string) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/auth/staff/login',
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
  });
});
