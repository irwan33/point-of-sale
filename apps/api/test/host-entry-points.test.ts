import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

const HOST_VARIANTS = [
  'kopisore.localhost.',
  'kopisore.localhost.:3000',
  'localhost.',
  'localhost.:3000',
  'admin.localhost.',
  'kopisore..localhost',
  'user@localhost',
  '127.0.0.1:3000',
  '[::1]:3000',
];

const ENTRY_POINTS: Array<{ method: 'GET' | 'POST'; url: string; payload?: object }> = [
  { method: 'GET', url: '/api/v1/auth/google/start?mode=LOGIN' },
  { method: 'GET', url: '/api/v1/auth/google/callback?code=abc&state=def' },
  { method: 'GET', url: '/api/v1/auth/google/health' },
  { method: 'GET', url: '/api/v1/auth/google/handoff?code=abcdefghijklmnopqrstuvwxyz' },
  { method: 'POST', url: '/api/v1/public/register/google', payload: {} },
  { method: 'POST', url: '/api/v1/public/newsletter', payload: { email: 'host@example.com' } },
  { method: 'GET', url: '/api/v1/public/store' },
  { method: 'POST', url: '/api/v1/auth/staff/login', payload: {} },
  { method: 'GET', url: '/api/v1/auth/me' },
];

describe('Host di titik masuk API', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(HOST_VARIANTS)('menolak Host %s dengan 404 di semua titik masuk tanpa efek samping', async (host) => {
    const before = await Promise.all([
      prismaAdmin.oAuthTransaction.count(),
      prismaAdmin.authEvent.count(),
      prismaAdmin.newsletterSubscriber.count(),
    ]);
    for (const entry of ENTRY_POINTS) {
      const response = await app.inject({
        method: entry.method,
        url: entry.url,
        headers: { host },
        ...(entry.payload ? { payload: entry.payload } : {}),
      });
      expect(response.statusCode, `${entry.url} ${host}`).toBe(404);
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(response.headers.location).toBeUndefined();
    }
    expect(
      await Promise.all([
        prismaAdmin.oAuthTransaction.count(),
        prismaAdmin.authEvent.count(),
        prismaAdmin.newsletterSubscriber.count(),
      ]),
    ).toEqual(before);
  });

  it('menerima Host valid sebagai kontrol positif', async () => {
    const central = await app.inject({ method: 'GET', url: '/api/v1/auth/google/health', headers: { host: 'localhost:3000' } });
    expect(central.statusCode).toBe(200);
    const tenant = await app.inject({ method: 'GET', url: '/api/v1/public/store', headers: { host: 'kopisore.localhost:3000' } });
    expect(tenant.statusCode).toBe(200);
  });
});
