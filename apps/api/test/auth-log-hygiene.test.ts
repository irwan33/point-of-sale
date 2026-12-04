import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { prismaAdmin } from '../src/lib/prisma';
import { FakeOidcProvider } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

describe('kebersihan log autentikasi', () => {
  let provider: FakeOidcProvider;
  let app: TestApp;
  const lines: string[] = [];
  const slug = `log-${randomUUID().slice(0, 8)}`;
  const sub = `log-sub-${randomUUID().slice(0, 8)}`;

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
    const stream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    app = await buildApp({ logStream: stream });
    await app.ready();
  });

  afterAll(async () => {
    const tenant = await prismaAdmin.tenant.findUnique({ where: { slug } });
    const identity = await prismaAdmin.googleIdentity.findUnique({ where: { googleSub: sub } });
    if (tenant) {
      await prismaAdmin.consentRecord.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.handoffCode.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.registrationDraft.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.tenant.delete({ where: { id: tenant.id } });
    }
    if (identity) {
      await prismaAdmin.registrationDraft.deleteMany({ where: { googleSub: sub } });
      await prismaAdmin.googleIdentity.delete({ where: { id: identity.id } });
    }
    await app.close();
    await provider.stop();
  });

  async function googleFlow(mode: 'LOGIN' | 'REGISTER', ip: string) {
    const started = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/start?mode=${mode}`,
      headers: { host: 'localhost' },
      remoteAddress: ip,
    });
    expect(started.statusCode).toBe(302);
    const cookie = (started.headers['set-cookie'] as string).split(';')[0] ?? '';
    const authorization = new URL(started.headers.location ?? '');
    const redirect = await fetch(authorization, { redirect: 'manual' });
    const code = new URL(redirect.headers.get('location') ?? '').searchParams.get('code') ?? '';
    const state = authorization.searchParams.get('state') ?? '';
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
      headers: { host: 'localhost', cookie },
      remoteAddress: ip,
    });
    return { code, state, response, idToken: provider.lastIssuedIdToken };
  }

  async function exchangeHandoff(location: string) {
    const url = new URL(location);
    const handoffCode = url.searchParams.get('code') ?? '';
    const response = await app.inject({
      method: 'GET',
      url: `${url.pathname}${url.search}`,
      headers: { host: url.host },
    });
    expect(response.statusCode).toBe(302);
    return handoffCode;
  }

  it('tidak menulis authorization code, ID token, kode handoff, draft, atau PIN ke log dan auth_events', async () => {
    const startedAt = new Date();
    const pin = '7395';
    const secrets: string[] = [];
    provider.setClaims({ sub, email: `${sub}@example.com`, emailVerified: true });

    const registration = await googleFlow('REGISTER', '10.70.0.1');
    expect(registration.response.statusCode).toBe(200);
    const draftToken = registration.response.json().data.draftToken as string;
    secrets.push(registration.code, registration.idToken, registration.state, draftToken);

    const registered = await app.inject({
      method: 'POST',
      url: '/api/v1/public/register/google',
      headers: { host: 'localhost', 'content-type': 'application/json' },
      remoteAddress: '10.70.0.2',
      payload: {
        draftToken,
        name: 'Kafe Log Bersih',
        slug,
        consent: true,
        consentVersion: '2026-11',
        captchaToken: 'captcha-test',
        pin,
        plan: 'USAHA',
      },
    });
    expect(registered.statusCode).toBe(302);
    secrets.push(await exchangeHandoff(registered.headers.location ?? ''));

    const login = await googleFlow('LOGIN', '10.70.0.3');
    expect(login.response.statusCode).toBe(200);
    expect(login.response.json().data.status).toBe('PIN_REQUIRED');
    secrets.push(login.code, login.idToken, login.state);
    const picker = ([] as string[]).concat(login.response.headers['set-cookie'] ?? [])[0]!.split(';')[0]!;
    secrets.push(picker.split('=').slice(1).join('='));

    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug } });
    const owner = await prismaAdmin.staff.findFirstOrThrow({ where: { tenantId: tenant.id, role: 'OWNER' } });
    const selectTenant = (selectedPin: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/auth/google/select-tenant',
        headers: { host: 'localhost', cookie: picker },
        remoteAddress: '10.70.0.3',
        payload: { tenant: slug, staffId: owner.id, pin: selectedPin },
      });
    expect((await selectTenant('8406')).statusCode).toBe(401);
    const selected = await selectTenant(pin);
    expect(selected.statusCode).toBe(200);
    secrets.push(await exchangeHandoff(selected.json().data.redirectUrl));
    await prismaAdmin.staff.update({ where: { id: owner.id }, data: { failedPinAttempts: 0 } });
    const pinLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/staff/login',
      headers: { host: `${slug}.localhost` },
      remoteAddress: '10.70.0.4',
      payload: { staffId: owner.id, pin },
    });
    expect(pinLogin.statusCode).toBe(200);

    expect(secrets.every((secret) => secret.length >= 20)).toBe(true);
    const events = await prismaAdmin.authEvent.findMany({ where: { createdAt: { gte: startedAt } } });
    expect(events.length).toBeGreaterThanOrEqual(5);
    const eventText = JSON.stringify(events);
    const logText = lines.join('\n');
    expect(lines.length).toBeGreaterThan(0);
    for (const secret of secrets) {
      expect(eventText).not.toContain(secret);
      expect(logText).not.toContain(secret);
      expect(logText).not.toContain(encodeURIComponent(secret));
    }
    for (const pinPattern of [`"pin":"${pin}"`, `pin=${pin}`, '"pin":"8406"']) {
      expect(eventText).not.toContain(pinPattern);
      expect(logText).not.toContain(pinPattern);
    }
  });
});
