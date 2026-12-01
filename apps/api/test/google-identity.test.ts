import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { hashPin } from '../src/lib/password';
import { prismaAdmin } from '../src/lib/prisma';
import { FakeOidcProvider } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
type Owner = { id: string; tenantId: string; storeId: string };
let ipCounter = 0;

async function startFlow(app: TestApp, mode: 'LOGIN' | 'REGISTER', tenant?: string) {
  const started = await app.inject({
    method: 'GET',
    url: `/api/v1/auth/google/start?mode=${mode}${tenant ? `&tenant=${encodeURIComponent(tenant)}` : ''}`,
    headers: { host: 'localhost' },
    remoteAddress: `10.30.0.${++ipCounter}`,
  });
  expect(started.statusCode).toBe(302);
  const cookie = (started.headers['set-cookie'] as string).split(';')[0] ?? '';
  const authorization = new URL(started.headers.location ?? '');
  const redirect = await fetch(authorization, { redirect: 'manual' });
  const target = new URL(redirect.headers.get('location') ?? '');
  return {
    cookie,
    state: authorization.searchParams.get('state') ?? '',
    code: target.searchParams.get('code') ?? '',
  };
}

describe('identitas Google dan pemilih tenant', () => {
  let provider: FakeOidcProvider;
  let app: TestApp;
  let owner: Owner;

  async function cleanFixtures() {
    const identities = await prismaAdmin.googleIdentity.findMany({
      where: { googleSub: { startsWith: 'identity-' } },
      select: { id: true },
    });
    const identityIds = identities.map((identity) => identity.id);
    await prismaAdmin.handoffCode.deleteMany({ where: { identityId: { in: identityIds } } });
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { identityId: { in: identityIds } } });
    await prismaAdmin.registrationDraft.deleteMany({ where: { googleSub: { startsWith: 'identity-' } } });
    await prismaAdmin.googleIdentity.deleteMany({ where: { id: { in: identityIds } } });
    await prismaAdmin.staff.deleteMany({ where: { name: { startsWith: 'Identity Fixture' } } });
    await prismaAdmin.tenant.deleteMany({ where: { slug: { startsWith: 'identity-' } } });
  }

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
      select: { id: true, tenantId: true, storeId: true },
    });
    if (!member) throw new Error('Seed OWNER diperlukan.');
    owner = member;
  });

  beforeEach(async () => {
    provider.setTokenOverrides({});
    await cleanFixtures();
  });

  afterAll(async () => {
    await cleanFixtures();
    await app.close();
    await provider.stop();
  });

  async function callback(flow: Awaited<ReturnType<typeof startFlow>>, maliciousRedirect?: string) {
    const suffix = maliciousRedirect ? `&return_url=${encodeURIComponent(maliciousRedirect)}` : '';
    return app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?code=${encodeURIComponent(flow.code)}&state=${encodeURIComponent(flow.state)}${suffix}`,
      headers: { host: 'localhost', cookie: flow.cookie },
    });
  }

  async function createIdentity(sub: string) {
    provider.setClaims({ sub, email: `${sub}@example.com` });
    return prismaAdmin.googleIdentity.create({
      data: { googleSub: sub, email: `${sub}@example.com`, emailVerified: true, name: sub },
    });
  }

  async function createSecondTenant(status: 'TRIAL' | 'SUSPENDED' = 'TRIAL') {
    const slug = `identity-${randomUUID().slice(0, 8)}`;
    const tenant = await prismaAdmin.tenant.create({
      data: { name: 'Identity Fixture Tenant', slug, ownerName: 'Owner', status },
    });
    const store = await prismaAdmin.store.create({
      data: { tenantId: tenant.id, name: 'Identity Fixture Store', slug },
    });
    const staff = await prismaAdmin.staff.create({
      data: {
        tenantId: tenant.id,
        storeId: store.id,
        name: 'Identity Fixture Owner',
        role: 'OWNER',
        pinHash: await hashPin('7395'),
      },
    });
    return { tenant, store, staff };
  }

  it('mengembalikan REGISTRATION untuk identitas baru tanpa sesi atau tautan staf', async () => {
    provider.setClaims({ sub: 'identity-registration', email: 'identity-registration@example.com' });
    const response = await callback(await startFlow(app, 'REGISTER'));
    expect(response.statusCode).toBe(200);
    expect(response.json().data.status).toBe('REGISTRATION');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { identityId: response.json().data.identityId } })).toBe(0);
  });

  it('mengembalikan UNLINKED untuk login identitas belum tertaut tanpa sesi', async () => {
    provider.setClaims({ sub: 'identity-unlinked', email: 'identity-unlinked@example.com' });
    const response = await callback(await startFlow(app, 'LOGIN'));
    expect(response.statusCode).toBe(200);
    expect(response.json().data.status).toBe('UNLINKED');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { identityId: response.json().data.identityId } })).toBe(0);
  });

  it('tidak menautkan otomatis identitas ke staf lama dengan email yang sama', async () => {
    const startedAt = new Date();
    const ownerEmail = (await prismaAdmin.store.findUniqueOrThrow({ where: { id: owner.storeId } })).email;
    expect(ownerEmail).toBeTruthy();
    provider.setClaims({ sub: 'identity-no-auto-link', email: ownerEmail! });
    const before = await prismaAdmin.staffGoogleIdentity.count({ where: { staffId: owner.id } });
    const response = await callback(await startFlow(app, 'LOGIN'));
    expect(response.statusCode).toBe(200);
    expect(response.json().data.status).toBe('UNLINKED');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.headers.location).toBeUndefined();
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { staffId: owner.id } })).toBe(before);
    const identityId = response.json().data.identityId as string;
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { identityId } })).toBe(0);
    expect(await prismaAdmin.handoffCode.count({ where: { identityId } })).toBe(0);
    expect(await prismaAdmin.refreshToken.count({ where: { userId: owner.id, createdAt: { gte: startedAt } } })).toBe(0);
  });

  it('mengembalikan daftar tenant untuk identitas multi-tenant tanpa auto-login', async () => {
    const identity = await createIdentity('identity-multi');
    const second = await createSecondTenant();
    await prismaAdmin.staffGoogleIdentity.createMany({
      data: [
        { tenantId: owner.tenantId, staffId: owner.id, identityId: identity.id },
        { tenantId: second.tenant.id, staffId: second.staff.id, identityId: identity.id },
      ],
    });
    const response = await callback(await startFlow(app, 'LOGIN'));
    expect(response.statusCode).toBe(200);
    expect(response.json().data.status).toBe('PIN_REQUIRED');
    expect(response.json().data.tenants).toHaveLength(2);
    const cookies = ([] as string[]).concat(response.headers['set-cookie'] ?? []);
    expect(cookies.map((cookie) => cookie.split('=')[0])).toEqual(['tenant_picker']);
    expect(await prismaAdmin.handoffCode.count({ where: { identityId: identity.id } })).toBe(0);
  });

  it('login dari tenant tertentu tetap meminta PIN; handoff hanya untuk usaha yang dipilih', async () => {
    const identity = await createIdentity('identity-selected');
    const second = await createSecondTenant();
    await prismaAdmin.staffGoogleIdentity.createMany({
      data: [
        { tenantId: owner.tenantId, staffId: owner.id, identityId: identity.id },
        { tenantId: second.tenant.id, staffId: second.staff.id, identityId: identity.id },
      ],
    });
    const response = await callback(await startFlow(app, 'LOGIN', second.tenant.slug));
    expect(response.statusCode).toBe(200);
    expect(response.json().data.status).toBe('PIN_REQUIRED');
    expect(await prismaAdmin.handoffCode.count({ where: { identityId: identity.id } })).toBe(0);
    const picker = ([] as string[]).concat(response.headers['set-cookie'] ?? [])[0]!.split(';')[0]!;
    const selected = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/google/select-tenant',
      headers: { host: 'localhost', cookie: picker },
      payload: { tenant: second.tenant.slug, staffId: second.staff.id, pin: '7395' },
    });
    expect(selected.statusCode).toBe(200);
    expect(new URL(selected.json().data.redirectUrl).hostname).toBe(`${second.tenant.slug}.localhost`);
    const handoff = await prismaAdmin.handoffCode.findFirstOrThrow({ where: { identityId: identity.id } });
    expect(handoff.tenantId).toBe(second.tenant.id);
    expect(handoff.staffId).toBe(second.staff.id);
    expect(await prismaAdmin.handoffCode.count({ where: { identityId: identity.id } })).toBe(1);
  });

  it('peran OWNER dan MANAGER di tenant berbeda tampil sesuai keanggotaan masing-masing', async () => {
    const identity = await createIdentity('identity-roles');
    const second = await createSecondTenant();
    await prismaAdmin.staff.update({ where: { id: second.staff.id }, data: { role: 'MANAGER' } });
    await prismaAdmin.staffGoogleIdentity.createMany({
      data: [
        { tenantId: owner.tenantId, staffId: owner.id, identityId: identity.id },
        { tenantId: second.tenant.id, staffId: second.staff.id, identityId: identity.id },
      ],
    });
    const response = await callback(await startFlow(app, 'LOGIN'));
    const picker = ([] as string[]).concat(response.headers['set-cookie'] ?? [])[0]!.split(';')[0]!;
    const list = await app.inject({ method: 'GET', url: '/api/v1/auth/google/tenants', headers: { host: 'localhost', cookie: picker } });
    const roles = Object.fromEntries(
      (list.json().data.tenants as Array<{ slug: string; roles: Array<{ role: string }> }>).map((tenant) => [
        tenant.slug,
        tenant.roles.map((role) => role.role),
      ]),
    );
    expect(roles).toEqual({ kopisore: ['OWNER'], [second.tenant.slug]: ['MANAGER'] });
    expect(list.json().data.email).toBe('identity-roles@example.com');
  });

  it.each(['CASHIER', 'KITCHEN'] as const)('menolak identitas yang hanya tertaut ke %s tanpa sesi', async (role) => {
    const identity = await createIdentity(`identity-${role.toLowerCase()}`);
    const staff = await prismaAdmin.staff.create({
      data: {
        tenantId: owner.tenantId,
        storeId: owner.storeId,
        name: `Identity Fixture ${role}`,
        role,
        pinHash: await hashPin('7395'),
      },
    });
    await prismaAdmin.staffGoogleIdentity.create({
      data: { tenantId: owner.tenantId, staffId: staff.id, identityId: identity.id },
    });
    const response = await callback(await startFlow(app, 'LOGIN'));
    expect(response.statusCode).toBe(401);
    expect(response.json().error.message).toBe('Login Google gagal.');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(await prismaAdmin.handoffCode.count({ where: { identityId: identity.id } })).toBe(0);
  });

  it('menolak identitas yang hanya tertaut ke tenant SUSPENDED tanpa sesi', async () => {
    const identity = await createIdentity('identity-suspended');
    const suspended = await createSecondTenant('SUSPENDED');
    await prismaAdmin.staffGoogleIdentity.create({
      data: { tenantId: suspended.tenant.id, staffId: suspended.staff.id, identityId: identity.id },
    });
    const response = await callback(await startFlow(app, 'LOGIN'));
    expect(response.statusCode).toBe(401);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(await prismaAdmin.handoffCode.count({ where: { identityId: identity.id } })).toBe(0);
  });

  it.each(['evil.com', 'tenant.evil.com', '//evil.com', 'user@evil.com', 'TENANT', 'tenant.', 'javascript:'])(
    'menolak open redirect %s pada callback',
    async (destination) => {
      const identity = await createIdentity('identity-redirect');
      await prismaAdmin.staffGoogleIdentity.create({
        data: { tenantId: owner.tenantId, staffId: owner.id, identityId: identity.id },
      });
      const response = await callback(await startFlow(app, 'LOGIN'), destination);
      expect(response.statusCode).toBe(401);
      expect(response.headers.location).toBeUndefined();
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(await prismaAdmin.handoffCode.count({ where: { identityId: identity.id } })).toBe(0);
    },
  );
});
