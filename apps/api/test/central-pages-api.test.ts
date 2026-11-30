import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { hashPin } from '../src/lib/password';
import { prismaAdmin } from '../src/lib/prisma';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

describe('API pendukung halaman pusat', () => {
  let app: TestApp;
  let owner: { id: string; tenantId: string; storeId: string };
  const staffIds: string[] = [];
  const draftIds: string[] = [];
  let ip = 0;

  beforeAll(async () => {
    resetEnvCache();
    app = await buildApp();
    await app.ready();
    owner = await prismaAdmin.staff.findFirstOrThrow({
      where: { role: 'OWNER', isActive: true, tenant: { slug: 'kopisore' } },
    });
  });

  afterAll(async () => {
    await prismaAdmin.staffInvitation.deleteMany({ where: { staffId: { in: staffIds } } });
    await prismaAdmin.staff.deleteMany({ where: { id: { in: staffIds } } });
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

  async function draft(data: { consumedAt?: Date; expiresAt?: Date } = {}) {
    const token = randomBytes(32).toString('base64url');
    const row = await prismaAdmin.registrationDraft.create({
      data: {
        tokenHash: sha(token),
        email: `draft-${randomUUID().slice(0, 6)}@example.com`,
        expiresAt: data.expiresAt ?? new Date(Date.now() + 60_000),
        consumedAt: data.consumedAt ?? null,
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

  async function invitation(data: { usedAt?: Date; revokedAt?: Date; expiresAt?: Date; isActive?: boolean } = {}) {
    const staff = await prismaAdmin.staff.create({
      data: {
        tenantId: owner.tenantId,
        storeId: owner.storeId,
        name: `Undangan ${randomUUID().slice(0, 6)}`,
        role: 'MANAGER',
        pinHash: await hashPin('7395'),
        isActive: data.isActive ?? true,
      },
    });
    staffIds.push(staff.id);
    const token = randomBytes(32).toString('base64url');
    await prismaAdmin.staffInvitation.create({
      data: {
        tenantId: owner.tenantId,
        staffId: staff.id,
        email: `${staff.id.slice(0, 8)}@example.com`,
        role: 'MANAGER',
        tokenHash: sha(token),
        createdByStaffId: owner.id,
        expiresAt: data.expiresAt ?? new Date(Date.now() + 60_000),
        usedAt: data.usedAt ?? null,
        revokedAt: data.revokedAt ?? null,
      },
    });
    return { token, staff };
  }

  it('menampilkan nama tenant, staf, dan email undangan aktif tanpa mengonsumsinya', async () => {
    const { token, staff } = await invitation();
    const response = await get(`/api/v1/public/invitations/${token}`);
    expect(response.statusCode).toBe(200);
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json().data).toMatchObject({
      tenantName: expect.any(String),
      staffName: staff.name,
      email: `${staff.id.slice(0, 8)}@example.com`,
      role: 'MANAGER',
    });
    const row = await prismaAdmin.staffInvitation.findUniqueOrThrow({ where: { tokenHash: sha(token) } });
    expect(row.usedAt).toBeNull();
  });

  it.each([
    ['kedaluwarsa', { expiresAt: new Date(Date.now() - 1000) }],
    ['sudah dipakai', { usedAt: new Date() }],
    ['dicabut', { revokedAt: new Date() }],
    ['staf nonaktif', { isActive: false }],
  ])('menolak undangan %s dengan 404', async (_label, data) => {
    const { token } = await invitation(data);
    expect((await get(`/api/v1/public/invitations/${token}`)).statusCode).toBe(404);
  });

  it.each(['token-tidak-dikenal-yang-cukup-panjang', 'pendek', 'a%2Fb'])('menolak token %s dengan 404', async (token) => {
    expect((await get(`/api/v1/public/invitations/${token}`)).statusCode).toBe(404);
  });

  it('melayani endpoint pusat di host auth produksi tanpa konteks tenant', async () => {
    const { token } = await invitation();
    expect((await get(`/api/v1/public/invitations/${token}`, undefined, 'auth.localhost')).statusCode).toBe(200);
  });
});
