import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { hashPin } from '../src/lib/password';
import { prismaAdmin } from '../src/lib/prisma';
import { FakeOidcProvider } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
let ipCounter = 0;

async function startFlow(app: TestApp, mode: 'LOGIN' | 'REGISTER') {
  const started = await app.inject({
    method: 'GET',
    url: `/api/v1/auth/google/start?mode=${mode}`,
    headers: { host: 'localhost' },
    remoteAddress: `10.30.0.${++ipCounter}`,
  });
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
  let owner: { id: string; tenantId: string; storeId: string };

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
      where: { role: 'OWNER', isActive: true },
      select: { id: true, tenantId: true, storeId: true },
    });
    if (!member) throw new Error('Seed OWNER diperlukan.');
    owner = member;
  });

  afterAll(async () => {
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { staffId: owner.id } });
    await prismaAdmin.googleIdentity.deleteMany({
      where: { googleSub: { in: ['unlinked-sub', 'multi-sub', 'cashier-sub', 'suspended-sub'] } },
    });
    await app.close();
    await provider.stop();
  });

  async function callback(flow: Awaited<ReturnType<typeof startFlow>>) {
    return app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?code=${encodeURIComponent(flow.code)}&state=${encodeURIComponent(flow.state)}`,
      headers: { host: 'localhost', cookie: flow.cookie },
    });
  }

  it('mengembalikan REGISTRATION untuk identitas yang belum tertaut tanpa sesi', async () => {
    provider.setClaims({ sub: 'unlinked-sub', email: 'unlinked@example.com' });
    const flow = await startFlow(app, 'REGISTER');
    const response = await callback(flow);
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({ status: 'REGISTRATION' });
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { identityId: response.json().data.identityId } })).toBe(0);
  });

  it('mengembalikan daftar tenant untuk identitas multi-tenant', async () => {
    provider.setClaims({ sub: 'multi-sub', email: 'multi@example.com' });
    const registration = await callback(await startFlow(app, 'REGISTER'));
    const identityId = registration.json().data.identityId as string;
    const slug = `b4-${randomUUID().slice(0, 8)}`;
    const tenant = await prismaAdmin.tenant.create({
      data: { name: 'Tenant B4', slug, ownerName: 'Owner B4', status: 'TRIAL' },
    });
    const store = await prismaAdmin.store.create({
      data: { tenantId: tenant.id, name: 'Store B4', slug: `${slug}-store` },
    });
    const secondOwner = await prismaAdmin.staff.create({
      data: {
        tenantId: tenant.id,
        storeId: store.id,
        name: 'Owner B4',
        role: 'OWNER',
        pinHash: await hashPin('1234'),
      },
    });
    await prismaAdmin.staffGoogleIdentity.createMany({
      data: [
        { tenantId: owner.tenantId, staffId: owner.id, identityId },
        { tenantId: tenant.id, staffId: secondOwner.id, identityId },
      ],
    });
    const response = await callback(await startFlow(app, 'LOGIN'));
    expect(response.statusCode).toBe(200);
    expect(response.json().data.status).toBe('TENANTS');
    expect(response.json().data.tenants).toHaveLength(2);
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { identityId } });
    await prismaAdmin.tenant.delete({ where: { id: tenant.id } });
  });

  it('menolak identitas yang hanya tertaut ke CASHIER', async () => {
    provider.setClaims({ sub: 'cashier-sub', email: 'cashier@example.com' });
    const registration = await callback(await startFlow(app, 'REGISTER'));
    const identityId = registration.json().data.identityId as string;
    const cashier = await prismaAdmin.staff.create({
      data: {
        tenantId: owner.tenantId,
        storeId: owner.storeId,
        name: `Kasir ${randomUUID().slice(0, 6)}`,
        role: 'CASHIER',
        pinHash: await hashPin('1234'),
      },
    });
    await prismaAdmin.staffGoogleIdentity.create({
      data: { tenantId: owner.tenantId, staffId: cashier.id, identityId },
    });
    const response = await callback(await startFlow(app, 'LOGIN'));
    expect(response.statusCode).toBe(401);
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { identityId } });
    await prismaAdmin.staff.delete({ where: { id: cashier.id } });
  });

  it('menolak identitas yang hanya tertaut ke tenant SUSPENDED', async () => {
    provider.setClaims({ sub: 'suspended-sub', email: 'suspended@example.com' });
    const registration = await callback(await startFlow(app, 'REGISTER'));
    const identityId = registration.json().data.identityId as string;
    const slug = `b4s-${randomUUID().slice(0, 8)}`;
    const tenant = await prismaAdmin.tenant.create({
      data: { name: 'Tenant Suspended', slug, ownerName: 'Owner', status: 'SUSPENDED' },
    });
    const store = await prismaAdmin.store.create({
      data: { tenantId: tenant.id, name: 'Store Suspended', slug: `${slug}-store` },
    });
    const staff = await prismaAdmin.staff.create({
      data: {
        tenantId: tenant.id,
        storeId: store.id,
        name: 'Owner Suspended',
        role: 'OWNER',
        pinHash: await hashPin('1234'),
      },
    });
    await prismaAdmin.staffGoogleIdentity.create({
      data: { tenantId: tenant.id, staffId: staff.id, identityId },
    });
    const response = await callback(await startFlow(app, 'LOGIN'));
    expect(response.statusCode).toBe(401);
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { identityId } });
    await prismaAdmin.tenant.delete({ where: { id: tenant.id } });
  });
});
