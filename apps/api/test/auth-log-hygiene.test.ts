import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cookieJar, lastCode, messagesTo } from './helpers/auth-flow';
import { deleteTenants } from './helpers/delete-tenants';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
const PREFIX = 'hygiene-';

/** Kode, password, dan hash tidak pernah muncul di log (level trace) maupun auth_events. */
describe('kebersihan log autentikasi email', () => {
  let app: TestApp;
  const lines: string[] = [];
  const slug = `${PREFIX}${randomUUID().slice(0, 8)}`;
  const email = `${PREFIX}${randomUUID().slice(0, 8)}@example.com`;
  const password = 'Rahasia-Log-Hygiene-2026';
  const newPassword = 'Rahasia-Baru-Hygiene-2027';
  let ip = 0;

  beforeAll(async () => {
    const stream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    app = await buildApp({ logStream: stream });
    await app.ready();
  });

  afterAll(async () => {
    const tenant = await prismaAdmin.tenant.findUnique({ where: { slug } });
    if (tenant) {
      await prismaAdmin.consentRecord.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.handoffCode.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.registrationDraft.deleteMany({ where: { tenantId: tenant.id } });
      await deleteTenants({ id: tenant.id });
    }
    await prismaAdmin.registrationDraft.deleteMany({ where: { email } });
    await prismaAdmin.accountIdentity.deleteMany({ where: { email } });
    await app.close();
  });

  const post = (url: string, payload: Record<string, unknown>, cookie?: string) =>
    app.inject({
      method: 'POST',
      url,
      headers: { host: 'localhost', origin: 'http://localhost:3000', accept: 'application/json', ...(cookie ? { cookie } : {}) },
      payload,
      remoteAddress: `10.55.0.${++ip}`,
    });

  it('daftar, login, atur password: tidak ada kode, password, atau hash di log dan auth_events', async () => {
    const start = await post('/api/v1/public/register/start', { email, password });
    const registerCode = lastCode(email);
    const verify = await post('/api/v1/public/register/verify', { email, code: registerCode }, cookieJar(start));
    const created = await post(
      '/api/v1/public/register',
      { name: 'Usaha Log', slug, consent: true, consentVersion: '2026-11', captchaToken: 'captcha-test', pin: '7395', plan: 'BASIC' },
      cookieJar(start, verify),
    );
    expect(created.statusCode).toBe(200);
    // Batalkan jeda 60 detik agar login dan atur password bisa langsung menerbitkan kode.
    await prismaAdmin.$executeRaw`UPDATE verification_codes SET created_at = created_at - INTERVAL 2 MINUTE WHERE email = ${email}`;
    const login = await post('/api/v1/auth/login', { email, password });
    const loginCode = lastCode(email);
    expect((await post('/api/v1/auth/login/verify', { email, code: loginCode }, cookieJar(login))).statusCode).toBe(200);
    await post('/api/v1/auth/login', { email, password: 'Password-Salah-Hygiene-1' });
    await prismaAdmin.$executeRaw`UPDATE verification_codes SET created_at = created_at - INTERVAL 2 MINUTE WHERE email = ${email}`;
    const forgot = await post('/api/v1/auth/password/forgot', { email });
    const resetCode = lastCode(email);
    expect((await post('/api/v1/auth/password/reset', { email, code: resetCode, password: newPassword }, cookieJar(forgot))).statusCode).toBe(200);
    expect(messagesTo(email).length).toBeGreaterThanOrEqual(3);

    const identity = await prismaAdmin.accountIdentity.findUniqueOrThrow({ where: { email } });
    const events = JSON.stringify(await prismaAdmin.authEvent.findMany({ where: { createdAt: { gt: new Date(Date.now() - 60_000) } } }));
    const logs = lines.join('');
    expect(logs.length).toBeGreaterThan(0);
    for (const secret of [registerCode, loginCode, resetCode, password, newPassword, identity.passwordHash!]) {
      expect(logs).not.toContain(secret);
      expect(events).not.toContain(secret);
    }
    // Kode tidak pernah masuk URL: semua permintaan kode memakai body POST.
    expect(logs).not.toMatch(/"url":"[^"]*code=\d{6}/);
  });
});
