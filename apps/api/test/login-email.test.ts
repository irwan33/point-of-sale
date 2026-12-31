import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { hashPassword } from '../src/lib/account-password';
import { hashPin } from '../src/lib/password';
import { prismaAdmin } from '../src/lib/prisma';
import { createTenant } from '../src/lib/tenant-provisioning';
import { cookieJar, cookiesOf, lastCode, messagesTo } from './helpers/auth-flow';
import { deleteTenants } from './helpers/delete-tenants';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
const PREFIX = 'login-email-';
const STAFF_PREFIX = 'Login Email ';
const PASSWORD = 'rahasia-masuk-2026';
let ip = 0;

describe('login email + password + kode, atur password, pemilih usaha, MANAGER', () => {
  let app: TestApp;

  async function cleanFixtures() {
    const staff = await prismaAdmin.staff.findMany({ where: { name: { startsWith: STAFF_PREFIX } }, select: { id: true } });
    const staffIds = staff.map((member) => member.id);
    await prismaAdmin.handoffCode.deleteMany({ where: { staffId: { in: staffIds } } });
    await prismaAdmin.staffIdentity.deleteMany({ where: { staffId: { in: staffIds } } });
    await prismaAdmin.refreshToken.deleteMany({ where: { userId: { in: staffIds } } });
    await prismaAdmin.staff.deleteMany({ where: { id: { in: staffIds } } });
    await prismaAdmin.accountIdentity.deleteMany({ where: { email: { startsWith: PREFIX } } });
    await prismaAdmin.verificationCode.deleteMany({ where: { email: { startsWith: PREFIX } } });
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

  function central(url: string, payload: unknown, cookie?: string) {
    return app.inject({
      method: 'POST',
      url,
      headers: { host: 'localhost', origin: 'http://localhost:3000', ...(cookie ? { cookie } : {}) },
      payload: payload as Record<string, unknown>,
      remoteAddress: `10.77.${Math.floor(++ip / 250)}.${(ip % 250) + 1}`,
    });
  }

  async function staffIn(slug: string, role: 'OWNER' | 'MANAGER' | 'CASHIER' = 'MANAGER') {
    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug }, include: { stores: true } });
    return prismaAdmin.staff.create({
      data: {
        tenantId: tenant.id,
        storeId: tenant.stores[0]!.id,
        name: `${STAFF_PREFIX}${randomUUID().slice(0, 8)}`,
        role,
        pinHash: await hashPin('7395'),
      },
    });
  }

  /** Akun email berpassword tertaut ke satu atau lebih staf. */
  async function account(slugs: string[] = ['kopisore']) {
    const email = `${PREFIX}${randomUUID().slice(0, 8)}@example.com`;
    const identity = await prismaAdmin.accountIdentity.create({
      data: { email, emailVerified: true, name: 'Login', passwordHash: await hashPassword(PASSWORD) },
    });
    const staff = [];
    for (const slug of slugs) {
      const member = await staffIn(slug);
      await prismaAdmin.staffIdentity.create({ data: { tenantId: member.tenantId, staffId: member.id, identityId: identity.id } });
      staff.push(member);
    }
    return { email, identity, staff };
  }

  function bearer(staff: { id: string; tenantId: string; storeId: string; name: string; role: 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN'; sessionVersion: number }) {
    return `Bearer ${app.jwt.sign({ sub: staff.id, tenantId: staff.tenantId, storeId: staff.storeId, name: staff.name, role: staff.role, sv: staff.sessionVersion })}`;
  }

  it('email + password benar -> kode -> pemilih usaha -> PIN -> handoff ke subdomain', async () => {
    const { email, staff } = await account();
    const login = await central('/api/v1/auth/login', { email: email.toUpperCase(), password: PASSWORD });
    expect(login.statusCode).toBe(200);
    expect(login.json().data).toEqual({ sent: true });
    expect(cookiesOf(login).auth_challenge).toBeTruthy();
    expect(cookiesOf(login).tenant_picker).toBeUndefined();
    const verify = await central('/api/v1/auth/login/verify', { email, code: lastCode(email) }, cookieJar(login));
    expect(verify.statusCode).toBe(200);
    expect(verify.json().data.redirectUrl).toBe('/pilih-tenant');
    const cookie = cookieJar(login, verify);
    expect(cookie).not.toContain('auth_challenge');
    const list = await app.inject({ method: 'GET', url: '/api/v1/auth/tenants', headers: { host: 'localhost', cookie } });
    expect(list.json().data.tenants).toEqual([expect.objectContaining({ slug: 'kopisore', roles: [{ staffId: staff[0]!.id, role: 'MANAGER' }] })]);
    const selected = await central('/api/v1/auth/select-tenant', { tenant: 'kopisore', staffId: staff[0]!.id, pin: '7395' }, cookie);
    expect(selected.statusCode).toBe(200);
    expect(selected.json().data.redirectUrl).toMatch(/^http:\/\/kopisore\.localhost(:\d+)?\/api\/v1\/auth\/handoff\?code=/);
  });

  it('password salah: pesan umum, tidak ada email, tidak ada cookie', async () => {
    const { email } = await account();
    const before = messagesTo(email).length;
    const response = await central('/api/v1/auth/login', { email, password: 'password-salah-99' });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.message).toBe('Email atau password salah.');
    expect(messagesTo(email).length).toBe(before);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('email tidak dikenal: respons identik dengan password salah dan waktu mirip (hash palsu)', async () => {
    const { email } = await account();
    const unknown = `${PREFIX}tidak-ada-${randomUUID().slice(0, 6)}@example.com`;
    const time = async (body: Record<string, string>) => {
      const started = performance.now();
      const response = await central('/api/v1/auth/login', body);
      return { response, ms: performance.now() - started };
    };
    const wrong: number[] = [];
    const missing: number[] = [];
    let last: { wrong?: Awaited<ReturnType<typeof central>>; missing?: Awaited<ReturnType<typeof central>> } = {};
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const a = await time({ email, password: 'password-salah-99' });
      const b = await time({ email: unknown, password: 'password-salah-99' });
      wrong.push(a.ms);
      missing.push(b.ms);
      last = { wrong: a.response, missing: b.response };
    }
    expect(last.missing!.statusCode).toBe(last.wrong!.statusCode);
    expect(last.missing!.json()).toEqual(last.wrong!.json());
    expect(messagesTo(unknown)).toHaveLength(0);
    const median = (values: number[]) => [...values].sort((x, y) => x - y)[1]!;
    // Tanpa hash palsu, email tak dikenal membalas jauh lebih cepat (tanpa argon2).
    expect(median(missing)).toBeGreaterThan(median(wrong) * 0.5);
  });

  it('pemilih usaha: akun dengan dua usaha melihat keduanya', async () => {
    const second = `login-email-${randomUUID().slice(0, 8)}`;
    const plan = await prismaAdmin.plan.findUniqueOrThrow({ where: { code: 'USAHA' } });
    await prismaAdmin.$transaction((tx) => createTenant(tx, { name: 'Usaha Kedua', slug: second, ownerName: 'Pemilik', planId: plan.id }));
    const { email } = await account(['kopisore', second]);
    const login = await central('/api/v1/auth/login', { email, password: PASSWORD });
    const verify = await central('/api/v1/auth/login/verify', { email, code: lastCode(email) }, cookieJar(login));
    const list = await app.inject({ method: 'GET', url: '/api/v1/auth/tenants', headers: { host: 'localhost', cookie: cookieJar(login, verify) } });
    expect(list.json().data.tenants.map((tenant: { slug: string }) => tenant.slug).sort()).toEqual([second, 'kopisore'].sort());
    await deleteTenants({ slug: second });
  });

  it('lupa password: respons sama untuk email terdaftar atau tidak; kode hanya ke akun yang ada', async () => {
    const { email } = await account();
    const unknown = `${PREFIX}tidak-ada-${randomUUID().slice(0, 6)}@example.com`;
    const known = await central('/api/v1/auth/password/forgot', { email });
    const missing = await central('/api/v1/auth/password/forgot', { email: unknown });
    expect(missing.statusCode).toBe(known.statusCode);
    expect(missing.json()).toEqual(known.json());
    expect(Object.keys(cookiesOf(missing))).toEqual(Object.keys(cookiesOf(known)));
    expect(messagesTo(email).at(-1)!.subject).toBe('Kode atur password UbyKasir');
    expect(messagesTo(unknown)).toHaveLength(0);
  });

  it('atur password dengan kode: password lama ditolak, baru diterima, session_version naik, JWT lama ditolak', async () => {
    const { email, staff } = await account();
    const oldToken = bearer(staff[0]!);
    const forgot = await central('/api/v1/auth/password/forgot', { email });
    const common = await central('/api/v1/auth/password/reset', { email, code: lastCode(email), password: 'password123' }, cookieJar(forgot));
    expect(common.statusCode).toBe(400);
    expect(common.json().error.details).toEqual({ field: 'password' });
    const reset = await central('/api/v1/auth/password/reset', { email, code: lastCode(email), password: 'password-baru-2027' }, cookieJar(forgot));
    expect(reset.statusCode).toBe(200);
    expect((await prismaAdmin.staff.findUniqueOrThrow({ where: { id: staff[0]!.id } })).sessionVersion).toBe(staff[0]!.sessionVersion + 1);
    const me = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { host: 'kopisore.localhost', authorization: oldToken } });
    expect(me.statusCode).toBe(401);
    expect((await central('/api/v1/auth/login', { email, password: PASSWORD })).statusCode).toBe(401);
    expect((await central('/api/v1/auth/login', { email, password: 'password-baru-2027' })).statusCode).toBe(200);
  });

  it('kunci progresif login email: 5 password salah mengunci, password benar saat terkunci tetap ditolak tanpa email', async () => {
    const { email } = await account();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await central('/api/v1/auth/login', { email, password: 'password-salah-99' })).statusCode).toBe(401);
    }
    const before = messagesTo(email).length;
    const locked = await central('/api/v1/auth/login', { email, password: PASSWORD });
    expect(locked.statusCode).toBe(401);
    expect(locked.json().error.message).toContain('terkunci');
    expect(messagesTo(email).length).toBe(before);
  });

  it('login dan atur password ditolak dari subdomain tenant dan Origin asing', async () => {
    const { email } = await account();
    const tenantHost = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { host: 'kopisore.localhost' },
      payload: { email, password: PASSWORD },
    });
    expect(tenantHost.statusCode).toBe(400);
    const foreign = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password/forgot',
      headers: { host: 'localhost', origin: 'https://evil.example' },
      payload: { email },
    });
    expect(foreign.statusCode).toBe(403);
  });

  describe('akun MANAGER dibuat OWNER dengan email', () => {
    async function createStaff(actor: Awaited<ReturnType<typeof staffIn>>, body: Record<string, unknown>) {
      return app.inject({
        method: 'POST',
        url: '/api/v1/staff',
        headers: { host: 'kopisore.localhost', authorization: bearer(actor) },
        payload: { name: `${STAFF_PREFIX}${randomUUID().slice(0, 6)}`, pin: '7395', ...body },
      });
    }

    it('OWNER membuat MANAGER dengan email -> manajer atur password lewat kode -> login -> pemilih usaha', async () => {
      const owner = await staffIn('kopisore', 'OWNER');
      const email = `${PREFIX}manajer-${randomUUID().slice(0, 6)}@example.com`;
      const created = await createStaff(owner, { role: 'MANAGER', email });
      expect(created.statusCode).toBe(200);
      const manager = created.json().data as { id: string };
      expect(messagesTo(email).at(-1)!.text).toContain('/lupa-password');
      const identity = await prismaAdmin.accountIdentity.findUniqueOrThrow({ where: { email } });
      expect(identity.passwordHash).toBeNull();
      // Belum berpassword: login ditolak dengan pesan umum.
      expect((await central('/api/v1/auth/login', { email, password: PASSWORD })).statusCode).toBe(401);
      const forgot = await central('/api/v1/auth/password/forgot', { email });
      const reset = await central('/api/v1/auth/password/reset', { email, code: lastCode(email), password: PASSWORD }, cookieJar(forgot));
      expect(reset.statusCode).toBe(200);
      const login = await central('/api/v1/auth/login', { email, password: PASSWORD });
      const verify = await central('/api/v1/auth/login/verify', { email, code: lastCode(email) }, cookieJar(login));
      const list = await app.inject({ method: 'GET', url: '/api/v1/auth/tenants', headers: { host: 'localhost', cookie: cookieJar(login, verify) } });
      expect(list.json().data.tenants).toEqual([expect.objectContaining({ slug: 'kopisore', roles: [{ staffId: manager.id, role: 'MANAGER' }] })]);
    });

    it('MANAGER tidak punya izin kelola staf (belum ada keputusan memberi izin); email untuk OWNER ditolak', async () => {
      const managerActor = await staffIn('kopisore', 'MANAGER');
      const email = `${PREFIX}x-${randomUUID().slice(0, 6)}@example.com`;
      expect((await createStaff(managerActor, { role: 'MANAGER', email })).statusCode).toBe(403);
      expect((await createStaff(managerActor, { role: 'CASHIER', email })).statusCode).toBe(403);
      const owner = await staffIn('kopisore', 'OWNER');
      expect((await createStaff(owner, { role: 'OWNER', email })).statusCode).toBe(400);
      expect(await prismaAdmin.accountIdentity.count({ where: { email } })).toBe(0);
    });

    it.each(['CASHIER', 'KITCHEN'] as const)('OWNER membuat %s dengan email -> atur password lewat kode -> login -> pemilih usaha -> PIN -> handoff', async (role) => {
      {
        const actor = await staffIn('kopisore', 'OWNER');
        const email = `${PREFIX}${role.toLowerCase()}-${randomUUID().slice(0, 6)}@example.com`;
        const created = await createStaff(actor, { role, email });
        expect(created.statusCode, JSON.stringify(created.json())).toBe(200);
        const member = created.json().data as { id: string };
        expect(messagesTo(email).at(-1)!.text).toContain('/lupa-password');
        const forgot = await central('/api/v1/auth/password/forgot', { email });
        const reset = await central('/api/v1/auth/password/reset', { email, code: lastCode(email), password: PASSWORD }, cookieJar(forgot));
        expect(reset.statusCode).toBe(200);
        const login = await central('/api/v1/auth/login', { email, password: PASSWORD });
        const verify = await central('/api/v1/auth/login/verify', { email, code: lastCode(email) }, cookieJar(login));
        const cookie = cookieJar(login, verify);
        const list = await app.inject({ method: 'GET', url: '/api/v1/auth/tenants', headers: { host: 'localhost', cookie } });
        expect(list.json().data.tenants).toEqual([expect.objectContaining({ slug: 'kopisore', roles: [{ staffId: member.id, role }] })]);
        // PIN tetap diminta: PIN salah ditolak, PIN benar menghasilkan handoff.
        expect((await central('/api/v1/auth/select-tenant', { tenant: 'kopisore', staffId: member.id, pin: '0000' }, cookie)).statusCode).toBe(401);
        const selected = await central('/api/v1/auth/select-tenant', { tenant: 'kopisore', staffId: member.id, pin: '7395' }, cookie);
        expect(selected.statusCode).toBe(200);
      }
    });

    it('staf nonaktif tidak muncul di pemilih usaha', async () => {
      const owner = await staffIn('kopisore', 'OWNER');
      const email = `${PREFIX}off-${randomUUID().slice(0, 6)}@example.com`;
      const member = (await createStaff(owner, { role: 'CASHIER', email })).json().data as { id: string };
      await prismaAdmin.accountIdentity.update({ where: { email }, data: { emailVerified: true, passwordHash: await hashPassword(PASSWORD) } });
      await prismaAdmin.staff.update({ where: { id: member.id }, data: { isActive: false } });
      const login = await central('/api/v1/auth/login', { email, password: PASSWORD });
      const verify = await central('/api/v1/auth/login/verify', { email, code: lastCode(email) }, cookieJar(login));
      const list = await app.inject({ method: 'GET', url: '/api/v1/auth/tenants', headers: { host: 'localhost', cookie: cookieJar(login, verify) } });
      expect(list.json().data.tenants).toEqual([]);
    });

    describe('menambah email ke staf yang sudah ada', () => {
      const addEmail = (actor: Awaited<ReturnType<typeof staffIn>>, id: string, email: string) =>
        app.inject({ method: 'POST', url: `/api/v1/staff/${id}/email`, headers: { host: 'kopisore.localhost', authorization: bearer(actor) }, payload: { email } });

      it('OWNER menautkan email ke kasir; MANAGER dan kasir tidak bisa', async () => {
        const manager = await staffIn('kopisore', 'MANAGER');
        const cashier = await staffIn('kopisore', 'CASHIER');
        const email = `${PREFIX}tambah-${randomUUID().slice(0, 6)}@example.com`;
        expect((await addEmail(cashier, cashier.id, email)).statusCode).toBe(403);
        expect((await addEmail(manager, cashier.id, email)).statusCode).toBe(403);
        const owner = await staffIn('kopisore', 'OWNER');
        expect((await addEmail(owner, cashier.id, email)).statusCode).toBe(200);
        expect(messagesTo(email).at(-1)!.text).toContain('/lupa-password');
        expect(await prismaAdmin.staffIdentity.count({ where: { staffId: cashier.id } })).toBe(1);
        // Sudah punya email: tidak diganti diam-diam.
        expect((await addEmail(owner, cashier.id, `${PREFIX}lain-${randomUUID().slice(0, 6)}@example.com`)).statusCode).toBe(409);
      });

      it('pemilik tidak bisa diberi email lewat jalur ini; staf yang tidak ada = 404', async () => {
        const owner = await staffIn('kopisore', 'OWNER');
        const target = await staffIn('kopisore', 'MANAGER');
        const email = `${PREFIX}mgr-${randomUUID().slice(0, 6)}@example.com`;
        expect((await addEmail(owner, target.id, email)).statusCode).toBe(200);
        expect((await addEmail(owner, owner.id, `${PREFIX}own-${randomUUID().slice(0, 6)}@example.com`)).statusCode).toBe(403);
        expect((await addEmail(owner, randomUUID(), `${PREFIX}x-${randomUUID().slice(0, 6)}@example.com`)).statusCode).toBe(404);
      });
    });
  });
});
