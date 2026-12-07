import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

describe('flag SELF_SIGNUP_ENABLED', () => {
  let app: TestApp;

  beforeAll(async () => {
    process.env.SELF_SIGNUP_ENABLED = 'false';
    resetEnvCache();
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    process.env.SELF_SIGNUP_ENABLED = 'true';
    resetEnvCache();
    await app.close();
  });

  it('menolak endpoint registrasi dengan 404 sebelum memeriksa data', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/public/register',
      headers: { host: 'localhost' },
      remoteAddress: '10.96.0.2',
      payload: {},
    });
    expect(response.statusCode).toBe(404);
  });

  it('tetap mengizinkan login sebagai kontrol positif', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password/login',
      headers: { host: 'localhost' },
      remoteAddress: '10.96.0.3',
      payload: { identifier: 'tidak-ada', password: 'password-salah-12' },
    });
    expect(response.statusCode).toBe(401);
  });
});
