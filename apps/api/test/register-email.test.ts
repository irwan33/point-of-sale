import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { getEnv, resetEnvCache } from '../src/env';
import { signTenantPicker, TENANT_PICKER_COOKIE } from '../src/lib/browser-auth';
import { prismaAdmin } from '../src/lib/prisma';
import { cookieJar, cookiesOf, lastCode, messagesTo } from './helpers/auth-flow';
import { deleteTenants } from './helpers/delete-tenants';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
const PREFIX = 'regpw';
const PASSWORD = 'rahasia-usaha-2026';
let ipCounter = 0;
const nextIp = () => `10.61.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

describe('pendaftaran usaha dengan email + password + kode (Langkah 1-4)', () => {
  let app: TestApp;
  let slugs: string[] = [];

  async function cleanFixtures() {
    const identities = await prismaAdmin.accountIdentity.findMany({
      where: { email: { startsWith: PREFIX } },
      select: { id: true },
    });
    const ids = identities.map((identity) => identity.id);
    for (const slug of slugs) {
      const tenant = await prismaAdmin.tenant.findUnique({ where: { slug } });
      if (!tenant) continue;
      await prismaAdmin.consentRecord.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.handoffCode.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.staffIdentity.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.registrationDraft.deleteMany({ where: { tenantId: tenant.id } });
      await deleteTenants({ id: tenant.id });
    }
    slugs = [];
    await prismaAdmin.registrationDraft.deleteMany({ where: { email: { startsWith: PREFIX } } });
    await prismaAdmin.accountIdentity.deleteMany({ where: { id: { in: ids } } });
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

  function post(
    url: string,
    payload: Record<string, unknown>,
    options: { ip?: string; cookie?: string; origin?: string } = {},
  ) {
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
    return { email: `${PREFIX}${key}@example.com`, password: PASSWORD };
  }

  /** Langkah 1 + 2: start lalu verifikasi kode dari kotak keluar; mengembalikan cookie draf terverifikasi. */
  async function verifiedDraft(data = account()) {
    const start = await post('/api/v1/public/register/start', data);
    expect(start.statusCode).toBe(200);
    const verify = await post(
      '/api/v1/public/register/verify',
      { email: data.email, code: lastCode(data.email) },
      { cookie: cookieJar(start) },
    );
    expect(verify.statusCode).toBe(200);
    return { data, cookie: cookieJar(start, verify) };
  }

  function business(slug: string) {
    slugs.push(slug);
    return {
      name: 'Usaha Password',
      slug,
      consent: true,
      consentVersion: '2026-11',
      captchaToken: 'captcha-test',
      pin: '7395',
      plan: 'USAHA',
    };
  }

  it('alur penuh: akun dibuat hanya di langkah akhir, email terverifikasi, password argon2id, OWNER tertaut', async () => {
    const data = account();
    const start = await post('/api/v1/public/register/start', data);
    expect(start.statusCode).toBe(200);
    expect(start.json().data).toEqual({ sent: true });
    expect(Object.keys(cookiesOf(start)).sort()).toEqual(['auth_challenge', 'registration_draft']);
    const draft = await prismaAdmin.registrationDraft.findFirstOrThrow({
      where: { email: data.email },
    });
    expect(JSON.stringify(draft.data)).not.toContain(PASSWORD);
    expect(draft.expiresAt.getTime() - draft.createdAt.getTime()).toBe(24 * 60 * 60_000);
    expect(await prismaAdmin.accountIdentity.count({ where: { email: data.email } })).toBe(0);
    const verify = await post(
      '/api/v1/public/register/verify',
      { email: data.email, code: lastCode(data.email) },
      { cookie: cookieJar(start) },
    );
    expect(verify.json().data.redirectUrl).toBe('/daftar/usaha');
    expect(await prismaAdmin.accountIdentity.count({ where: { email: data.email } })).toBe(0);
    const cookie = cookieJar(start, verify);
    const draftView = await app.inject({
      method: 'GET',
      url: '/api/v1/public/register/draft',
      headers: { host: 'localhost', cookie },
    });
    expect(draftView.json().data).toEqual({ email: data.email });

    const slug = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    const created = await post('/api/v1/public/register', business(slug), { cookie });
    expect(created.statusCode).toBe(200);
    expect(created.json().data.redirectUrl).toContain(`${slug}.localhost`);
    const identity = await prismaAdmin.accountIdentity.findUniqueOrThrow({
      where: { email: data.email },
    });
    expect(identity).toMatchObject({ emailVerified: true, username: null });
    expect(identity.passwordHash).toMatch(/^\$argon2id\$/);
    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug } });
    const link = await prismaAdmin.staffIdentity.findFirstOrThrow({
      where: { tenantId: tenant.id },
    });
    expect(link.identityId).toBe(identity.id);
    expect((await prismaAdmin.staff.findUniqueOrThrow({ where: { id: link.staffId } })).role).toBe(
      'OWNER',
    );
    // Hash password tidak disimpan lagi di draf setelah akun dibuat.
    expect(
      (await prismaAdmin.registrationDraft.findUniqueOrThrow({ where: { id: draft.id } })).data,
    ).toEqual({ identityId: identity.id });
  });

  it('email sudah terdaftar: respons dan cookie sama, email berisi pemberitahuan tanpa kode', async () => {
    const fresh = account();
    const taken = account();
    await prismaAdmin.accountIdentity.create({
      data: { email: taken.email, emailVerified: true, name: 'Lama' },
    });
    const freshRes = await post('/api/v1/public/register/start', fresh);
    const takenRes = await post('/api/v1/public/register/start', taken);
    expect(takenRes.statusCode).toBe(freshRes.statusCode);
    expect(takenRes.json()).toEqual(freshRes.json());
    expect(Object.keys(cookiesOf(takenRes)).sort()).toEqual(
      Object.keys(cookiesOf(freshRes)).sort(),
    );
    const notice = messagesTo(taken.email).at(-1)!;
    expect(notice.subject).toBe('Email Anda sudah terdaftar di UbyKasir');
    expect(notice.text).not.toMatch(/\b\d{6}\b/);
    expect(await prismaAdmin.accountIdentity.count({ where: { email: taken.email } })).toBe(1);
  });

  it.each([
    ['pendek', 'pendek123'],
    ['umum', 'password123'],
  ])('password %s ditolak 400 per kolom tanpa draf dan tanpa email', async (_label, password) => {
    const data = { ...account(), password };
    const response = await post('/api/v1/public/register/start', data);
    expect(response.statusCode).toBe(400);
    expect(response.json().error.details).toEqual({ field: 'password' });
    expect(await prismaAdmin.registrationDraft.count({ where: { email: data.email } })).toBe(0);
    expect(messagesTo(data.email)).toHaveLength(0);
  });

  it('draf belum diverifikasi: halaman data usaha 404 dan pembuatan usaha 400 tanpa tenant', async () => {
    const start = await post('/api/v1/public/register/start', account());
    const cookie = cookieJar(start);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/public/register/draft',
          headers: { host: 'localhost', cookie },
        })
      ).statusCode,
    ).toBe(404);
    const slug = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    expect((await post('/api/v1/public/register', business(slug), { cookie })).statusCode).toBe(
      400,
    );
    expect(await prismaAdmin.tenant.findUnique({ where: { slug } })).toBeNull();
  });

  it('draf kedaluwarsa (24 jam): pembuatan usaha 400 tanpa tenant dan tanpa akun', async () => {
    const { data, cookie } = await verifiedDraft();
    await prismaAdmin.registrationDraft.updateMany({
      where: { email: data.email },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const slug = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    expect((await post('/api/v1/public/register', business(slug), { cookie })).statusCode).toBe(
      400,
    );
    expect(await prismaAdmin.tenant.findUnique({ where: { slug } })).toBeNull();
    expect(await prismaAdmin.accountIdentity.count({ where: { email: data.email } })).toBe(0);
  });

  it('email direbut akun lain sebelum usaha dibuat: 409, tanpa tenant (rollback atomik)', async () => {
    const { data, cookie } = await verifiedDraft();
    const thief = await prismaAdmin.accountIdentity.create({
      data: { email: data.email, emailVerified: true, name: 'Perebut' },
    });
    const slug = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    const response = await post('/api/v1/public/register', business(slug), { cookie });
    expect(response.statusCode).toBe(409);
    expect(await prismaAdmin.tenant.findUnique({ where: { slug } })).toBeNull();
    expect(await prismaAdmin.staffIdentity.count({ where: { identityId: thief.id } })).toBe(0);
  });

  it('balapan slug: dua pendaftar bersamaan dengan slug sama -> satu 200, satu 409, akun pihak kalah tidak dibuat', async () => {
    const first = await verifiedDraft();
    const second = await verifiedDraft();
    const slug = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    const results = await Promise.all([
      post('/api/v1/public/register', business(slug), { cookie: first.cookie }),
      post('/api/v1/public/register', business(slug), { cookie: second.cookie }),
    ]);
    expect(results.map((result) => result.statusCode).sort()).toEqual([200, 409]);
    expect(await prismaAdmin.tenant.count({ where: { slug } })).toBe(1);
    const loser = results[0]!.statusCode === 409 ? first.data : second.data;
    expect(await prismaAdmin.accountIdentity.count({ where: { email: loser.email } })).toBe(0);
    expect(
      (await prismaAdmin.registrationDraft.findFirstOrThrow({ where: { email: loser.email } }))
        .consumedAt,
    ).toBeNull();
  });

  it('origin asing ditolak dan batas laju per IP', async () => {
    expect(
      (await post('/api/v1/public/register/start', account(), { origin: 'https://evil.example' }))
        .statusCode,
    ).toBe(403);
    const ip = nextIp();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await post('/api/v1/public/register/start', account(), { ip })).statusCode).toBe(200);
    }
    expect((await post('/api/v1/public/register/start', account(), { ip })).statusCode).toBe(429);
  });

  it('tambah usaha: akun yang masuk membuat usaha kedua yang tertaut ke akun yang sama', async () => {
    const { data, cookie } = await verifiedDraft();
    const first = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    expect((await post('/api/v1/public/register', business(first), { cookie })).statusCode).toBe(
      200,
    );
    const identity = await prismaAdmin.accountIdentity.findUniqueOrThrow({
      where: { email: data.email },
    });
    const picker = `${TENANT_PICKER_COOKIE}=${await signTenantPicker(identity.id, getEnv().JWT_SECRET)}`;

    const added = await post('/api/v1/public/register/add-tenant', {}, { cookie: picker });
    expect(added.statusCode).toBe(200);
    expect(added.json().data.redirectUrl).toBe('/daftar/usaha');
    const draftCookie = cookieJar(added);
    const second = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    const created = await post('/api/v1/public/register', business(second), {
      cookie: draftCookie,
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().data.redirectUrl).toContain(second);

    expect(await prismaAdmin.accountIdentity.count({ where: { email: data.email } })).toBe(1);
    // Nama staf pemilik di kedua usaha = nama akun (bagian lokal email).
    for (const slug of [first, second]) {
      const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug } });
      expect(
        (
          await prismaAdmin.staff.findFirstOrThrow({
            where: { tenantId: tenant.id, role: 'OWNER' },
          })
        ).name,
      ).toBe(data.email.split('@')[0]);
    }
    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/tenants',
      headers: { host: 'localhost', cookie: picker },
    });
    expect(
      list
        .json()
        .data.tenants.map((tenant: { slug: string }) => tenant.slug)
        .sort(),
    ).toEqual([first, second].sort());
  });

  it('tambah usaha dari Pengaturan: kode ganti usaha + next=tambah langsung ke langkah data usaha', async () => {
    const { data, cookie } = await verifiedDraft();
    const first = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    expect((await post('/api/v1/public/register', business(first), { cookie })).statusCode).toBe(
      200,
    );
    const identity = await prismaAdmin.accountIdentity.findUniqueOrThrow({
      where: { email: data.email },
    });
    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug: first } });
    const owner = await prismaAdmin.staff.findFirstOrThrow({
      where: { tenantId: tenant.id, role: 'OWNER' },
    });
    const handoff = async () => {
      const code = randomBytes(32).toString('base64url');
      const now = new Date();
      await prismaAdmin.handoffCode.create({
        data: {
          codeHash: createHash('sha256').update(code).digest('hex'),
          identityId: identity.id,
          staffId: owner.id,
          tenantId: tenant.id,
          tenantSlug: first,
          purpose: 'TENANT_SWITCH',
          createdAt: now,
          expiresAt: new Date(now.getTime() + 60_000),
        },
      });
      return code;
    };
    const resume = (query: string) =>
      app.inject({
        method: 'GET',
        url: `/api/v1/auth/resume?${query}`,
        headers: { host: 'localhost' },
      });

    // Tanpa next tetap ke pemilih usaha (perilaku Ganti usaha tidak berubah).
    const plain = await resume(`code=${await handoff()}`);
    expect(plain.statusCode).toBe(302);
    expect(plain.headers.location).toBe(`/pilih-tenant?dari=${first}`);

    const added = await resume(`code=${await handoff()}&next=tambah`);
    expect(added.statusCode).toBe(302);
    expect(added.headers.location).toBe('/daftar/usaha');
    const second = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    const created = await post('/api/v1/public/register', business(second), {
      cookie: cookieJar(added),
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().data.redirectUrl).toContain(second);
    expect(await prismaAdmin.accountIdentity.count({ where: { email: data.email } })).toBe(1);

    // Nilai next lain ditolak seperti kode tidak valid.
    expect((await resume(`code=${await handoff()}&next=evil`)).headers.location).not.toBe(
      '/daftar/usaha',
    );
  });

  it('tambah usaha tanpa sesi pemilih -> 401, origin asing -> 403', async () => {
    expect((await post('/api/v1/public/register/add-tenant', {})).statusCode).toBe(401);
    const forged = `${TENANT_PICKER_COOKIE}=${await signTenantPicker(randomUUID(), getEnv().JWT_SECRET)}`;
    expect(
      (await post('/api/v1/public/register/add-tenant', {}, { cookie: forged })).statusCode,
    ).toBe(401);
    expect(
      (await post('/api/v1/public/register/add-tenant', {}, { origin: 'https://evil.example' }))
        .statusCode,
    ).toBe(403);
  });
});
