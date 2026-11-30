import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { hashPin } from '../src/lib/password';
import { prismaAdmin } from '../src/lib/prisma';
import { storeRefreshToken } from '../src/lib/refresh-tokens';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
type Role = 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN';
type StaffRow = { id: string; tenantId: string; storeId: string; name: string; role: Role; sessionVersion: number };

describe('aturan Google versus PIN dan pencabutan sesi', () => {
  let app: TestApp;
  let owner: StaffRow;
  const createdStaff: string[] = [];
  const identityIds: string[] = [];
  const periodIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    owner = await prismaAdmin.staff.findFirstOrThrow({
      where: { role: 'OWNER', isActive: true, tenant: { slug: 'kopisore' } },
    });
  });

  afterAll(async () => {
    await prismaAdmin.periodClose.deleteMany({ where: { id: { in: periodIds } } });
    await prismaAdmin.handoffCode.deleteMany({ where: { staffId: { in: createdStaff } } });
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { staffId: { in: createdStaff } } });
    await prismaAdmin.googleIdentity.deleteMany({ where: { id: { in: identityIds } } });
    await prismaAdmin.refreshToken.deleteMany({ where: { userId: { in: createdStaff } } });
    await prismaAdmin.auditLog.deleteMany({ where: { entityId: { in: createdStaff } } });
    await prismaAdmin.staff.deleteMany({ where: { id: { in: createdStaff } } });
    await app.close();
  });

  async function createStaff(role: Role, data: Record<string, unknown> = {}) {
    const staff = await prismaAdmin.staff.create({
      data: {
        tenantId: owner.tenantId,
        storeId: owner.storeId,
        name: `Aturan ${role} ${randomUUID().slice(0, 6)}`,
        role,
        pinHash: await hashPin('7395'),
        ...data,
      },
    });
    createdStaff.push(staff.id);
    return staff as StaffRow;
  }

  function bearer(staff: StaffRow) {
    const { id, tenantId, storeId, name, role, sessionVersion } = staff;
    return `Bearer ${app.jwt.sign({ sub: id, tenantId, storeId, name, role, sv: sessionVersion })}`;
  }

  function call(method: 'GET' | 'POST' | 'PATCH', url: string, authorization: string, payload?: object) {
    return app.inject({
      method,
      url,
      headers: { host: 'kopisore.localhost', authorization },
      remoteAddress: '10.95.0.1',
      ...(payload ? { payload } : {}),
    });
  }

  const me = (authorization: string) => call('GET', '/api/v1/auth/me', authorization);

  async function expectRevoked(target: StaffRow, oldToken: string, bystanderToken: string) {
    expect((await me(oldToken)).statusCode).toBe(401);
    expect((await me(bystanderToken)).statusCode).toBe(200);
    expect(await prismaAdmin.refreshToken.count({ where: { userId: target.id, revokedAt: null } })).toBe(0);
  }

  async function revocationFixture() {
    const target = await createStaff('MANAGER');
    const bystander = await createStaff('MANAGER');
    await storeRefreshToken({ type: 'STAFF', userId: target.id, days: 30 });
    const oldToken = bearer(target);
    expect((await me(oldToken)).statusCode).toBe(200);
    return { target, oldToken, bystanderToken: bearer(bystander) };
  }

  it('menolak JWT lama segera setelah staf dinonaktifkan', async () => {
    const { target, oldToken, bystanderToken } = await revocationFixture();
    const response = await call('PATCH', `/api/v1/staff/${target.id}/status`, bearer(owner), { isActive: false });
    expect(response.statusCode).toBe(200);
    await expectRevoked(target, oldToken, bystanderToken);
  });

  it('menolak JWT lama segera setelah peran berubah', async () => {
    const { target, oldToken, bystanderToken } = await revocationFixture();
    const response = await call('PATCH', `/api/v1/staff/${target.id}`, bearer(owner), { role: 'CASHIER' });
    expect(response.statusCode).toBe(200);
    await expectRevoked(target, oldToken, bystanderToken);
  });

  it('menolak JWT lama segera setelah PIN direset', async () => {
    const { target, oldToken, bystanderToken } = await revocationFixture();
    const response = await call('POST', `/api/v1/staff/${target.id}/pin`, bearer(owner), { pin: '8524' });
    expect(response.statusCode).toBe(200);
    await expectRevoked(target, oldToken, bystanderToken);
  });

  it('tetap menolak JWT lama setelah staf dinonaktifkan lalu diaktifkan lagi', async () => {
    const { target, oldToken, bystanderToken } = await revocationFixture();
    const url = `/api/v1/staff/${target.id}/status`;
    expect((await call('PATCH', url, bearer(owner), { isActive: false })).statusCode).toBe(200);
    expect((await call('PATCH', url, bearer(owner), { isActive: true })).statusCode).toBe(200);
    await expectRevoked(target, oldToken, bystanderToken);
    const fresh = (await prismaAdmin.staff.findUniqueOrThrow({ where: { id: target.id } })) as StaffRow;
    expect((await me(bearer(fresh))).statusCode).toBe(200);
  });

  it('tetap menolak JWT lama setelah peran diturunkan lalu dinaikkan lagi', async () => {
    const { target, oldToken, bystanderToken } = await revocationFixture();
    const url = `/api/v1/staff/${target.id}`;
    expect((await call('PATCH', url, bearer(owner), { role: 'CASHIER' })).statusCode).toBe(200);
    expect((await call('PATCH', url, bearer(owner), { role: 'MANAGER' })).statusCode).toBe(200);
    await expectRevoked(target, oldToken, bystanderToken);
    const fresh = (await prismaAdmin.staff.findUniqueOrThrow({ where: { id: target.id } })) as StaffRow;
    expect(fresh.role).toBe('MANAGER');
    expect((await me(bearer(fresh))).statusCode).toBe(200);
  });

  it('mempertahankan JWT saat perubahan nama tanpa perubahan peran atau status', async () => {
    const { target, oldToken } = await revocationFixture();
    const response = await call('PATCH', `/api/v1/staff/${target.id}`, bearer(owner), { name: 'Nama Baru Saja' });
    expect(response.statusCode).toBe(200);
    expect((await me(oldToken)).statusCode).toBe(200);
  });

  async function googleSession(staff: StaffRow) {
    const identity = await prismaAdmin.googleIdentity.create({
      data: { googleSub: `pin-rules-${staff.id}`, email: `pin-${staff.id}@example.com`, emailVerified: true, name: 'Pin' },
    });
    identityIds.push(identity.id);
    await prismaAdmin.staffGoogleIdentity.create({
      data: { tenantId: staff.tenantId, staffId: staff.id, identityId: identity.id },
    });
    const code = randomBytes(32).toString('base64url');
    await prismaAdmin.handoffCode.create({
      data: {
        codeHash: createHash('sha256').update(code).digest('hex'),
        identityId: identity.id,
        staffId: staff.id,
        tenantId: staff.tenantId,
        tenantSlug: 'kopisore',
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/handoff?code=${code}`,
      headers: { host: 'kopisore.localhost' },
    });
    expect(response.statusCode).toBe(302);
    const cookies = ([] as string[]).concat(response.headers['set-cookie'] ?? []);
    const session = cookies.find((cookie) => cookie.startsWith('tenant_session='))?.split(';')[0] ?? '';
    expect(session).not.toBe('');
    return session;
  }

  async function closedPeriod() {
    const yearMonth = `20${10 + Math.floor(Math.random() * 9)}-0${1 + Math.floor(Math.random() * 9)}`;
    await prismaAdmin.periodClose.deleteMany({ where: { tenantId: owner.tenantId, yearMonth } });
    const period = await prismaAdmin.periodClose.create({ data: { tenantId: owner.tenantId, yearMonth } });
    periodIds.push(period.id);
    return period;
  }

  function reopen(periodId: string, cookie: string, pin?: string) {
    return app.inject({
      method: 'POST',
      url: `/api/v1/period-closes/${periodId}/reopen`,
      headers: { host: 'kopisore.localhost', cookie },
      remoteAddress: '10.95.0.2',
      payload: { reason: 'Koreksi data', ...(pin ? { pin } : {}) },
    });
  }

  it('tidak melewati PIN pada buka ulang periode dengan sesi Google tanpa PIN', async () => {
    const googleOwner = await createStaff('OWNER');
    const cookie = await googleSession(googleOwner);
    const period = await closedPeriod();
    const response = await reopen(period.id, cookie);
    expect(response.statusCode).toBe(400);
    expect((await prismaAdmin.periodClose.findUniqueOrThrow({ where: { id: period.id } })).reopenedAt).toBeNull();
  });

  it('tidak melewati PIN pada buka ulang periode dengan sesi Google dan PIN salah', async () => {
    const googleOwner = await createStaff('OWNER');
    const cookie = await googleSession(googleOwner);
    const period = await closedPeriod();
    const response = await reopen(period.id, cookie, '1593');
    expect(response.statusCode).toBe(401);
    expect((await prismaAdmin.periodClose.findUniqueOrThrow({ where: { id: period.id } })).reopenedAt).toBeNull();
    expect((await prismaAdmin.staff.findUniqueOrThrow({ where: { id: googleOwner.id } })).failedPinAttempts).toBe(1);
  });

  it('membuka ulang periode dengan sesi Google dan PIN benar sebagai kontrol positif', async () => {
    const googleOwner = await createStaff('OWNER');
    const cookie = await googleSession(googleOwner);
    const period = await closedPeriod();
    const response = await reopen(period.id, cookie, '7395');
    expect(response.statusCode).toBe(200);
    expect((await prismaAdmin.periodClose.findUniqueOrThrow({ where: { id: period.id } })).reopenedAt).not.toBeNull();
  });

  it('tidak mereset lockout PIN saat login Google', async () => {
    const lockedUntil = new Date(Date.now() + 15 * 60_000);
    const manager = await createStaff('MANAGER', { failedPinAttempts: 5, lockedUntil });
    await googleSession(manager);
    const after = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: manager.id } });
    expect(after.failedPinAttempts).toBe(5);
    expect(after.lockedUntil?.getTime()).toBe(lockedUntil.getTime());
    const pinLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/staff/login',
      headers: { host: 'kopisore.localhost' },
      remoteAddress: '10.95.0.3',
      payload: { staffId: manager.id, pin: '7395' },
    });
    expect(pinLogin.statusCode).toBe(401);
  });
});
