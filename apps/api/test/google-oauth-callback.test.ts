import { createHash } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { prismaAdmin } from '../src/lib/prisma';
import { FakeOidcProvider } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

async function startFlow(app: TestApp) {
  const started = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/google/start?mode=LOGIN',
    headers: { host: 'localhost' },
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

describe('callback OAuth Google', () => {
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
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await provider.stop();
  });

  function callback(cookie: string, state: string, code: string) {
    return app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
      headers: { host: 'localhost', cookie },
    });
  }

  async function negative(overrides: Parameters<FakeOidcProvider['setTokenOverrides']>[0], expected = 401) {
    provider.setTokenOverrides(overrides);
    const flow = await startFlow(app);
    const response = await callback(flow.cookie, flow.state, flow.code);
    expect(response.statusCode).toBe(expected);
  }

  it('menerima callback valid dan menolak state yang salah', async () => {
    provider.setTokenOverrides({});
    const valid = await startFlow(app);
    expect((await callback(valid.cookie, valid.state, valid.code)).statusCode).toBe(200);

    const wrong = await startFlow(app);
    expect((await callback(wrong.cookie, 'wrong-state', wrong.code)).statusCode).toBe(400);
  });

  it('menolak nonce, aud, iss, exp, email_verified, sub, email, azp, dan iat yang salah', async () => {
    await negative({ nonce: 'wrong-nonce' });
    await negative({ aud: 'wrong-aud' });
    await negative({ iss: 'https://wrong-issuer.example' });
    await negative({ exp: Math.floor(Date.now() / 1000) - 60 });
    await negative({ emailVerified: false });
    await negative({ sub: null });
    await negative({ email: null });
    await negative({ aud: ['fake-client', 'other-client'], azp: 'wrong-azp' });
    await negative({ iat: Math.floor(Date.now() / 1000) + 120 });
  });

  it('menolak signature, kid, alg none, dan alg confusion', async () => {
    await negative({ signing: 'wrong-signature' });
    await negative({ signing: 'unknown-kid' });
    await negative({ signing: 'alg-none' });
    await negative({ signing: 'hs256-public-key' });
  });

  it('menolak kode yang dipakai dua kali dan transaksi kedaluwarsa', async () => {
    provider.setTokenOverrides({});
    const flow = await startFlow(app);
    expect((await callback(flow.cookie, flow.state, flow.code)).statusCode).toBe(200);
    expect((await callback(flow.cookie, flow.state, flow.code)).statusCode).toBe(400);

    const expired = await startFlow(app);
    await prismaAdmin.oAuthTransaction.update({
      where: { stateHash: createHash('sha256').update(expired.state).digest('hex') },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    expect((await callback(expired.cookie, expired.state, expired.code)).statusCode).toBe(400);
  });
});
