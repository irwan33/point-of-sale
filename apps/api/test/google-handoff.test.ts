import { createHash, randomBytes } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { hashPin } from '../src/lib/password';
import { prismaAdmin } from '../src/lib/prisma';
import { FakeOidcProvider } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
type Owner = { id: string; tenantId: string };
let ipCounter = 0;
const PIN = '7395';

async function startFlow(app: TestApp) {
  const started = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/google/start?mode=LOGIN',
    headers: { host: 'localhost' },
    remoteAddress: `10.40.0.${++ipCounter}`,
  });
  expect(started.statusCode).toBe(302);
  const cookie = (started.headers['set-cookie'] as string).split(';')[0] ?? '';
  const authorization = new URL(started.headers.location ?? '');
  const redirect = await fetch(authorization, { redirect: 'manual' });
  const target = new URL(redirect.headers.get('location') ?? '');
  return { cookie, state: authorization.searchParams.get('state') ?? '', code: target.searchParams.get('code') ?? '' };
}

describe('handoff Google ke subdomain tenant', () => {
  let provider: FakeOidcProvider;
  let app: TestApp;
  let owner: Owner;
  let suspendedOwner: Owner;
  let identityId = '';
  let otherIdentityId = '';
  let foreignStaffId = '';
  let ownerPinHash = '';

  beforeAll(async () => {
    provider = await FakeOidcProvider.start({
      clientId: 'fake-client',
      clientSecret: 'fake-secret',
      allowedRedirectUris: ['http://localhost:3000/api/v1/auth/google/callback'],
    });
    process.env.GOOGLE_ISSUER = provider.issuer;
    process.env.GOOGLE_CLIENT_ID = 'fake-client';
    process.env.GOOGLE_CLIENT_SECRET = 'fake-secret';
    process.env.GOOGLE_REDIRECT_URI = 'http://localhost:3000/api/v1/auth/google/callback';
    resetEnvCache();
    app = await buildApp();
    const member = await prismaAdmin.staff.findFirst({
      where: { role: 'OWNER', isActive: true, tenant: { slug: 'kopisore' } },
      select: { id: true, tenantId: true },
    });
    if (!member) throw new Error('Seed OWNER handoff diperlukan.');
    owner = member;
    // PIN seed tidak diketahui tes: pasang PIN uji selama berkas ini, dipulihkan di afterAll.
    ownerPinHash = (await prismaAdmin.staff.findUniqueOrThrow({ where: { id: owner.id } })).pinHash;
    await prismaAdmin.staff.update({ where: { id: owner.id }, data: { pinHash: await hashPin(PIN) } });
    const suspendedTenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug: 'bakmi-aceng' } });
    const existingSuspended = await prismaAdmin.staff.findFirst({
      where: { role: 'OWNER', isActive: true, tenantId: suspendedTenant.id },
      select: { id: true, tenantId: true },
    });
    suspendedOwner =
      existingSuspended ??
      (await (async () => {
        const store = await prismaAdmin.store.create({
          data: { tenantId: suspendedTenant.id, name: 'Handoff Suspended Store', slug: 'handoff-suspended-store' },
        });
        const staff = await prismaAdmin.staff.create({
          data: {
            tenantId: suspendedTenant.id,
            storeId: store.id,
            name: 'Handoff Suspended Owner',
            role: 'OWNER',
            pinHash: await hashPin('7395'),
          },
          select: { id: true, tenantId: true },
        });
        return staff;
      })());
    provider.setClaims({ sub: 'handoff-sub', email: 'handoff@example.com' });
    const identity = await prismaAdmin.googleIdentity.create({
      data: { googleSub: 'handoff-sub', email: 'handoff@example.com', emailVerified: true, name: 'Handoff' },
    });
    const other = await prismaAdmin.googleIdentity.create({
      data: { googleSub: 'handoff-other', email: 'handoff-other@example.com', emailVerified: true, name: 'Other' },
    });
    identityId = identity.id;
    otherIdentityId = other.id;
    await prismaAdmin.staffGoogleIdentity.createMany({
      data: [
        { tenantId: owner.tenantId, staffId: owner.id, identityId },
        { tenantId: suspendedOwner.tenantId, staffId: suspendedOwner.id, identityId },
      ],
    });
    const foreignTenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug: 'dapur-mama' } });
    const foreignStore = await prismaAdmin.store.create({
      data: { tenantId: foreignTenant.id, name: 'Handoff Foreign Store', slug: 'handoff-foreign-store' },
    });
    const foreignStaff = await prismaAdmin.staff.create({
      data: {
        tenantId: foreignTenant.id,
        storeId: foreignStore.id,
        name: 'Handoff Foreign Owner',
        role: 'OWNER',
        pinHash: await hashPin('7395'),
      },
      select: { id: true },
    });
    foreignStaffId = foreignStaff.id;
  });

  beforeEach(async () => {
    await prismaAdmin.handoffCode.deleteMany({ where: { identityId: { in: [identityId, otherIdentityId] } } });
    const fixtures = await prismaAdmin.staff.findMany({
      where: { name: { startsWith: 'Handoff Fixture' } },
      select: { id: true },
    });
    const staffIds = fixtures.map((staff) => staff.id);
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { staffId: { in: staffIds } } });
    await prismaAdmin.refreshToken.deleteMany({ where: { userId: { in: staffIds } } });
    await prismaAdmin.staff.deleteMany({ where: { id: { in: staffIds } } });
  });

  afterAll(async () => {
    await prismaAdmin.staff.update({ where: { id: owner.id }, data: { pinHash: ownerPinHash, failedPinAttempts: 0, lockedUntil: null } });
    await prismaAdmin.handoffCode.deleteMany({ where: { identityId: { in: [identityId, otherIdentityId] } } });
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { identityId: { in: [identityId, otherIdentityId] } } });
    await prismaAdmin.googleIdentity.deleteMany({ where: { id: { in: [identityId, otherIdentityId] } } });
    const suspendedStaff = await prismaAdmin.staff.findMany({
      where: { name: 'Handoff Suspended Owner' },
      select: { id: true },
    });
    const suspendedStaffIds = suspendedStaff.map((staff) => staff.id);
    await prismaAdmin.refreshToken.deleteMany({ where: { userId: { in: suspendedStaffIds } } });
    await prismaAdmin.staff.deleteMany({ where: { id: { in: suspendedStaffIds } } });
    await prismaAdmin.store.deleteMany({ where: { name: 'Handoff Suspended Store' } });
    const foreignStaff = await prismaAdmin.staff.findMany({
      where: { name: 'Handoff Foreign Owner' },
      select: { id: true },
    });
    const foreignStaffIds = foreignStaff.map((staff) => staff.id);
    await prismaAdmin.refreshToken.deleteMany({ where: { userId: { in: foreignStaffIds } } });
    await prismaAdmin.staff.deleteMany({ where: { id: { in: foreignStaffIds } } });
    await prismaAdmin.store.deleteMany({ where: { name: 'Handoff Foreign Store' } });
    await app.close();
    await provider.stop();
  });

  /** Callback Google -> cookie pemilih -> pilih usaha + peran + PIN -> URL handoff. */
  async function issueHandoff() {
    const flow = await startFlow(app);
    const callback = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?code=${encodeURIComponent(flow.code)}&state=${encodeURIComponent(flow.state)}`,
      headers: { host: 'localhost', cookie: flow.cookie },
    });
    expect(callback.statusCode).toBe(200);
    expect(callback.json().data.status).toBe('PIN_REQUIRED');
    const picker = ([] as string[])
      .concat(callback.headers['set-cookie'] ?? [])
      .find((cookie) => cookie.startsWith('tenant_picker='))!
      .split(';')[0]!;
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/google/select-tenant',
      headers: { host: 'localhost', cookie: picker },
      payload: { tenant: 'kopisore', staffId: owner.id, pin: PIN },
    });
    expect(response.statusCode).toBe(200);
    const url = new URL(response.json().data.redirectUrl);
    const code = url.searchParams.get('code') ?? '';
    const row = await prismaAdmin.handoffCode.findUniqueOrThrow({
      where: { codeHash: createHash('sha256').update(code).digest('hex') },
    });
    return { response, url, code, row };
  }

  function exchange(code: string, host = 'kopisore.localhost') {
    return app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/handoff?code=${encodeURIComponent(code)}`,
      headers: { host },
    });
  }

  async function createManualHandoff(input: {
    staffId?: string;
    tenantId?: string;
    tenantSlug?: string;
    identityId?: string;
    expiresAt?: Date;
    purpose?: string;
  } = {}) {
    const code = randomBytes(32).toString('base64url');
    const createdAt = new Date();
    const row = await prismaAdmin.handoffCode.create({
      data: {
        codeHash: createHash('sha256').update(code).digest('hex'),
        identityId: input.identityId ?? identityId,
        staffId: input.staffId ?? owner.id,
        tenantId: input.tenantId ?? owner.tenantId,
        tenantSlug: input.tenantSlug ?? 'kopisore',
        purpose: input.purpose,
        createdAt,
        expiresAt: input.expiresAt ?? new Date(createdAt.getTime() + 60_000),
      },
    });
    return { code, row };
  }

  it('select-tenant membalas URL handoff ke subdomain tenant dengan header anti-bocor', async () => {
    const { response, url } = await issueHandoff();
    expect(url.hostname).toBe('kopisore.localhost');
    expect(url.pathname).toBe('/api/v1/auth/google/handoff');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
  });

  it('menyimpan hanya hash kode handoff dengan entropi minimal 128-bit', async () => {
    const { code, row } = await issueHandoff();
    expect(Buffer.from(code, 'base64url')).toHaveLength(32);
    expect(row.codeHash).toBe(createHash('sha256').update(code).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(code);
  });

  it('menerbitkan handoff dengan TTL tepat 60 detik', async () => {
    const { row } = await issueHandoff();
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(60_000);
  });

  it('menukar kode pada host tenant menjadi cookie host-only dan redirect URL bersih', async () => {
    const { code } = await issueHandoff();
    const response = await exchange(code);
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe('/app/home');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.body).not.toContain(code);
    const cookies = ([] as string[]).concat(response.headers['set-cookie'] ?? []).join(';');
    expect(cookies).toContain('tenant_session');
    expect(cookies).not.toContain('Domain=');
  });

  it('menolak kode handoff dua kali tanpa menerbitkan sesi kedua', async () => {
    const { code } = await issueHandoff();
    expect((await exchange(code)).statusCode).toBe(302);
    const replay = await exchange(code);
    expect(replay.statusCode).toBe(400);
    expect(replay.headers['set-cookie']).toBeUndefined();
  });

  it('hanya mengizinkan satu dari dua penukaran handoff bersamaan', async () => {
    const { code } = await issueHandoff();
    const responses = await Promise.all([exchange(code), exchange(code)]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([302, 400]);
    expect(responses.filter((response) => response.headers['set-cookie']).length).toBe(1);
  });

  it('menolak kode ganti usaha (TENANT_SWITCH) di endpoint handoff tanpa sesi', async () => {
    const { code, row } = await createManualHandoff({ purpose: 'TENANT_SWITCH' });
    const response = await exchange(code);
    expect(response.statusCode).toBe(400);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect((await prismaAdmin.handoffCode.findUniqueOrThrow({ where: { id: row.id } })).usedAt).toBeNull();
  });

  it('menolak kode handoff kedaluwarsa tanpa sesi', async () => {
    const { code } = await createManualHandoff({ expiresAt: new Date(Date.now() - 1_000) });
    const response = await exchange(code);
    expect(response.statusCode).toBe(400);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('menolak kode valid yang dikirim ke tenant lain tanpa sesi', async () => {
    const { code, row } = await createManualHandoff();
    const response = await exchange(code, 'dapur-mama.localhost');
    expect(response.statusCode).toBe(400);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect((await prismaAdmin.handoffCode.findUniqueOrThrow({ where: { id: row.id } })).usedAt).toBeNull();
  });

  it('menolak handoff yang staffId tidak terikat pada tenant tujuan', async () => {
    const { code } = await createManualHandoff({ staffId: foreignStaffId });
    const response = await exchange(code);
    expect(response.statusCode).toBe(400);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('menolak handoff setelah tautan identitas staf tidak cocok', async () => {
    const { code } = await createManualHandoff({ identityId: otherIdentityId });
    const response = await exchange(code);
    expect(response.statusCode).toBe(400);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('menolak handoff setelah staf diturunkan menjadi CASHIER', async () => {
    const staff = await prismaAdmin.staff.create({
      data: {
        tenantId: owner.tenantId,
        storeId: (await prismaAdmin.staff.findUniqueOrThrow({ where: { id: owner.id } })).storeId,
        name: 'Handoff Fixture Manager',
        role: 'MANAGER',
        pinHash: await hashPin('7395'),
      },
    });
    await prismaAdmin.staffGoogleIdentity.create({
      data: { tenantId: owner.tenantId, staffId: staff.id, identityId },
    });
    const { code } = await createManualHandoff({ staffId: staff.id });
    await prismaAdmin.staff.update({ where: { id: staff.id }, data: { role: 'CASHIER' } });
    const response = await exchange(code);
    expect(response.statusCode).toBe(400);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('menolak kode valid ketika tenant berstatus SUSPENDED', async () => {
    const { code } = await createManualHandoff({
      staffId: suspendedOwner.id,
      tenantId: suspendedOwner.tenantId,
      tenantSlug: 'bakmi-aceng',
    });
    const response = await exchange(code, 'bakmi-aceng.localhost');
    expect(response.statusCode).toBe(403);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  async function expectHandoffUntouched(
    response: Awaited<ReturnType<typeof exchange>>,
    rowId: string,
  ) {
    expect(response.statusCode).toBeGreaterThanOrEqual(400);
    expect(response.statusCode).toBeLessThan(500);
    expect(response.headers.location).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
    expect((await prismaAdmin.handoffCode.findUniqueOrThrow({ where: { id: rowId } })).usedAt).toBeNull();
  }

  it.each([
    'evil.com',
    'kopisore.evil.com',
    'kopisore.localhost.evil.com',
    'user@evil.com',
    'KOPISORE.EVIL.COM',
    'kopisore.localhost.',
    'evil.com.',
  ])('menolak handoff pada Host %s tanpa sesi dan tanpa redirect', async (host) => {
    const { code, row } = await createManualHandoff();
    await expectHandoffUntouched(await exchange(code, host), row.id);
  });

  it.each([
    'evil.com',
    'https://evil.com',
    'https://tenant.evil.com',
    '//evil.com',
    'https://user@evil.com',
    'HTTPS://EVIL.COM',
    'https://kopisore.localhost./app',
    'javascript:alert(1)',
  ])('menolak tujuan %s pada endpoint handoff tanpa sesi dan tanpa redirect', async (destination) => {
    for (const param of ['return_url', 'redirect_uri', 'next']) {
      const { code, row } = await createManualHandoff();
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/auth/google/handoff?code=${encodeURIComponent(code)}&${param}=${encodeURIComponent(destination)}`,
        headers: { host: 'kopisore.localhost' },
      });
      await expectHandoffUntouched(response, row.id);
    }
  });
});
