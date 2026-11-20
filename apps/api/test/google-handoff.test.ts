import { createHash, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { prismaAdmin } from '../src/lib/prisma';
import { FakeOidcProvider } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

async function startFlow(app: TestApp, mode: 'LOGIN' | 'REGISTER') {
  const started = await app.inject({
    method: 'GET',
    url: `/api/v1/auth/google/start?mode=${mode}`,
    headers: { host: 'localhost' },
    remoteAddress: `10.40.0.${Math.floor(Math.random() * 200) + 1}`,
  });
  const cookie = (started.headers['set-cookie'] as string).split(';')[0] ?? '';
  const authorization = new URL(started.headers.location ?? '');
  const redirect = await fetch(authorization, { redirect: 'manual' });
  const target = new URL(redirect.headers.get('location') ?? '');
  return { cookie, state: authorization.searchParams.get('state') ?? '', code: target.searchParams.get('code') ?? '' };
}

describe('handoff Google ke subdomain tenant', () => {
  let provider: FakeOidcProvider;
  let app: TestApp;
  let owner: { id: string; tenantId: string };
  let identityId = '';
  let handoffCode = '';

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
    if (!member) throw new Error('Seed OWNER kopisore diperlukan.');
    owner = member;
    provider.setClaims({ sub: 'handoff-sub', email: 'handoff@example.com' });
  });

  afterAll(async () => {
    await prismaAdmin.handoffCode.deleteMany({ where: { identityId } });
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { identityId } });
    await prismaAdmin.googleIdentity.deleteMany({ where: { googleSub: 'handoff-sub' } });
    await app.close();
    await provider.stop();
  });

  it('menerbitkan kode baru dan menolak kode dipakai dua kali serta tenant salah', async () => {
    const registrationFlow = await startFlow(app, 'REGISTER');
    const registration = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?code=${encodeURIComponent(registrationFlow.code)}&state=${encodeURIComponent(registrationFlow.state)}`,
      headers: { host: 'localhost', cookie: registrationFlow.cookie },
    });
    identityId = registration.json().data.identityId as string;
    await prismaAdmin.staffGoogleIdentity.create({
      data: { tenantId: owner.tenantId, staffId: owner.id, identityId },
    });
    const loginFlow = await startFlow(app, 'LOGIN');
    const selected = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?code=${encodeURIComponent(loginFlow.code)}&state=${encodeURIComponent(loginFlow.state)}`,
      headers: { host: 'localhost', cookie: loginFlow.cookie },
    });
    expect(selected.statusCode).toBe(200);
    expect(selected.json().data.status).toBe('HANDOFF');
    handoffCode = selected.json().data.code as string;

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/google/handoff',
      headers: { host: 'kopisore.localhost', 'content-type': 'application/json' },
      payload: { code: handoffCode },
    });
    expect(response.statusCode).toBe(200);
    expect(([] as string[]).concat(response.headers['set-cookie'] ?? []).join(';')).toContain('tenant_session');
    expect((await app.inject({
      method: 'POST',
      url: '/api/v1/auth/google/handoff',
      headers: { host: 'kopisore.localhost', 'content-type': 'application/json' },
      payload: { code: handoffCode },
    })).statusCode).toBe(400);

    const mismatch = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/google/handoff',
      headers: { host: 'dapur-mama.localhost', 'content-type': 'application/json' },
      payload: { code: randomUUID() },
    });
    expect(mismatch.statusCode).toBe(400);
  });

  it('menolak kode handoff kedaluwarsa', async () => {
    const code = randomUUID();
    await prismaAdmin.handoffCode.create({
      data: {
        codeHash: createHash('sha256').update(code).digest('hex'),
        identityId,
        staffId: owner.id,
        tenantId: owner.tenantId,
        tenantSlug: 'kopisore',
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/google/handoff',
      headers: { host: 'kopisore.localhost', 'content-type': 'application/json' },
      payload: { code },
    });
    expect(response.statusCode).toBe(400);
  });

  it('menolak tenant SUSPENDED', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/google/handoff',
      headers: { host: 'bakmi-aceng.localhost', 'content-type': 'application/json' },
      payload: { code: randomUUID() },
    });
    expect(response.statusCode).toBe(403);
  });
});
