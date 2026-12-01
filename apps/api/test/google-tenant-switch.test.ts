import { createHash, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { hashPin } from '../src/lib/password';
import { prismaAdmin } from '../src/lib/prisma';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
const STAFF_PREFIX = 'Switch Google ';
const SUB_PREFIX = 'switch-';

function setCookies(response: { headers: Record<string, unknown> }): string[] {
  return ([] as string[]).concat((response.headers['set-cookie'] as string | string[] | undefined) ?? []);
}

describe('ganti usaha dari dashboard', () => {
  let app: TestApp;

  async function cleanFixtures() {
    const identities = await prismaAdmin.googleIdentity.findMany({
      where: { googleSub: { startsWith: SUB_PREFIX } },
      select: { id: true },
    });
    const identityIds = identities.map((identity) => identity.id);
    await prismaAdmin.handoffCode.deleteMany({ where: { identityId: { in: identityIds } } });
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { identityId: { in: identityIds } } });
    await prismaAdmin.googleIdentity.deleteMany({ where: { id: { in: identityIds } } });
    await prismaAdmin.staff.deleteMany({ where: { name: { startsWith: STAFF_PREFIX } } });
    await prismaAdmin.store.deleteMany({ where: { name: `${STAFF_PREFIX}Store` } });
  }

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });
  beforeEach(cleanFixtures);
  afterAll(async () => {
    await cleanFixtures();
    await app.close();
  });

  async function managerIn(slug: string, identityId?: string) {
    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug }, include: { stores: true } });
    const store =
      tenant.stores[0] ??
      (await prismaAdmin.store.create({
        data: { tenantId: tenant.id, name: `${STAFF_PREFIX}Store`, slug: `switch-${randomUUID().slice(0, 8)}` },
      }));
    const staff = await prismaAdmin.staff.create({
      data: {
        tenantId: tenant.id,
        storeId: store.id,
        name: `${STAFF_PREFIX}${randomUUID().slice(0, 8)}`,
        role: 'MANAGER',
        pinHash: await hashPin('7395'),
      },
    });
    if (identityId) {
      await prismaAdmin.staffGoogleIdentity.create({ data: { tenantId: tenant.id, staffId: staff.id, identityId } });
    }
    return staff;
  }

  async function identity() {
    const sub = `${SUB_PREFIX}${randomUUID()}`;
    return prismaAdmin.googleIdentity.create({
      data: { googleSub: sub, email: `${sub}@example.com`, emailVerified: true, name: 'Switch' },
    });
  }

  function bearer(staff: Awaited<ReturnType<typeof managerIn>>) {
    return `Bearer ${app.jwt.sign({
      sub: staff.id,
      tenantId: staff.tenantId,
      storeId: staff.storeId,
      name: staff.name,
      role: staff.role,
      sv: staff.sessionVersion,
    })}`;
  }

  function switchTenant(staff: Awaited<ReturnType<typeof managerIn>>, host = 'kopisore.localhost') {
    return app.inject({ method: 'POST', url: '/api/v1/auth/google/switch', headers: { host, authorization: bearer(staff) } });
  }

  function resume(url: string, host = 'localhost') {
    const parsed = new URL(url);
    return app.inject({ method: 'GET', url: `${parsed.pathname}${parsed.search}`, headers: { host } });
  }

  it('membuka pemilih usaha di domain pusat tanpa login Google ulang dan menampilkan semua usaha milik identitas', async () => {
    const google = await identity();
    const current = await managerIn('kopisore', google.id);
    await managerIn('dapur-mama', google.id);
    const switched = await switchTenant(current);
    expect(switched.statusCode).toBe(200);
    const url = new URL(switched.json().data.redirectUrl);
    expect(url.origin).toBe('http://localhost:3000');
    expect(url.pathname).toBe('/api/v1/auth/google/resume');
    const code = url.searchParams.get('code') ?? '';
    const row = await prismaAdmin.handoffCode.findUniqueOrThrow({
      where: { codeHash: createHash('sha256').update(code).digest('hex') },
    });
    expect(row).toMatchObject({ purpose: 'TENANT_SWITCH', identityId: google.id, staffId: current.id, usedAt: null });
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(60_000);

    const resumed = await resume(url.toString());
    expect(resumed.statusCode).toBe(302);
    expect(resumed.headers.location).toBe('/pilih-tenant?dari=kopisore');
    expect(resumed.headers['referrer-policy']).toBe('no-referrer');
    const picker = setCookies(resumed).find((cookie) => cookie.startsWith('tenant_picker='));
    expect(picker).toContain('HttpOnly');
    expect(picker).not.toContain('Domain=');
    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/google/tenants',
      headers: { host: 'localhost', cookie: picker!.split(';')[0]! },
    });
    expect(list.json().data.tenants.map((tenant: { slug: string }) => tenant.slug).sort()).toEqual(['dapur-mama', 'kopisore']);
  });

  it('menolak kode ganti usaha yang dipakai dua kali tanpa cookie pemilih', async () => {
    const google = await identity();
    const switched = await switchTenant(await managerIn('kopisore', google.id));
    expect((await resume(switched.json().data.redirectUrl)).statusCode).toBe(302);
    const replay = await resume(switched.json().data.redirectUrl);
    expect(replay.headers.location).toBe('/auth/error?alasan=tautan_tidak_valid');
    expect(setCookies(replay).some((cookie) => cookie.startsWith('tenant_picker=ey'))).toBe(false);
  });

  it('menolak kode ganti usaha yang ditukar di subdomain tenant', async () => {
    const google = await identity();
    const switched = await switchTenant(await managerIn('kopisore', google.id));
    const response = await resume(switched.json().data.redirectUrl, 'kopisore.localhost');
    expect(response.headers.location).toMatch(/^\/auth\/error\?alasan=/);
    expect(setCookies(response).some((cookie) => cookie.startsWith('tenant_picker=ey'))).toBe(false);
  });

  it('menolak kode ganti usaha setelah tautan Google staf dilepas', async () => {
    const google = await identity();
    const staff = await managerIn('kopisore', google.id);
    const switched = await switchTenant(staff);
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { staffId: staff.id } });
    const response = await resume(switched.json().data.redirectUrl);
    expect(response.headers.location).toMatch(/^\/auth\/error\?alasan=/);
    expect(setCookies(response).some((cookie) => cookie.startsWith('tenant_picker=ey'))).toBe(false);
  });

  it('menolak ganti usaha untuk staf yang belum tertaut Google', async () => {
    const response = await switchTenant(await managerIn('kopisore'));
    expect(response.statusCode).toBe(403);
    expect(response.json().error.message).toContain('Tautkan akun Google');
  });

  it('menolak ganti usaha tanpa sesi', async () => {
    const response = await app.inject({ method: 'POST', url: '/api/v1/auth/google/switch', headers: { host: 'kopisore.localhost' } });
    expect(response.statusCode).toBe(401);
  });

  it('menolak sesi tenant lain yang dikirim ke subdomain berbeda', async () => {
    const google = await identity();
    const response = await switchTenant(await managerIn('kopisore', google.id), 'dapur-mama.localhost');
    expect(response.statusCode).toBeGreaterThanOrEqual(400);
    expect(await prismaAdmin.handoffCode.count({ where: { identityId: google.id } })).toBe(0);
  });
});
