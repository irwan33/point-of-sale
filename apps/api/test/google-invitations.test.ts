import { createHash, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { hashPin } from '../src/lib/password';
import { prismaAdmin } from '../src/lib/prisma';
import { storeRefreshToken } from '../src/lib/refresh-tokens';
import { FakeOidcProvider } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
type Role = 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN';
type StaffRow = { id: string; tenantId: string; storeId: string; name: string; role: Role; sessionVersion: number };
let ipCounter = 0;

describe('undangan dan pelepasan tautan Google', () => {
  let provider: FakeOidcProvider;
  let app: TestApp;
  let owner: StaffRow;
  let foreignStaff: StaffRow;
  let foreignTenantId = '';
  const createdStaff: string[] = [];
  const subs: string[] = [];

  beforeAll(async () => {
    provider = await FakeOidcProvider.start({
      clientId: 'fake-client',
      clientSecret: 'fake-secret',
      allowedRedirectUris: ['http://localhost:3000/api/v1/auth/google/callback'],
    });
    process.env.GOOGLE_ISSUER = provider.issuer;
    process.env.GOOGLE_CLIENT_ID = 'fake-client';
    process.env.GOOGLE_CLIENT_SECRET = 'fake-secret';
    process.env.GOOGLE_REDIRECT_URI = 'http://localhost:3000/api/v1/auth/google/callback';
    resetEnvCache();
    app = await buildApp();
    await app.ready();
    owner = await prismaAdmin.staff.findFirstOrThrow({
      where: { role: 'OWNER', isActive: true, tenant: { slug: 'kopisore' } },
    });
    const slug = `invite-${randomUUID().slice(0, 8)}`;
    foreignTenantId = (
      await prismaAdmin.tenant.create({ data: { name: 'Tenant Undangan Lain', slug, ownerName: 'Owner', status: 'TRIAL' } })
    ).id;
    const store = await prismaAdmin.store.create({ data: { tenantId: foreignTenantId, name: 'Toko Lain', slug } });
    foreignStaff = (await prismaAdmin.staff.create({
      data: { tenantId: foreignTenantId, storeId: store.id, name: 'Owner Lain', role: 'OWNER', pinHash: await hashPin('7395') },
    })) as StaffRow;
  });

  afterAll(async () => {
    await prismaAdmin.staffInvitation.deleteMany({ where: { staffId: { in: createdStaff } } });
    await prismaAdmin.handoffCode.deleteMany({ where: { staffId: { in: createdStaff } } });
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { staffId: { in: createdStaff } } });
    await prismaAdmin.googleIdentity.deleteMany({ where: { googleSub: { in: subs } } });
    await prismaAdmin.refreshToken.deleteMany({ where: { userId: { in: createdStaff } } });
    await prismaAdmin.auditLog.deleteMany({ where: { entityId: { in: createdStaff } } });
    await prismaAdmin.staff.deleteMany({ where: { id: { in: createdStaff } } });
    if (foreignTenantId) {
      await prismaAdmin.staffInvitation.deleteMany({ where: { staffId: foreignStaff.id } });
      await prismaAdmin.tenant.delete({ where: { id: foreignTenantId } });
    }
    await app.close();
    await provider.stop();
  });

  async function createStaff(role: Role, options: { email?: string; verified?: boolean } = {}) {
    const staff = await prismaAdmin.staff.create({
      data: {
        tenantId: owner.tenantId,
        storeId: owner.storeId,
        name: `Undangan ${role} ${randomUUID().slice(0, 6)}`,
        role,
        pinHash: await hashPin('7395'),
        email: options.email ?? null,
        emailVerifiedAt: options.verified ? new Date() : null,
      },
    });
    createdStaff.push(staff.id);
    return staff as StaffRow;
  }

  function bearer(staff: StaffRow, sv: number | null = staff.sessionVersion) {
    const payload = {
      sub: staff.id,
      tenantId: staff.tenantId,
      storeId: staff.storeId,
      name: staff.name,
      role: staff.role,
      ...(sv === null ? {} : { sv }),
    };
    return `Bearer ${app.jwt.sign(payload as never)}`;
  }

  function invite(actor: StaffRow, staffId: string, email: string) {
    return app.inject({
      method: 'POST',
      url: `/api/v1/staff/${staffId}/google-invitations`,
      headers: { host: 'kopisore.localhost', authorization: bearer(actor) },
      payload: { email },
    });
  }

  async function acceptWithGoogle(invitationUrl: string, email: string) {
    const sub = `invite-sub-${randomUUID().slice(0, 8)}`;
    subs.push(sub);
    provider.setClaims({ sub, email, emailVerified: true });
    const started = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/start?mode=INVITE&invitation=${tokenOf(invitationUrl)}`,
      headers: { host: 'localhost' },
      remoteAddress: `10.90.0.${++ipCounter}`,
    });
    expect(started.statusCode).toBe(302);
    const cookie = (started.headers['set-cookie'] as string).split(';')[0] ?? '';
    const authorization = new URL(started.headers.location ?? '');
    const redirect = await fetch(authorization, { redirect: 'manual' });
    const code = new URL(redirect.headers.get('location') ?? '').searchParams.get('code') ?? '';
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(authorization.searchParams.get('state') ?? '')}`,
      headers: { host: 'localhost', cookie },
    });
    return { response, sub };
  }

  function tokenOf(url: string) {
    const { pathname } = new URL(url);
    expect(pathname).toMatch(/^\/undangan\/[A-Za-z0-9_-]{43}$/);
    return pathname.slice('/undangan/'.length);
  }

  async function invitationRow(url: string) {
    return prismaAdmin.staffInvitation.findUniqueOrThrow({
      where: { tokenHash: createHash('sha256').update(tokenOf(url)).digest('hex') },
    });
  }

  async function expectRejectedAccept(staffId: string, url: string, email: string, reason: string) {
    const before = await invitationRow(url);
    const { response, sub } = await acceptWithGoogle(url, email);
    expect(response.statusCode).toBe(401);
    expect(response.json().error.message).toBe('Login Google gagal.');
    expect(response.headers.location).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { staffId } })).toBe(0);
    expect(await prismaAdmin.googleIdentity.count({ where: { googleSub: sub } })).toBe(0);
    expect(await prismaAdmin.handoffCode.count({ where: { staffId } })).toBe(0);
    expect((await invitationRow(url)).usedAt).toEqual(before.usedAt);
    const event = await prismaAdmin.authEvent.findFirstOrThrow({
      where: { eventType: 'GOOGLE_CALLBACK', outcome: 'FAILURE' },
      orderBy: { createdAt: 'desc' },
    });
    expect(event.metadata).toEqual({ reason });
  }

  it('akun password tanpa Google menerima undangan: Google ditambahkan ke identitas yang sama', async () => {
    const email = `pwlink-${randomUUID().slice(0, 6)}@example.com`;
    const manager = await createStaff('MANAGER');
    const identity = await prismaAdmin.googleIdentity.create({
      data: { email, emailVerified: false, name: 'Akun Password', username: `pwlink-${randomUUID().slice(0, 6)}`, passwordHash: 'x' },
    });
    await prismaAdmin.staffGoogleIdentity.create({ data: { tenantId: manager.tenantId, staffId: manager.id, identityId: identity.id } });
    const status = () =>
      app.inject({ method: 'GET', url: '/api/v1/auth/me/google', headers: { host: 'kopisore.localhost', authorization: bearer(manager) } });
    expect((await status()).json().data.linked).toBe(false);
    const created = await invite(owner, manager.id, email);
    expect(created.statusCode).toBe(200);
    const before = await prismaAdmin.googleIdentity.count();
    const { response, sub } = await acceptWithGoogle(created.json().data.url, email);
    expect(response.statusCode).toBe(302);
    expect(await prismaAdmin.googleIdentity.count()).toBe(before);
    const merged = await prismaAdmin.googleIdentity.findUniqueOrThrow({ where: { id: identity.id } });
    expect(merged).toMatchObject({ googleSub: sub, emailVerified: true });
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { staffId: manager.id } })).toBe(1);
    expect((await status()).json().data.linked).toBe(true);
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { staffId: manager.id } });
    await prismaAdmin.googleIdentity.delete({ where: { id: identity.id } });
  });

  it('menautkan MANAGER lewat undangan sebagai kontrol positif', async () => {
    const email = `manager-${randomUUID().slice(0, 6)}@example.com`;
    const manager = await createStaff('MANAGER');
    const created = await invite(owner, manager.id, email.toUpperCase());
    expect(created.statusCode).toBe(200);
    expect(created.headers['cache-control']).toBe('no-store');
    const { url, staffName, tenantName } = created.json().data;
    expect(staffName).toBe(manager.name);
    expect(tenantName).toBeTruthy();
    expect(Buffer.from(tokenOf(url), 'base64url').length).toBeGreaterThanOrEqual(16);
    const row = await invitationRow(url);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(72 * 60 * 60_000);
    expect(JSON.stringify(row)).not.toContain(tokenOf(url));

    const { response } = await acceptWithGoogle(url, email);
    expect(response.statusCode).toBe(302);
    expect(new URL(response.headers.location ?? '').hostname).toBe('kopisore.localhost');
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { staffId: manager.id } })).toBe(1);
    const updated = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: manager.id } });
    expect(updated.email).toBe(email);
    expect(updated.emailVerifiedAt).not.toBeNull();
    expect((await invitationRow(url)).usedAt).not.toBeNull();
    const actions = await prismaAdmin.auditLog.findMany({ where: { entityId: manager.id }, select: { action: true } });
    expect(actions.map((entry) => entry.action).sort()).toEqual(['GOOGLE_INVITATION_ACCEPTED', 'GOOGLE_INVITATION_CREATED']);
  });

  it('MANAGER menautkan Google ke dirinya sendiri dan GET /auth/me/google menampilkan status', async () => {
    const email = `self-${randomUUID().slice(0, 6)}@example.com`;
    const manager = await createStaff('MANAGER');
    const status = () =>
      app.inject({ method: 'GET', url: '/api/v1/auth/me/google', headers: { host: 'kopisore.localhost', authorization: bearer(manager) } });
    expect((await status()).json().data).toEqual({ linked: false, googleEmail: null, staffEmail: null });
    const created = await invite(manager, manager.id, email);
    expect(created.statusCode).toBe(200);
    expect((await status()).json().data).toEqual({ linked: false, googleEmail: null, staffEmail: email });
    expect((await acceptWithGoogle(created.json().data.url, email)).response.statusCode).toBe(302);
    expect((await status()).json().data).toEqual({ linked: true, googleEmail: email, staffEmail: email });
  });

  it('menolak undangan dengan email Google yang tidak cocok', async () => {
    const manager = await createStaff('MANAGER');
    const email = `match-${randomUUID().slice(0, 6)}@example.com`;
    const { url } = (await invite(owner, manager.id, email)).json().data;
    await expectRejectedAccept(manager.id, url, `other-${email}`, 'INVITATION_EMAIL_MISMATCH');
    const audit = await prismaAdmin.auditLog.count({ where: { entityId: manager.id, action: 'GOOGLE_INVITATION_REJECTED' } });
    expect(audit).toBe(1);
  });

  it('menolak undangan kedaluwarsa', async () => {
    const manager = await createStaff('MANAGER');
    const email = `expired-${randomUUID().slice(0, 6)}@example.com`;
    const { url } = (await invite(owner, manager.id, email)).json().data;
    await prismaAdmin.staffInvitation.update({
      where: { id: (await invitationRow(url)).id },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    await expectRejectedAccept(manager.id, url, email, 'INVITATION_INVALID');
  });

  it('menolak undangan yang dipakai dua kali', async () => {
    const manager = await createStaff('MANAGER');
    const email = `twice-${randomUUID().slice(0, 6)}@example.com`;
    const { url } = (await invite(owner, manager.id, email)).json().data;
    expect((await acceptWithGoogle(url, email)).response.statusCode).toBe(302);
    const replay = await acceptWithGoogle(url, email);
    expect(replay.response.statusCode).toBe(401);
    expect(replay.response.headers.location).toBeUndefined();
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { staffId: manager.id } })).toBe(1);
    expect(await prismaAdmin.googleIdentity.count({ where: { googleSub: replay.sub } })).toBe(0);
  });

  it('membatalkan undangan lama saat tautan baru dibuat', async () => {
    const manager = await createStaff('MANAGER');
    const email = `revoke-${randomUUID().slice(0, 6)}@example.com`;
    const first = (await invite(owner, manager.id, email)).json().data.url as string;
    const second = (await invite(owner, manager.id, email)).json().data.url as string;
    expect((await invitationRow(first)).revokedAt).not.toBeNull();
    await expectRejectedAccept(manager.id, first, email, 'INVITATION_INVALID');
    expect((await acceptWithGoogle(second, email)).response.statusCode).toBe(302);
  });

  it('menolak pembuatan undangan untuk staf tenant lain', async () => {
    const before = await prismaAdmin.staffInvitation.count();
    const response = await invite(owner, foreignStaff.id, 'foreign@example.com');
    expect(response.statusCode).toBe(404);
    expect(await prismaAdmin.staffInvitation.count()).toBe(before);
    expect((await prismaAdmin.staff.findUniqueOrThrow({ where: { id: foreignStaff.id } })).email).toBeNull();
  });

  it('menolak undangan yang staf tujuannya berada di tenant lain', async () => {
    const manager = await createStaff('MANAGER');
    const email = `cross-${randomUUID().slice(0, 6)}@example.com`;
    const { url } = (await invite(owner, manager.id, email)).json().data;
    await prismaAdmin.staffInvitation.update({
      where: { id: (await invitationRow(url)).id },
      data: { staffId: foreignStaff.id },
    });
    const { response, sub } = await acceptWithGoogle(url, email);
    expect(response.statusCode).toBe(401);
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { staffId: foreignStaff.id } })).toBe(0);
    expect(await prismaAdmin.googleIdentity.count({ where: { googleSub: sub } })).toBe(0);
    await prismaAdmin.staffInvitation.deleteMany({ where: { staffId: foreignStaff.id } });
  });

  it('menolak MANAGER mengundang OWNER', async () => {
    const manager = await createStaff('MANAGER');
    const response = await invite(manager, owner.id, 'owner-invite@example.com');
    expect(response.statusCode).toBe(403);
    expect(await prismaAdmin.staffInvitation.count({ where: { staffId: owner.id } })).toBe(0);
  });

  it('menolak undangan Google untuk CASHIER', async () => {
    const cashier = await createStaff('CASHIER');
    const response = await invite(owner, cashier.id, 'cashier@example.com');
    expect(response.statusCode).toBe(400);
    expect(await prismaAdmin.staffInvitation.count({ where: { staffId: cashier.id } })).toBe(0);
  });

  async function linkedManager(options: { verified: boolean }) {
    const email = `unlink-${randomUUID().slice(0, 6)}@example.com`;
    const manager = await createStaff('MANAGER', { email, verified: options.verified });
    const identity = await prismaAdmin.googleIdentity.create({
      data: { googleSub: `unlink-${manager.id}`, email, emailVerified: true, name: 'Unlink' },
    });
    subs.push(identity.googleSub!);
    await prismaAdmin.staffGoogleIdentity.create({
      data: { tenantId: manager.tenantId, staffId: manager.id, identityId: identity.id },
    });
    await storeRefreshToken({ type: 'STAFF', userId: manager.id, days: 30 });
    return manager;
  }

  function unlink(actor: StaffRow, staffId: string) {
    return app.inject({
      method: 'DELETE',
      url: `/api/v1/staff/${staffId}/google-identity`,
      headers: { host: 'kopisore.localhost', authorization: bearer(actor) },
    });
  }

  function me(authorization: string) {
    return app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { host: 'kopisore.localhost', authorization } });
  }

  it('menolak melepas tautan Google terakhir walau PIN tersedia', async () => {
    const manager = await linkedManager({ verified: false });
    const response = await unlink(owner, manager.id);
    expect(response.statusCode).toBe(409);
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { staffId: manager.id } })).toBe(1);
    expect((await prismaAdmin.staff.findUniqueOrThrow({ where: { id: manager.id } })).sessionVersion).toBe(1);
    expect(await prismaAdmin.refreshToken.count({ where: { userId: manager.id, revokedAt: null } })).toBe(1);
    expect((await me(bearer(manager))).statusCode).toBe(200);
  });

  it('melepas tautan bila email terverifikasi tersisa dan menolak JWT lama segera', async () => {
    const manager = await linkedManager({ verified: true });
    const oldToken = bearer(manager);
    expect((await me(oldToken)).statusCode).toBe(200);
    const response = await unlink(owner, manager.id);
    expect(response.statusCode).toBe(200);
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { staffId: manager.id } })).toBe(0);
    expect((await me(oldToken)).statusCode).toBe(401);
    expect(await prismaAdmin.refreshToken.count({ where: { userId: manager.id, revokedAt: null } })).toBe(0);
    const fresh = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: manager.id } });
    expect((await me(bearer(fresh as StaffRow))).statusCode).toBe(200);
  });

  it('menolak JWT tanpa klaim sv', async () => {
    expect((await me(bearer(owner, null))).statusCode).toBe(401);
    expect((await me(bearer(owner))).statusCode).toBe(200);
  });
});
