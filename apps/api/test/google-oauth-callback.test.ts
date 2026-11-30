import { createHash } from 'node:crypto';

import { decodeJwt, SignJWT } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { prismaAdmin } from '../src/lib/prisma';
import { FakeOidcProvider, type IdTokenOverrides } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
type Flow = { cookie: string; state: string; code: string };
type Snapshot = { identities: number; drafts: number; handoffs: number; events: number };
let ipCounter = 0;

async function startFlow(app: TestApp): Promise<Flow> {
  const started = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/google/start?mode=LOGIN',
    headers: { host: 'localhost' },
    remoteAddress: `10.20.0.${++ipCounter}`,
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

  async function cleanFixtures() {
    const identities = await prismaAdmin.googleIdentity.findMany({
      where: { googleSub: { startsWith: 'callback-' } },
      select: { id: true },
    });
    const identityIds = identities.map((identity) => identity.id);
    await prismaAdmin.handoffCode.deleteMany({ where: { identityId: { in: identityIds } } });
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { identityId: { in: identityIds } } });
    await prismaAdmin.registrationDraft.deleteMany({ where: { googleSub: { startsWith: 'callback-' } } });
    await prismaAdmin.googleIdentity.deleteMany({ where: { id: { in: identityIds } } });
    await prismaAdmin.authEvent.deleteMany({ where: { eventType: 'GOOGLE_CALLBACK' } });
    await prismaAdmin.oAuthTransaction.deleteMany({});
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
    await app.ready();
  });

  beforeEach(async () => {
    provider.setTokenOverrides({});
    provider.setClaims({ sub: 'callback-sub', email: 'callback@example.com', emailVerified: true });
    await cleanFixtures();
  });

  afterAll(async () => {
    await cleanFixtures();
    await app.close();
    await provider.stop();
  });

  function callback(flow: Flow, overrides: { state?: string; cookie?: string; code?: string } = {}) {
    const state = overrides.state ?? flow.state;
    const code = overrides.code ?? flow.code;
    return app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
      headers: { host: 'localhost', cookie: overrides.cookie ?? flow.cookie },
    });
  }

  async function snapshot(): Promise<Snapshot> {
    const [identities, drafts, handoffs, events] = await Promise.all([
      prismaAdmin.googleIdentity.count(),
      prismaAdmin.registrationDraft.count(),
      prismaAdmin.handoffCode.count(),
      prismaAdmin.authEvent.count({ where: { eventType: 'GOOGLE_CALLBACK' } }),
    ]);
    return { identities, drafts, handoffs, events };
  }

  async function expectRejected(response: Awaited<ReturnType<typeof callback>>, before: Snapshot, reason: string) {
    expect(response.statusCode).toBe(401);
    expect(response.json().error.message).toBe('Login Google gagal.');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(await snapshot()).toEqual({ ...before, events: before.events + 1 });
    const event = await prismaAdmin.authEvent.findFirstOrThrow({
      where: { eventType: 'GOOGLE_CALLBACK', outcome: 'FAILURE' },
      orderBy: { createdAt: 'desc' },
    });
    expect(event.metadata).toEqual({ reason });
  }

  async function flowWith(overrides: IdTokenOverrides, reason: string) {
    provider.setTokenOverrides(overrides);
    const flow = await startFlow(app);
    const before = await snapshot();
    await expectRejected(await callback(flow), before, reason);
  }

  it('menerima callback valid sebagai kontrol positif tanpa sesi atau handoff', async () => {
    const flow = await startFlow(app);
    const response = await callback(flow);
    expect(response.statusCode).toBe(200);
    expect(response.json().data.status).toBe('UNLINKED');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(await prismaAdmin.googleIdentity.count({ where: { googleSub: 'callback-sub' } })).toBe(1);
    expect(await prismaAdmin.handoffCode.count()).toBe(0);
  });

  it('menolak state salah', async () => {
    const flow = await startFlow(app);
    const before = await snapshot();
    await expectRejected(await callback(flow, { state: 'wrong-state' }), before, 'STATE_INVALID');
  });

  it('menolak binding browser yang berbeda', async () => {
    const flow = await startFlow(app);
    const token = flow.cookie.slice('google_oauth='.length);
    const payload = decodeJwt(token);
    const forged = await new SignJWT({ ...payload, browserId: 'browser-lain' })
      .setProtectedHeader({ alg: 'HS256' })
      .sign(new TextEncoder().encode('test-only-jwt-secret-at-least-32-characters'));
    const before = await snapshot();
    await expectRejected(
      await callback(flow, { cookie: `google_oauth=${forged}` }),
      before,
      'BROWSER_BINDING_INVALID',
    );
  });

  it('menolak transaksi kedaluwarsa', async () => {
    const flow = await startFlow(app);
    await prismaAdmin.oAuthTransaction.update({
      where: { stateHash: createHash('sha256').update(flow.state).digest('hex') },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const before = await snapshot();
    await expectRejected(await callback(flow), before, 'STATE_CONSUMED_OR_EXPIRED');
  });

  it('menolak callback yang dipanggil dua kali tanpa efek samping tambahan', async () => {
    const flow = await startFlow(app);
    expect((await callback(flow)).statusCode).toBe(200);
    const before = await snapshot();
    await expectRejected(await callback(flow), before, 'STATE_CONSUMED_OR_EXPIRED');
  });

  it('menolak iss salah', async () => {
    await flowWith({ iss: 'https://wrong-issuer.example' }, 'ISS_INVALID');
  });

  it('menolak aud salah', async () => {
    await flowWith({ aud: 'wrong-aud' }, 'AUD_INVALID');
  });

  it('menolak token kedaluwarsa', async () => {
    await flowWith({ exp: Math.floor(Date.now() / 1000) - 3600 }, 'EXP_INVALID');
  });

  it('menolak nonce hilang', async () => {
    await flowWith({ nonce: null }, 'NONCE_INVALID');
  });

  it('menolak nonce salah', async () => {
    await flowWith({ nonce: 'wrong-nonce' }, 'NONCE_INVALID');
  });

  it('menolak email_verified false', async () => {
    await flowWith({ emailVerified: false }, 'EMAIL_VERIFIED_INVALID');
  });

  it('menolak tanda tangan salah', async () => {
    await flowWith({ signing: 'wrong-signature' }, 'SIGNATURE_INVALID');
  });

  it('menolak alg none', async () => {
    await flowWith({ signing: 'alg-none' }, 'ALG_INVALID');
  });

  it('menolak sub hilang', async () => {
    await flowWith({ sub: null }, 'SUB_INVALID');
  });

  it('menolak email hilang', async () => {
    await flowWith({ email: null }, 'EMAIL_INVALID');
  });

  it('menolak azp salah saat aud berupa array', async () => {
    await flowWith({ aud: ['fake-client', 'other-client'], azp: 'wrong-azp' }, 'AZP_INVALID');
  });

  it('menolak iat hilang', async () => {
    await flowWith({ iat: null }, 'IAT_INVALID');
  });

  it('menolak iat di masa depan', async () => {
    await flowWith({ iat: Math.floor(Date.now() / 1000) + 3600 }, 'CLOCK_SKEW_INVALID');
  });

  async function withFrozenClock(callbackFn: (nowSeconds: number) => Promise<void>) {
    const nowSeconds = Math.floor(Date.now() / 1000);
    vi.useFakeTimers({ toFake: ['Date'], now: nowSeconds * 1000 + 500 });
    try {
      await callbackFn(nowSeconds);
    } finally {
      vi.useRealTimers();
    }
  }

  it('menolak selisih jam lebih dari 60 detik', async () => {
    await withFrozenClock((nowSeconds) => flowWith({ iat: nowSeconds + 61 }, 'CLOCK_SKEW_INVALID'));
  });

  it('menerima iat tepat 60 detik di masa depan sebagai batas toleransi', async () => {
    await withFrozenClock(async (nowSeconds) => {
      provider.setTokenOverrides({ iat: nowSeconds + 60 });
      const response = await callback(await startFlow(app));
      expect(response.statusCode).toBe(200);
      expect(response.json().data.status).toBe('UNLINKED');
    });
  });

  it('menolak kid tidak dikenal', async () => {
    await flowWith({ signing: 'unknown-kid' }, 'KID_UNKNOWN');
  });

  it('menolak alg confusion HS256 dengan kunci publik', async () => {
    await flowWith({ signing: 'hs256-public-key' }, 'ALG_INVALID');
  });
});
