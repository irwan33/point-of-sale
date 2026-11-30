import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { prismaAdmin } from '../src/lib/prisma';
import { FakeOidcProvider } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

describe('flag SELF_SIGNUP_ENABLED', () => {
  let provider: FakeOidcProvider;
  let app: TestApp;

  beforeAll(async () => {
    provider = await FakeOidcProvider.start({ clientId: 'fake-client', clientSecret: 'fake-secret' });
    process.env.GOOGLE_ISSUER = provider.issuer;
    process.env.GOOGLE_CLIENT_ID = 'fake-client';
    process.env.GOOGLE_CLIENT_SECRET = 'fake-secret';
    process.env.SELF_SIGNUP_ENABLED = 'false';
    resetEnvCache();
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    process.env.SELF_SIGNUP_ENABLED = 'true';
    resetEnvCache();
    await app.close();
    await provider.stop();
  });

  const start = (mode: string, ip: string) =>
    app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/start?mode=${mode}`,
      headers: { host: 'localhost' },
      remoteAddress: ip,
    });

  it('menolak mulai OAuth mode REGISTER dengan 404 tanpa membuat transaksi', async () => {
    const before = await prismaAdmin.oAuthTransaction.count();
    const response = await start('REGISTER', '10.96.0.1');
    expect(response.statusCode).toBe(404);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(await prismaAdmin.oAuthTransaction.count()).toBe(before);
  });

  it('menolak endpoint registrasi dengan 404 sebelum memeriksa data', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/public/register/google',
      headers: { host: 'localhost' },
      remoteAddress: '10.96.0.2',
      payload: {},
    });
    expect(response.statusCode).toBe(404);
  });

  it('tetap mengizinkan mode LOGIN sebagai kontrol positif', async () => {
    const response = await start('LOGIN', '10.96.0.3');
    expect(response.statusCode).toBe(302);
    expect(new URL(response.headers.location ?? '').origin).toBe(provider.issuer);
  });
});
