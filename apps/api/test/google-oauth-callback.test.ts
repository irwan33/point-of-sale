import { createHash } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { prismaAdmin } from '../src/lib/prisma';
import { FakeOidcProvider, type IdTokenOverrides } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
let ipCounter = 0;

async function startFlow(app: TestApp) {
  const ip = `10.20.0.${++ipCounter}`;
  const started = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/google/start?mode=LOGIN',
    headers: { host: 'localhost' },
    remoteAddress: ip,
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

  beforeEach(() => {
    provider.setTokenOverrides({});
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

  async function flowWith(overrides: IdTokenOverrides, expected = 401) {
    provider.setTokenOverrides(overrides);
    const flow = await startFlow(app);
    const response = await callback(flow.cookie, flow.state, flow.code);
    expect(response.statusCode).toBe(expected);
    return flow;
  }

  it('menerima callback valid', async () => {
    const flow = await startFlow(app);
    expect((await callback(flow.cookie, flow.state, flow.code)).statusCode).toBe(200);
  });

  it('menolak state salah', async () => {
    const flow = await startFlow(app);
    expect((await callback(flow.cookie, 'wrong-state', flow.code)).statusCode).toBe(400);
  });

  it('menolak state dari browser lain', async () => {
    const first = await startFlow(app);
    const second = await startFlow(app);
    expect((await callback(first.cookie, second.state, second.code)).statusCode).toBe(400);
  });

  it('menolak transaksi kedaluwarsa', async () => {
    const flow = await startFlow(app);
    await prismaAdmin.oAuthTransaction.update({
      where: { stateHash: createHash('sha256').update(flow.state).digest('hex') },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    expect((await callback(flow.cookie, flow.state, flow.code)).statusCode).toBe(400);
  });

  it('menolak authorization code yang dipakai dua kali', async () => {
    const flow = await startFlow(app);
    expect((await callback(flow.cookie, flow.state, flow.code)).statusCode).toBe(200);
    expect((await callback(flow.cookie, flow.state, flow.code)).statusCode).toBe(400);
  });

  it('menolak iss salah', async () => {
    await flowWith({ iss: 'https://wrong-issuer.example' });
  });

  it('menolak aud salah', async () => {
    await flowWith({ aud: 'wrong-aud' });
  });

  it('menolak token kedaluwarsa', async () => {
    await flowWith({ exp: Math.floor(Date.now() / 1000) - 60 });
  });

  it('menolak nonce hilang', async () => {
    await flowWith({ nonce: null });
  });

  it('menolak nonce salah', async () => {
    await flowWith({ nonce: 'wrong-nonce' });
  });

  it('menolak email_verified false', async () => {
    await flowWith({ emailVerified: false });
  });

  it('menolak tanda tangan salah', async () => {
    await flowWith({ signing: 'wrong-signature' });
  });

  it('menolak alg none', async () => {
    await flowWith({ signing: 'alg-none' });
  });

  it('menolak sub hilang', async () => {
    await flowWith({ sub: null });
  });

  it('menolak email hilang', async () => {
    await flowWith({ email: null });
  });

  it('menolak azp salah saat aud berupa array', async () => {
    await flowWith({ aud: ['fake-client', 'other-client'], azp: 'wrong-azp' });
  });

  it('menolak iat di masa depan', async () => {
    await flowWith({ iat: Math.floor(Date.now() / 1000) + 3600 });
  });

  it('menolak selisih jam lebih dari 60 detik', async () => {
    await flowWith({ iat: Math.floor(Date.now() / 1000) + 61 });
  });

  it('menolak kid tidak dikenal', async () => {
    await flowWith({ signing: 'unknown-kid' });
  });

  it('menolak alg confusion HS256 dengan kunci publik', async () => {
    await flowWith({ signing: 'hs256-public-key' });
  });
});
