import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';

describe('batas laju global', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    process.env.RATE_LIMIT_MAX = '2';
    resetEnvCache();
    app = await buildApp();
  });
  afterAll(async () => {
    delete process.env.RATE_LIMIT_MAX;
    resetEnvCache();
    await app.close();
  });

  it('melebihi batas membalas 429 RATE_LIMITED dengan Retry-After, bukan 500', async () => {
    const hit = () =>
      app.inject({ method: 'GET', url: '/api/v1/public/register/slug?slug=batas-laju', headers: { host: 'localhost' }, remoteAddress: '10.88.0.1' });
    expect((await hit()).statusCode).toBe(200);
    expect((await hit()).statusCode).toBe(200);
    const limited = await hit();
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ success: false, error: { code: 'RATE_LIMITED' } });
    expect(limited.json().error.message).toMatch(/^Terlalu banyak permintaan\. Coba lagi dalam /);
    expect(limited.headers['retry-after']).toBeDefined();
    // IP lain tidak ikut terkena.
    expect((await app.inject({ method: 'GET', url: '/api/v1/public/register/slug?slug=batas-laju', headers: { host: 'localhost' }, remoteAddress: '10.88.0.2' })).statusCode).toBe(200);
  });
});
