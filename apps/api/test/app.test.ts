import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

let app: TestApp;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

describe('API basics', () => {
  it('returns a health check envelope', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/health',
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      success: boolean;
      data: { status: string; timestamp: string };
    }>();
    expect(body.success).toBe(true);
    expect(body.data.status).toBe('ok');
    expect(typeof body.data.timestamp).toBe('string');
  });

  it('returns a consistent 404 envelope', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/tidak-ada',
    });

    expect(response.statusCode).toBe(404);
    const body = response.json<{
      success: boolean;
      error: { code: string; message: string };
    }>();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('rejects protected routes without a token', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/orders',
    });

    expect(response.statusCode).toBe(401);
    const body = response.json<{
      success: boolean;
      error: { code: string };
    }>();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns validation errors for invalid login payloads', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/staff/login',
      payload: {
        staffId: 'bukan-uuid',
        pin: '12',
      },
    });

    expect(response.statusCode).toBe(400);
    const body = response.json<{
      success: boolean;
      error: { code: string; details: unknown };
    }>();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details).toBeTruthy();
  });
});
