import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { fakeOutbox } from '../src/lib/email';
import { hashPin } from '../src/lib/password';
import { prismaAdmin } from '../src/lib/prisma';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
const PREFIX = 'pw-';
const STAFF_PREFIX = 'Password Akun ';
const PASSWORD = 'rahasia-kuat-2026';
let ip = 0;

function setCookies(response: { headers: Record<string, unknown> }): string[] {
  return ([] as string[]).concat((response.headers['set-cookie'] as string | string[] | undefined) ?? []);
}
const picker = (response: { headers: Record<string, unknown> }) =>
  setCookies(response).find((cookie) => cookie.startsWith('tenant_picker=ey'))?.split(';')[0];

describe('login username/email + password', () => {
  let app: TestApp;

  async function cleanFixtures() {
    const staff = await prismaAdmin.staff.findMany({ where: { name: { startsWith: STAFF_PREFIX } }, select: { id: true } });
    const staffIds = staff.map((member) => member.id);
    const links = await prismaAdmin.staffIdentity.findMany({ where: { staffId: { in: staffIds } } });
    await prismaAdmin.handoffCode.deleteMany({ where: { staffId: { in: staffIds } } });
    await prismaAdmin.staffIdentity.deleteMany({ where: { staffId: { in: staffIds } } });
    await prismaAdmin.accountIdentity.deleteMany({
      where: { OR: [{ id: { in: links.map((link) => link.identityId) } }, { email: { startsWith: PREFIX } }] },
    });
    await prismaAdmin.refreshToken.deleteMany({ where: { userId: { in: staffIds } } });
    await prismaAdmin.staff.deleteMany({ where: { id: { in: staffIds } } });
  }

  beforeAll(async () => {
    process.env.FAKE_EMAIL_SENDER = 'true';
    resetEnvCache();
    app = await buildApp();
    await app.ready();
  });
  beforeEach(cleanFixtures);
  afterAll(async () => {
    await cleanFixtures();
    delete process.env.FAKE_EMAIL_SENDER;
    resetEnvCache();
    await app.close();
  });

  async function manager(role: 'MANAGER' | 'OWNER' | 'CASHIER' = 'MANAGER') {
    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug: 'kopisore' }, include: { stores: true } });
    return prismaAdmin.staff.create({
      data: {
        tenantId: tenant.id,
        storeId: tenant.stores[0]!.id,
        name: `${STAFF_PREFIX}${randomUUID().slice(0, 8)}`,
        role: role === 'OWNER' ? 'MANAGER' : role,
        pinHash: await hashPin('7395'),
      },
    });
  }

  function bearer(staff: Awaited<ReturnType<typeof manager>>) {
    return `Bearer ${app.jwt.sign({ sub: staff.id, tenantId: staff.tenantId, storeId: staff.storeId, name: staff.name, role: staff.role, sv: staff.sessionVersion })}`;
  }

  function central(url: string, payload: unknown, headers: Record<string, string> = {}) {
    return app.inject({
      method: 'POST',
      url,
      headers: { host: 'localhost', origin: 'http://localhost:3000', ...headers },
      payload: payload as Record<string, unknown>,
      remoteAddress: `10.88.0.${++ip % 250}`,
    });
  }

  function setPassword(staff: Awaited<ReturnType<typeof manager>>, body: Record<string, unknown>) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/auth/me/password',
      headers: { host: 'kopisore.localhost', authorization: bearer(staff) },
      payload: body,
    });
  }

  const lastCode = (to: string) => fakeOutbox().filter((message) => message.to === to).at(-1)!.text.match(/\b(\d{6})\b/)![1]!;
  const challenge = (response: { headers: Record<string, unknown> }) =>
    setCookies(response).find((cookie) => cookie.startsWith('auth_challenge='))!.split(';')[0]!;

  function me(staff: Awaited<ReturnType<typeof manager>>, url: string, body: Record<string, unknown>, cookie?: string) {
    return app.inject({
      method: 'POST',
      url,
      headers: { host: 'kopisore.localhost', authorization: bearer(staff), ...(cookie ? { cookie } : {}) },
      payload: body,
      remoteAddress: `10.89.0.${++ip % 250}`,
    });
  }

  /** OWNER/MANAGER lama (PIN) menambah email lewat kode lalu mengatur password; username lama diisi langsung (akun warisan). */
  async function verifiedAccount() {
    const staff = await manager();
    const username = `${PREFIX}${randomUUID().slice(0, 8)}`;
    const email = `${username}@example.com`;
    const sent = await me(staff, '/api/v1/auth/me/email/code', { email });
    expect(sent.statusCode).toBe(200);
    const confirmed = await me(staff, '/api/v1/auth/me/email/confirm', { email, code: lastCode(email) }, challenge(sent));
    expect(confirmed.statusCode).toBe(200);
    expect((await setPassword(staff, { password: PASSWORD })).statusCode).toBe(200);
    await prismaAdmin.accountIdentity.update({ where: { email }, data: { username } });
    return { staff: await prismaAdmin.staff.findUniqueOrThrow({ where: { id: staff.id } }), username, email };
  }

  it('OWNER lama menambah email terverifikasi lewat kode: identitas baru tertaut, kode tidak tersimpan', async () => {
    const staff = await manager();
    const email = `${PREFIX}${randomUUID().slice(0, 8)}@Example.com`;
    const sent = await me(staff, '/api/v1/auth/me/email/code', { email });
    expect(sent.statusCode).toBe(200);
    const code = lastCode(email.toLowerCase());
    const wrong = await me(staff, '/api/v1/auth/me/email/confirm', { email, code: code === '000000' ? '111111' : '000000' }, challenge(sent));
    expect(wrong.statusCode).toBe(400);
    expect(await prismaAdmin.staffIdentity.count({ where: { staffId: staff.id } })).toBe(0);
    const confirmed = await me(staff, '/api/v1/auth/me/email/confirm', { email, code }, challenge(sent));
    expect(confirmed.statusCode).toBe(200);
    const identity = await prismaAdmin.accountIdentity.findUniqueOrThrow({ where: { email: email.toLowerCase() } });
    expect(identity).toMatchObject({ emailVerified: true, passwordHash: null });
    expect(await prismaAdmin.staffIdentity.count({ where: { staffId: staff.id, identityId: identity.id } })).toBe(1);
    expect(JSON.stringify(await prismaAdmin.verificationCode.findMany({ where: { email: email.toLowerCase() } }))).not.toContain(code);
  });

  it('password disimpan sebagai argon2id; mengganti password menaikkan session_version dan JWT lama ditolak', async () => {
    const { staff, email } = await verifiedAccount();
    const identity = await prismaAdmin.accountIdentity.findUniqueOrThrow({ where: { email } });
    expect(identity.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    const oldToken = bearer(staff);
    const changed = await setPassword(staff, { currentPassword: PASSWORD, password: 'password-baru-2027' });
    expect(changed.statusCode).toBe(200);
    expect((await prismaAdmin.staff.findUniqueOrThrow({ where: { id: staff.id } })).sessionVersion).toBe(staff.sessionVersion + 1);
    const after = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { host: 'kopisore.localhost', authorization: oldToken } });
    expect(after.statusCode).toBe(401);
  });

  it('hash bcrypt lama tetap bisa login dan diganti argon2id', async () => {
    const { username, email } = await verifiedAccount();
    const bcrypt = await import('bcryptjs');
    await prismaAdmin.accountIdentity.update({ where: { email }, data: { passwordHash: await bcrypt.hash(PASSWORD, 4) } });
    expect((await central('/api/v1/auth/password/login', { identifier: username, password: PASSWORD })).statusCode).toBe(200);
    expect((await prismaAdmin.accountIdentity.findUniqueOrThrow({ where: { email } })).passwordHash).toMatch(/^\$argon2id\$/);
  });

  it('login dengan username membuka pemilih usaha dengan cookie pemilih', async () => {
    const { username, staff } = await verifiedAccount();
    const response = await central('/api/v1/auth/password/login', { identifier: username.toUpperCase(), password: PASSWORD });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.redirectUrl).toBe('/pilih-tenant');
    const cookie = picker(response)!;
    const list = await app.inject({ method: 'GET', url: '/api/v1/auth/tenants', headers: { host: 'localhost', cookie } });
    expect(list.json().data.tenants).toEqual([expect.objectContaining({ slug: 'kopisore', roles: [{ staffId: staff.id, role: 'MANAGER' }] })]);
    const selected = await central('/api/v1/auth/select-tenant', { tenant: 'kopisore', staffId: staff.id, pin: '7395' }, { cookie });
    expect(selected.statusCode).toBe(200);
  });

  it('login dengan email terverifikasi berhasil', async () => {
    const { email } = await verifiedAccount();
    expect((await central('/api/v1/auth/password/login', { identifier: email, password: PASSWORD })).statusCode).toBe(200);
  });

  it('password salah dan akun tidak dikenal membalas pesan yang sama tanpa cookie', async () => {
    const { username } = await verifiedAccount();
    const wrong = await central('/api/v1/auth/password/login', { identifier: username, password: 'salah-sekali-123' });
    const unknown = await central('/api/v1/auth/password/login', { identifier: `${PREFIX}tidak-ada`, password: PASSWORD });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json().error.message).toBe(unknown.json().error.message);
    expect(picker(wrong)).toBeUndefined();
    expect(picker(unknown)).toBeUndefined();
  });

  it('mengunci akun setelah 5 password salah; password benar saat terkunci tetap ditolak', async () => {
    const { username } = await verifiedAccount();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await central('/api/v1/auth/password/login', { identifier: username, password: 'salah-sekali-123' })).statusCode).toBe(401);
    }
    const identity = await prismaAdmin.accountIdentity.findUniqueOrThrow({ where: { username } });
    expect(identity.failedPasswordAttempts).toBe(5);
    expect(identity.passwordLockedUntil!.getTime()).toBeGreaterThan(Date.now());
    const locked = await central('/api/v1/auth/password/login', { identifier: username, password: PASSWORD });
    expect(locked.statusCode).toBe(401);
    expect(locked.json().error.message).toContain('terkunci');
    expect(picker(locked)).toBeUndefined();
  });

  it('menolak login password dari Origin asing dan dari subdomain tenant', async () => {
    const { username } = await verifiedAccount();
    const foreign = await central('/api/v1/auth/password/login', { identifier: username, password: PASSWORD }, { origin: 'https://evil.example' });
    expect(foreign.statusCode).toBe(403);
    const tenantHost = await central('/api/v1/auth/password/login', { identifier: username, password: PASSWORD }, { host: 'kopisore.localhost' });
    expect(tenantHost.statusCode).toBe(400);
  });

  it('mengganti password wajib password saat ini yang benar', async () => {
    const { staff } = await verifiedAccount();
    const missing = await setPassword(staff, { password: 'password-baru-2027' });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error.details.field).toBe('currentPassword');
    expect((await setPassword(staff, { currentPassword: 'salah-sekali-123', password: 'password-baru-2027' })).statusCode).toBe(400);
    expect((await setPassword(staff, { currentPassword: PASSWORD, password: 'password-baru-2027' })).statusCode).toBe(200);
  });

  it.each([
    ['terlalu pendek', 'pendek1'],
    ['lebih dari 128 karakter', 'a'.repeat(129)],
    ['umum (daftar SecLists)', 'Password123'],
  ])('menolak password %s', async (_label, password) => {
    const { staff } = await verifiedAccount();
    const response = await setPassword(staff, { currentPassword: PASSWORD, password });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.details.field).toBe('password');
  });

  it('menerima password panjang tanpa angka atau simbol (tanpa aturan komposisi)', async () => {
    const { staff } = await verifiedAccount();
    expect((await setPassword(staff, { currentPassword: PASSWORD, password: 'kuda baterai staples benar' })).statusCode).toBe(200);
  });

  it('kasir tidak dapat membuat akun login', async () => {
    const cashier = await manager('CASHIER');
    expect((await setPassword(cashier, { password: PASSWORD })).statusCode).toBe(403);
    expect((await me(cashier, '/api/v1/auth/me/email/code', { email: `${PREFIX}kasir@example.com` })).statusCode).toBe(403);
  });

  it('lupa password: respons sama untuk email terdaftar atau tidak; tautan mengganti password sekali pakai dan mengakhiri sesi', async () => {
    const { email, username, staff } = await verifiedAccount();
    const outboxBefore = fakeOutbox().length;
    const unknown = await central('/api/v1/auth/password/forgot', { email: `${PREFIX}tidak-ada@example.com` });
    const known = await central('/api/v1/auth/password/forgot', { email });
    expect(unknown.statusCode).toBe(200);
    expect(known.json()).toEqual(unknown.json());
    expect(fakeOutbox().length).toBe(outboxBefore + 1);
    const token = fakeOutbox().at(-1)!.text.match(/atur-ulang-password\/([A-Za-z0-9_-]+)/)![1]!;
    expect(JSON.stringify(await prismaAdmin.accountToken.findMany({ where: { email } }))).not.toContain(token);
    const sessionVersion = (await prismaAdmin.staff.findUniqueOrThrow({ where: { id: staff.id } })).sessionVersion;

    const reset = await central('/api/v1/auth/password/reset', { token, password: 'password-baru-2027' });
    expect(reset.statusCode).toBe(200);
    expect((await prismaAdmin.staff.findUniqueOrThrow({ where: { id: staff.id } })).sessionVersion).toBe(sessionVersion + 1);
    expect((await central('/api/v1/auth/password/reset', { token, password: 'password-lain-2028' })).statusCode).toBe(400);
    expect((await central('/api/v1/auth/password/login', { identifier: username, password: PASSWORD })).statusCode).toBe(401);
    expect((await central('/api/v1/auth/password/login', { identifier: username, password: 'password-baru-2027' })).statusCode).toBe(200);
  });

  it('menolak tautan atur ulang yang kedaluwarsa', async () => {
    const { email } = await verifiedAccount();
    await central('/api/v1/auth/password/forgot', { email });
    const token = fakeOutbox().at(-1)!.text.match(/atur-ulang-password\/([A-Za-z0-9_-]+)/)![1]!;
    await prismaAdmin.accountToken.updateMany({ where: { email, purpose: 'PASSWORD_RESET', usedAt: null }, data: { expiresAt: new Date(Date.now() - 1_000) } });
    expect((await central('/api/v1/auth/password/reset', { token, password: 'password-baru-2027' })).statusCode).toBe(400);
  });

  it('permintaan atur ulang baru membatalkan tautan sebelumnya', async () => {
    const { email } = await verifiedAccount();
    await central('/api/v1/auth/password/forgot', { email });
    const first = fakeOutbox().at(-1)!.text.match(/atur-ulang-password\/([A-Za-z0-9_-]+)/)![1]!;
    await central('/api/v1/auth/password/forgot', { email });
    expect((await central('/api/v1/auth/password/reset', { token: first, password: 'password-baru-2027' })).statusCode).toBe(400);
  });

});
