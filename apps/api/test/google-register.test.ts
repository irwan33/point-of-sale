import { createHash, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { verifyPin } from '../src/lib/password';
import { prismaAdmin } from '../src/lib/prisma';
import { FakeOidcProvider } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
let ipCounter = 0;
const createdSlugs: string[] = [];

async function startFlow(app: TestApp) {
  const started = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/google/start?mode=REGISTER',
    headers: { host: 'localhost' },
    remoteAddress: `10.50.0.${++ipCounter}`,
  });
  const cookie = (started.headers['set-cookie'] as string).split(';')[0] ?? '';
  const authorization = new URL(started.headers.location ?? '');
  const redirect = await fetch(authorization, { redirect: 'manual' });
  const target = new URL(redirect.headers.get('location') ?? '');
  return { cookie, state: authorization.searchParams.get('state') ?? '', code: target.searchParams.get('code') ?? '' };
}

describe('registrasi tenant dengan Google', () => {
  let provider: FakeOidcProvider;
  let app: TestApp;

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
  });

  afterAll(async () => {
    for (const slug of createdSlugs) {
      const tenant = await prismaAdmin.tenant.findUnique({ where: { slug } });
      if (tenant) {
        await prismaAdmin.consentRecord.deleteMany({ where: { tenantId: tenant.id } });
        await prismaAdmin.handoffCode.deleteMany({ where: { tenantId: tenant.id } });
        await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { tenantId: tenant.id } });
        await prismaAdmin.tenant.delete({ where: { id: tenant.id } });
      }
    }
    await prismaAdmin.googleIdentity.deleteMany({ where: { googleSub: { startsWith: 'register-sub' } } });
    await app.close();
    await provider.stop();
  });

  async function draftToken() {
    provider.setClaims({ sub: 'register-sub', email: 'register@example.com' });
    const flow = await startFlow(app);
    const callback = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?code=${encodeURIComponent(flow.code)}&state=${encodeURIComponent(flow.state)}`,
      headers: { host: 'localhost', cookie: flow.cookie },
    });
    expect(callback.statusCode).toBe(200);
    return callback.json().data.draftToken as string;
  }

  it('membuat tenant TRIAL, OWNER, tautan Google, consent, PIN, dan handoff', async () => {
    const token = await draftToken();
    const slug = `reg-${randomUUID().slice(0, 8)}`;
    createdSlugs.push(slug);
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/public/register/google',
      headers: { host: 'localhost', 'content-type': 'application/json' },
      payload: {
        draftToken: token,
        name: 'Kafe Registrasi',
        slug,
        consent: true,
        consentVersion: '2026-11',
        captchaToken: 'captcha-test',
        pin: '2468',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.status).toBe('HANDOFF');
    const tenant = await prismaAdmin.tenant.findUnique({ where: { slug } });
    expect(tenant?.status).toBe('TRIAL');
    const owner = await prismaAdmin.staff.findFirst({ where: { tenantId: tenant!.id, role: 'OWNER' } });
    expect(owner).toBeTruthy();
    expect(await verifyPin('2468', owner!.pinHash)).toBe(true);
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { tenantId: tenant!.id } })).toBe(1);
    expect(await prismaAdmin.consentRecord.count({ where: { tenantId: tenant!.id, consentVersion: '2026-11' } })).toBe(1);
    expect(await prismaAdmin.registrationDraft.findUnique({ where: { tokenHash: createHash('sha256').update(token).digest('hex') } })).toBeNull();
  });

  it('menolak slug duplikat, consent kosong, draft dipakai ulang, dan body besar', async () => {
    const token = await draftToken();
    const slug = `reg-${randomUUID().slice(0, 8)}`;
    createdSlugs.push(slug);
    const payload = {
      draftToken: token,
      name: 'Kafe Registrasi',
      slug,
      consent: true,
      consentVersion: '2026-11',
      captchaToken: 'captcha-test',
      pin: '2468',
    };
    expect((await app.inject({ method: 'POST', url: '/api/v1/public/register/google', headers: { host: 'localhost', 'content-type': 'application/json' }, payload })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/v1/public/register/google', headers: { host: 'localhost', 'content-type': 'application/json' }, payload })).statusCode).toBe(400);
    const secondToken = await draftToken();
    expect((await app.inject({ method: 'POST', url: '/api/v1/public/register/google', headers: { host: 'localhost', 'content-type': 'application/json' }, payload: { ...payload, draftToken: secondToken, slug: 'kopisore' } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: '/api/v1/public/register/google', headers: { host: 'localhost', 'content-type': 'application/json' }, payload: { ...payload, draftToken: secondToken, consent: false, slug: `${slug}-b` } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/v1/public/register/google', headers: { host: 'localhost', 'content-type': 'application/json' }, payload: { ...payload, draftToken: secondToken, captchaToken: 'a'.repeat(20_000), slug: `${slug}-c` } })).statusCode).toBe(413);
  });
});
