import { createHash, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { consumeOAuthTransaction, createOAuthState, hashOAuthState, storeOAuthTransaction } from '../src/lib/oauth-transactions';
import { serializeOAuthCookie } from '../src/lib/oauth-cookie';
import { prismaAdmin } from '../src/lib/prisma';
import { FakeOidcProvider } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

describe('mulai OAuth Google', () => {
  let provider: FakeOidcProvider;
  let app: TestApp;

  beforeAll(async () => {
    provider = await FakeOidcProvider.start({ clientId: 'fake-client', clientSecret: 'fake-secret' });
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

  it('membuat transaksi, cookie, dan redirect authorization dengan PKCE serta nonce', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/google/start?mode=REGISTER',
      headers: { host: 'localhost' },
    });
    expect(response.statusCode).toBe(302);
    const location = new URL(response.headers.location ?? '');
    const state = location.searchParams.get('state') ?? '';
    const nonce = location.searchParams.get('nonce') ?? '';
    expect(location.origin).toBe(provider.issuer);
    expect(location.searchParams.get('client_id')).toBe('fake-client');
    expect(location.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/v1/auth/google/callback');
    expect(location.searchParams.get('scope')).toBe('openid email profile');
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    expect(location.searchParams.get('code_challenge')).toBeTruthy();
    expect(nonce).toBeTruthy();
    const cookieHeader = response.headers['set-cookie'] as string;
    expect(cookieHeader).toMatch(/google_oauth=.+HttpOnly/);
    expect(cookieHeader).toContain('SameSite=Lax');
    expect(cookieHeader).toContain('Path=/api/v1/auth/google/callback');
    expect(cookieHeader).toContain('Max-Age=600');
    expect(cookieHeader).not.toContain('Domain=');
    expect(cookieHeader).not.toContain('Secure');
    const transaction = await prismaAdmin.oAuthTransaction.findUnique({
      where: { stateHash: hashOAuthState(state) },
    });
    expect(transaction?.mode).toBe('REGISTER');
    expect(transaction?.nonce).toBe(nonce);
  });

  it('membuat cookie Secure di produksi', () => {
    expect(serializeOAuthCookie('token', true)).toContain('; Secure');
    expect(serializeOAuthCookie('token', false)).not.toContain('; Secure');
  });

  it('menolak state salah, kedaluwarsa, dan pemakaian kedua', async () => {
    const valid = createOAuthState();
    await storeOAuthTransaction({ state: valid, nonce: 'n', mode: 'LOGIN' });
    await expect(consumeOAuthTransaction('wrong-state')).resolves.toBeNull();
    await expect(consumeOAuthTransaction(valid)).resolves.toMatchObject({ mode: 'LOGIN' });
    await expect(consumeOAuthTransaction(valid)).resolves.toBeNull();

    const expired = createOAuthState();
    await prismaAdmin.oAuthTransaction.create({
      data: {
        stateHash: createHash('sha256').update(expired).digest('hex'),
        nonce: 'n',
        mode: 'LOGIN',
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    await expect(consumeOAuthTransaction(expired)).resolves.toBeNull();
  });

  it.each(['evil.com', 'tenant.evil.com', '//evil.com', 'user@evil.com', 'KOPISORE', 'kopisore.', 'javascript:'])(
    'menolak tujuan tenant %s pada endpoint mulai tanpa transaksi atau cookie',
    async (tenant) => {
      const before = await prismaAdmin.oAuthTransaction.count();
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/auth/google/start?mode=LOGIN&tenant=${encodeURIComponent(tenant)}`,
        headers: { host: 'localhost' },
        remoteAddress: `10.11.0.${tenant.length}`,
      });
      expect(response.statusCode).toBe(400);
      expect(response.headers.location).toBeUndefined();
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(await prismaAdmin.oAuthTransaction.count()).toBe(before);
    },
  );

  it('menerapkan rate limit pada endpoint mulai', async () => {
    let lastStatus = 0;
    for (let index = 0; index < 21; index += 1) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/auth/google/start?mode=LOGIN&nonce=${randomUUID()}`,
        headers: { host: 'localhost' },
        remoteAddress: '10.10.10.10',
      });
      lastStatus = response.statusCode;
    }
    expect(lastStatus).toBe(429);
  });
});
