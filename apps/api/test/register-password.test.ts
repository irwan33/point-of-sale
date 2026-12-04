import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { getEnv, resetEnvCache } from '../src/env';
import { signTenantPicker, TENANT_PICKER_COOKIE } from '../src/lib/browser-auth';
import { fakeOutbox } from '../src/lib/email';
import { prismaAdmin } from '../src/lib/prisma';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
const PREFIX = 'regpw';
const PASSWORD = 'rahasia-usaha-2026';
let ipCounter = 0;
const nextIp = () => `10.61.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

describe('pendaftaran usaha dengan username/email + password', () => {
  let app: TestApp;
  let slugs: string[] = [];

  async function cleanFixtures() {
    const identities = await prismaAdmin.googleIdentity.findMany({ where: { email: { startsWith: PREFIX } }, select: { id: true } });
    const ids = identities.map((identity) => identity.id);
    for (const slug of slugs) {
      const tenant = await prismaAdmin.tenant.findUnique({ where: { slug } });
      if (!tenant) continue;
      await prismaAdmin.consentRecord.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.handoffCode.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.registrationDraft.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.tenant.delete({ where: { id: tenant.id } });
    }
    slugs = [];
    await prismaAdmin.registrationDraft.deleteMany({ where: { email: { startsWith: PREFIX } } });
    await prismaAdmin.googleIdentity.deleteMany({ where: { id: { in: ids } } });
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

  function post(url: string, payload: Record<string, unknown>, options: { ip?: string; cookie?: string; origin?: string } = {}) {
    return app.inject({
      method: 'POST',
      url,
      headers: {
        host: 'localhost',
        'content-type': 'application/json',
        accept: 'application/json',
        ...(options.cookie ? { cookie: options.cookie } : {}),
        ...(options.origin ? { origin: options.origin } : {}),
      },
      remoteAddress: options.ip ?? nextIp(),
      payload,
    });
  }

  function account(key = randomUUID().slice(0, 8)) {
    return { username: `${PREFIX}${key}`, email: `${PREFIX}${key}@example.com`, password: PASSWORD };
  }

  function business(slug: string) {
    slugs.push(slug);
    return { name: 'Usaha Password', slug, consent: true, consentVersion: '2026-11', captchaToken: 'captcha-test', pin: '7395', plan: 'USAHA' };
  }

  it('akun -> data usaha -> tenant + identitas berpassword -> login username -> pemilih usaha', async () => {
    const data = account();
    const step1 = await post('/api/v1/public/register/password', data);
    expect(step1.statusCode).toBe(200);
    expect(step1.json().data.redirectUrl).toBe('/daftar/usaha');
    const cookie = (step1.headers['set-cookie'] as string).split(';')[0]!;
    expect(cookie).toMatch(/^registration_draft=/);
    // Belum ada identitas; draf hanya menyimpan hash bcrypt, bukan password.
    expect(await prismaAdmin.googleIdentity.count({ where: { username: data.username } })).toBe(0);
    const draft = await prismaAdmin.registrationDraft.findFirstOrThrow({ where: { email: data.email } });
    expect(JSON.stringify(draft.data)).not.toContain(PASSWORD);

    const draftInfo = await app.inject({ method: 'GET', url: '/api/v1/public/register/draft', headers: { host: 'localhost', cookie } });
    expect(draftInfo.json().data.email).toBe(data.email);

    const slug = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    const step2 = await post('/api/v1/public/register/google', business(slug), { cookie });
    expect(step2.statusCode).toBe(200);
    expect(step2.json().data.redirectUrl).toContain(slug);

    const identity = await prismaAdmin.googleIdentity.findUniqueOrThrow({ where: { username: data.username } });
    expect(identity).toMatchObject({ email: data.email, emailVerified: false, googleSub: null });
    expect(identity.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug } });
    const link = await prismaAdmin.staffGoogleIdentity.findFirstOrThrow({ where: { tenantId: tenant.id } });
    expect(link.identityId).toBe(identity.id);
    expect((await prismaAdmin.staff.findUniqueOrThrow({ where: { id: link.staffId } })).role).toBe('OWNER');
    expect((await prismaAdmin.registrationDraft.findUniqueOrThrow({ where: { id: draft.id } })).data).toEqual({ identityId: identity.id });
    expect(fakeOutbox().at(-1)).toMatchObject({ to: data.email, subject: 'Verifikasi email akun LOKA' });

    // Kirim ulang langkah 2 (mis. klik ganda) memulihkan handoff yang sama, tanpa tenant atau identitas ganda.
    const replay = await post('/api/v1/public/register/google', { ...business(slug), draftToken: cookie.split('=')[1] });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().data.redirectUrl).toBe(step2.json().data.redirectUrl);
    expect(await prismaAdmin.googleIdentity.count({ where: { username: data.username } })).toBe(1);

    const login = await post('/api/v1/auth/password/login', { identifier: data.username, password: PASSWORD });
    expect(login.statusCode).toBe(200);
    expect(login.json().data.redirectUrl).toBe('/pilih-tenant');
  });

  it('username atau email yang sudah dipakai ditolak per kolom; email akun Google juga dihitung', async () => {
    const taken = account();
    await prismaAdmin.googleIdentity.create({
      data: { googleSub: `${PREFIX}-sub-${randomUUID()}`, email: taken.email.toUpperCase(), emailVerified: true, name: 'G', username: taken.username },
    });
    const byUsername = await post('/api/v1/public/register/password', { ...account(), username: taken.username });
    expect(byUsername.statusCode).toBe(409);
    expect(byUsername.json().error.details).toEqual({ field: 'username' });
    const byEmail = await post('/api/v1/public/register/password', { ...account(), email: taken.email });
    expect(byEmail.statusCode).toBe(409);
    expect(byEmail.json().error.details).toEqual({ field: 'email' });
  });

  it('username diambil orang lain sebelum usaha dibuat: 409, tanpa tenant', async () => {
    const data = account();
    const step1 = await post('/api/v1/public/register/password', data);
    const cookie = (step1.headers['set-cookie'] as string).split(';')[0]!;
    await prismaAdmin.googleIdentity.create({
      data: { email: `${PREFIX}other-${randomUUID().slice(0, 6)}@example.com`, emailVerified: false, name: 'x', username: data.username },
    });
    const slug = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    const step2 = await post('/api/v1/public/register/google', business(slug), { cookie });
    expect(step2.statusCode).toBe(409);
    expect(await prismaAdmin.tenant.findUnique({ where: { slug } })).toBeNull();
  });

  it('validasi password, origin asing, dan batas laju per IP', async () => {
    const weak = await post('/api/v1/public/register/password', { ...account(), password: 'pendek1' });
    expect(weak.statusCode).toBe(400);
    expect(weak.json().error.details).toEqual({ field: 'password' });
    expect((await post('/api/v1/public/register/password', account(), { origin: 'https://evil.example' })).statusCode).toBe(403);
    const ip = nextIp();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await post('/api/v1/public/register/password', account(), { ip })).statusCode).toBe(200);
    }
    expect((await post('/api/v1/public/register/password', account(), { ip })).statusCode).toBe(429);
  });

  it('tambah usaha: akun yang masuk membuat usaha kedua yang tertaut ke akun yang sama', async () => {
    const data = account();
    const step1 = await post('/api/v1/public/register/password', data);
    const first = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    await post('/api/v1/public/register/google', business(first), { cookie: (step1.headers['set-cookie'] as string).split(';')[0]! });
    const identity = await prismaAdmin.googleIdentity.findUniqueOrThrow({ where: { username: data.username } });
    const picker = `${TENANT_PICKER_COOKIE}=${await signTenantPicker(identity.id, getEnv().JWT_SECRET)}`;

    const added = await post('/api/v1/public/register/add-tenant', {}, { cookie: picker });
    expect(added.statusCode).toBe(200);
    expect(added.json().data.redirectUrl).toBe('/daftar/usaha');
    const draftCookie = (added.headers['set-cookie'] as string).split(';')[0]!;
    const second = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    const created = await post('/api/v1/public/register/google', business(second), { cookie: draftCookie });
    expect(created.statusCode).toBe(200);
    expect(created.json().data.redirectUrl).toContain(second);

    expect(await prismaAdmin.googleIdentity.count({ where: { email: data.email } })).toBe(1);
    // Nama staf pemilik di kedua usaha = nama akun (username), bukan email.
    for (const slug of [first, second]) {
      const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug } });
      expect((await prismaAdmin.staff.findFirstOrThrow({ where: { tenantId: tenant.id, role: 'OWNER' } })).name).toBe(data.username);
    }
    const list = await app.inject({ method: 'GET', url: '/api/v1/auth/google/tenants', headers: { host: 'localhost', cookie: picker } });
    expect(list.json().data.tenants.map((tenant: { slug: string }) => tenant.slug).sort()).toEqual([first, second].sort());
  });

  it('tambah usaha tanpa sesi pemilih -> 401, origin asing -> 403', async () => {
    expect((await post('/api/v1/public/register/add-tenant', {})).statusCode).toBe(401);
    const forged = `${TENANT_PICKER_COOKIE}=${await signTenantPicker(randomUUID(), getEnv().JWT_SECRET)}`;
    expect((await post('/api/v1/public/register/add-tenant', {}, { cookie: forged })).statusCode).toBe(401);
    expect((await post('/api/v1/public/register/add-tenant', {}, { origin: 'https://evil.example' })).statusCode).toBe(403);
  });
});
