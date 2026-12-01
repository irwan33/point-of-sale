import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
const CENTRAL_ORIGIN = 'http://localhost:3000';
const INVITATION = 'A'.repeat(43);
let ip = 0;

// Semua endpoint pusat yang mengubah data: /daftar/usaha, /pilih-tenant, dan /undangan (Konfirmasi -> start INVITE).
const endpoints = [
  {
    name: 'POST /public/register/google (/daftar/usaha)',
    request: { method: 'POST', url: '/api/v1/public/register/google', payload: { name: 'Origin Null' } },
  },
  {
    name: 'POST /auth/google/select-tenant (/pilih-tenant)',
    request: {
      method: 'POST',
      url: '/api/v1/auth/google/select-tenant',
      payload: { tenant: 'kopisore', staffId: '00000000-0000-4000-8000-000000000000', pin: '7395' },
    },
  },
  {
    name: 'GET /auth/google/start?mode=INVITE (/undangan)',
    request: { method: 'GET', url: `/api/v1/auth/google/start?mode=INVITE&invitation=${INVITATION}` },
  },
  { name: 'GET /auth/google/start?mode=LOGIN', request: { method: 'GET', url: '/api/v1/auth/google/start?mode=LOGIN' } },
  { name: 'GET /auth/google/start?mode=REGISTER', request: { method: 'GET', url: '/api/v1/auth/google/start?mode=REGISTER' } },
] as const;

describe('pemeriksaan Origin di app pusat', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => app.close());

  function send(endpoint: (typeof endpoints)[number], origin: string) {
    const { request } = endpoint;
    return app.inject({
      ...request,
      headers: { host: 'localhost', origin },
      remoteAddress: `10.97.0.${++ip}`,
    } as InjectOptions);
  }

  it.each(endpoints)('menolak Origin: null pada $name tanpa efek samping', async (endpoint) => {
    const before = await prismaAdmin.oAuthTransaction.count();
    const response = await send(endpoint, 'null');
    expect(response.statusCode).toBe(403);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(await prismaAdmin.oAuthTransaction.count()).toBe(before);
  });

  it.each(endpoints)('Origin pusat lolos pemeriksaan Origin pada $name (kontrol)', async (endpoint) => {
    expect((await send(endpoint, CENTRAL_ORIGIN)).statusCode).not.toBe(403);
  });

  it('Origin: null di /pilih-tenant ditolak 403 juga untuk navigasi browser, tanpa redirect sesi', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/google/select-tenant',
      headers: { host: 'localhost', origin: 'null', accept: 'text/html' },
      payload: { tenant: 'kopisore', staffId: '00000000-0000-4000-8000-000000000000', pin: '7395' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.headers.location).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
  });
});
