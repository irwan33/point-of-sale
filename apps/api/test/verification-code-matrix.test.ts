import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { hashPassword } from '../src/lib/account-password';
import { prismaAdmin } from '../src/lib/prisma';
import { CODES_PER_HOUR_PER_IP } from '../src/lib/verification-codes';
import { cookieJar, lastCode, otherCode } from './helpers/auth-flow';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
const PREFIX = 'vc-matrix-';
const PASSWORD = 'rahasia-matriks-2026';
let ipCounter = 0;
const nextIp = () => `10.66.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

/** Matriks aturan kode verifikasi di tingkat endpoint (login, daftar, atur password, kirim ulang). Satu kasus satu tes. */
describe('matriks kode verifikasi', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });
  beforeEach(async () => {
    await prismaAdmin.accountIdentity.deleteMany({ where: { email: { startsWith: PREFIX } } });
    await prismaAdmin.registrationDraft.deleteMany({ where: { email: { startsWith: PREFIX } } });
    await prismaAdmin.verificationCode.deleteMany({ where: { email: { startsWith: PREFIX } } });
  });
  afterAll(async () => {
    await prismaAdmin.accountIdentity.deleteMany({ where: { email: { startsWith: PREFIX } } });
    await prismaAdmin.registrationDraft.deleteMany({ where: { email: { startsWith: PREFIX } } });
    await prismaAdmin.verificationCode.deleteMany({ where: { email: { startsWith: PREFIX } } });
    await app.close();
  });

  function post(target: TestApp, url: string, payload: unknown, cookie?: string, ip = nextIp()) {
    return target.inject({
      method: 'POST',
      url,
      headers: { host: 'localhost', origin: 'http://localhost:3000', ...(cookie ? { cookie } : {}) },
      payload: payload as Record<string, unknown>,
      remoteAddress: ip,
    });
  }

  async function account() {
    const email = `${PREFIX}${randomUUID().slice(0, 8)}@example.com`;
    await prismaAdmin.accountIdentity.create({
      data: { email, emailVerified: true, name: 'Matriks', passwordHash: await hashPassword(PASSWORD) },
    });
    return email;
  }

  /** Login langkah 1: kode LOGIN terkirim; mengembalikan cookie challenge. */
  async function loginCode(email: string) {
    const response = await post(app, '/api/v1/auth/login', { email, password: PASSWORD });
    expect(response.statusCode).toBe(200);
    return { cookie: cookieJar(response), code: lastCode(email) };
  }

  const verify = (email: string, code: string, cookie: string) => post(app, '/api/v1/auth/login/verify', { email, code }, cookie);

  /** Geser semua kode email ke masa lalu agar jeda 60 detik tidak menghalangi penerbitan berikutnya. */
  const age = (email: string, ms: number) =>
    prismaAdmin.$executeRaw`UPDATE verification_codes SET created_at = created_at - INTERVAL (${ms} * 1000) MICROSECOND WHERE email = ${email}`;

  it('kode salah ditolak', async () => {
    const email = await account();
    const { cookie, code } = await loginCode(email);
    expect((await verify(email, otherCode(code), cookie)).statusCode).toBe(400);
  });

  it('kode kedaluwarsa (lebih dari 10 menit) ditolak', async () => {
    const email = await account();
    const { cookie, code } = await loginCode(email);
    await prismaAdmin.verificationCode.updateMany({ where: { email }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await verify(email, code, cookie)).statusCode).toBe(400);
  });

  it('percobaan ke-6 ditolak walau kodenya benar', async () => {
    const email = await account();
    const { cookie, code } = await loginCode(email);
    for (let attempt = 0; attempt < 5; attempt += 1) await verify(email, otherCode(code), cookie);
    expect((await verify(email, code, cookie)).statusCode).toBe(400);
  });

  it('kode yang sudah dipakai ditolak saat dipakai kedua kali', async () => {
    const email = await account();
    const { cookie, code } = await loginCode(email);
    expect((await verify(email, code, cookie)).statusCode).toBe(200);
    expect((await verify(email, code, cookie)).statusCode).toBe(400);
  });

  it('kode lama ditolak setelah kode baru diterbitkan', async () => {
    const email = await account();
    const first = await loginCode(email);
    await age(email, 61_000);
    const second = await loginCode(email);
    expect((await verify(email, first.code, first.cookie)).statusCode).toBe(400);
    expect((await verify(email, second.code, second.cookie)).statusCode).toBe(200);
  });

  it('kode REGISTER ditolak di LOGIN (tujuan berbeda)', async () => {
    const email = `${PREFIX}${randomUUID().slice(0, 8)}@example.com`;
    const start = await post(app, '/api/v1/public/register/start', { email, password: PASSWORD });
    expect(start.statusCode).toBe(200);
    // Email itu kemudian menjadi akun berpassword; kode REGISTER yang belum dipakai tidak boleh membuka login.
    await prismaAdmin.accountIdentity.create({ data: { email, emailVerified: true, name: 'x', passwordHash: await hashPassword(PASSWORD) } });
    expect((await verify(email, lastCode(email), cookieJar(start))).statusCode).toBe(400);
  });

  it('cookie challenge berbeda ditolak walau kode dan email benar', async () => {
    const email = await account();
    const { code } = await loginCode(email);
    const other = await account();
    const { cookie: otherCookie } = await loginCode(other);
    expect((await verify(email, code, otherCookie)).statusCode).toBe(400);
  });

  it('email berbeda ditolak walau kode dan cookie benar', async () => {
    const email = await account();
    const other = await account();
    const { cookie, code } = await loginCode(email);
    expect((await verify(other, code, cookie)).statusCode).toBe(400);
  });

  it('kirim ulang sebelum 60 detik ditolak 429', async () => {
    const email = await account();
    const { cookie } = await loginCode(email);
    expect((await post(app, '/api/v1/auth/code/resend', { email, purpose: 'LOGIN' }, cookie)).statusCode).toBe(429);
  });

  it('maksimal 5 kode per jam per email; ke-6 ditolak 429', async () => {
    const email = await account();
    let cookie = (await loginCode(email)).cookie;
    for (let sent = 1; sent < 5; sent += 1) {
      await age(email, 61_000);
      const resend = await post(app, '/api/v1/auth/code/resend', { email, purpose: 'LOGIN' }, cookie);
      expect(resend.statusCode).toBe(200);
      cookie = cookieJar(resend);
    }
    await age(email, 61_000);
    expect((await post(app, '/api/v1/auth/code/resend', { email, purpose: 'LOGIN' }, cookie)).statusCode).toBe(429);
  });

  it(`batas per IP: ${CODES_PER_HOUR_PER_IP} kode per jam per IP, berikutnya 429`, async () => {
    const ip = nextIp();
    await prismaAdmin.verificationCode.createMany({
      data: Array.from({ length: CODES_PER_HOUR_PER_IP }, (_, index) => ({
        email: `${PREFIX}ip-${index}-${randomUUID().slice(0, 6)}@example.com`,
        purpose: 'RESET',
        codeHmac: '0'.repeat(64),
        challengeHash: randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', ''),
        ip,
        expiresAt: new Date(Date.now() + 600_000),
      })),
    });
    const email = `${PREFIX}ip-baru@example.com`;
    expect((await post(app, '/api/v1/auth/password/forgot', { email }, undefined, ip)).statusCode).toBe(429);
    expect((await post(app, '/api/v1/auth/password/forgot', { email }, undefined, nextIp())).statusCode).toBe(200);
  });

  it('penghitung bertahan setelah API restart (disimpan di database)', async () => {
    const email = await account();
    const { cookie } = await loginCode(email);
    await app.close();
    app = await buildApp();
    await app.ready();
    expect((await post(app, '/api/v1/auth/code/resend', { email, purpose: 'LOGIN' }, cookie)).statusCode).toBe(429);
  });
});
