import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { prismaAdmin } from '../src/lib/prisma';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

describe('API pendukung halaman pusat', () => {
  let app: TestApp;
  const draftIds: string[] = [];
  let ip = 0;

  beforeAll(async () => {
    resetEnvCache();
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await prismaAdmin.registrationDraft.deleteMany({ where: { id: { in: draftIds } } });
    await app.close();
  });

  const get = (url: string, cookie?: string, host = 'localhost') =>
    app.inject({
      method: 'GET',
      url,
      headers: { host, ...(cookie ? { cookie } : {}) },
      remoteAddress: `10.98.0.${++ip}`,
    });

  async function draft(data: { consumedAt?: Date; expiresAt?: Date; verified?: boolean } = {}) {
    const token = randomBytes(32).toString('base64url');
    const row = await prismaAdmin.registrationDraft.create({
      data: {
        tokenHash: sha(token),
        email: `draft-${randomUUID().slice(0, 6)}@example.com`,
        expiresAt: data.expiresAt ?? new Date(Date.now() + 60_000),
        consumedAt: data.consumedAt ?? null,
        // Draf baru tampil di /daftar/usaha hanya setelah kode email benar (Langkah 2).
        data: { account: { email: 'x', passwordHash: 'x', ...(data.verified === false ? {} : { verifiedAt: new Date().toISOString() }) } },
      },
    });
    draftIds.push(row.id);
    return { token, row };
  }

  it('mengembalikan email draf aktif dari cookie registration_draft', async () => {
    const { token, row } = await draft();
    const response = await get('/api/v1/public/register/draft', `registration_draft=${token}`);
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json().data).toEqual({ email: row.email });
  });

  it.each([
    ['tanpa cookie', async () => undefined],
    ['draf kedaluwarsa', async () => `registration_draft=${(await draft({ expiresAt: new Date(Date.now() - 1000) })).token}`],
    ['draf sudah dipakai', async () => `registration_draft=${(await draft({ consumedAt: new Date() })).token}`],
    ['draf belum diverifikasi kode', async () => `registration_draft=${(await draft({ verified: false })).token}`],
    ['token tidak dikenal', async () => `registration_draft=${randomBytes(32).toString('base64url')}`],
  ])('menolak draf %s dengan 404', async (_label, cookie) => {
    expect((await get('/api/v1/public/register/draft', await cookie())).statusCode).toBe(404);
  });

  it.each([
    ['kopisore', { available: false, reason: 'taken' }],
    ['admin', { available: false, reason: 'reserved' }],
    ['Kopi-Baru', { available: false, reason: 'invalid' }],
    ['-awal', { available: false, reason: 'invalid' }],
    ['ab', { available: false, reason: 'invalid' }],
    ['kopi..baru', { available: false, reason: 'invalid' }],
    [`usaha-${randomUUID().slice(0, 8)}`, { available: true }],
  ])('memeriksa slug %s', async (slug, expected) => {
    const response = await get(`/api/v1/public/register/slug?slug=${encodeURIComponent(slug)}`);
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual(expected);
  });

  it('melayani endpoint pusat di host auth produksi tanpa konteks tenant', async () => {
    const { token } = await draft();
    expect((await get('/api/v1/public/register/draft', `registration_draft=${token}`, 'auth.localhost')).statusCode).toBe(200);
  });
});
