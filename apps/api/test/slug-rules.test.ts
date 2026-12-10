import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { prismaAdmin } from '../src/lib/prisma';
import { assertTenantSlug, suggestTenantSlug } from '../src/lib/tenant-provisioning';
import { cookieJar, lastCode } from './helpers/auth-flow';
import { deleteTenants } from './helpers/delete-tenants';

const PREFIX = 'regslug';
let ipCounter = 0;
const nextIp = () => `10.63.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

describe('aturan slug toko', () => {
  it.each([
    ['abc', true],
    ['toko-1', true],
    ['a'.repeat(30), true],
    ['ab', false],
    ['a'.repeat(31), false],
    ['-toko', false],
    ['toko-', false],
    ['Toko', false],
    ['toko_1', false],
    ['admin', false],
    ['login', false],
    ['webmail', false],
    ['cpanel', false],
  ])('assertTenantSlug(%s) valid=%s', (slug, valid) => {
    if (valid) expect(() => assertTenantSlug(slug)).not.toThrow();
    else expect(() => assertTenantSlug(slug)).toThrow();
  });

  it('slug otomatis dari nama: bentrok diberi angka, cadangan diberi awalan, maksimal 30 karakter', async () => {
    const taken = new Set(['kopi-sore', 'kopi-sore-2']);
    const isTaken = async (slug: string) => taken.has(slug);
    expect(await suggestTenantSlug('Kopi Sore', isTaken)).toBe('kopi-sore-3');
    expect(await suggestTenantSlug('Admin', isTaken)).toBe('toko-admin');
    expect(await suggestTenantSlug('!!', isTaken)).toBe('toko');
    const long = await suggestTenantSlug('Warung Makan Sederhana Bu Siti Cabang Dua', isTaken);
    expect(long.length).toBeLessThanOrEqual(30);
    expect(() => assertTenantSlug(long)).not.toThrow();
  });
});

describe('pendaftaran: slug kosong dibuat otomatis, slug duplikat 409', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  async function cleanFixtures() {
    await deleteTenants({ slug: { startsWith: PREFIX } });
    await prismaAdmin.registrationDraft.deleteMany({ where: { email: { startsWith: PREFIX } } });
    await prismaAdmin.accountIdentity.deleteMany({ where: { email: { startsWith: PREFIX } } });
  }

  beforeAll(async () => {
    process.env.FAKE_EMAIL_SENDER = 'true';
    resetEnvCache();
    app = await buildApp();
  });
  beforeEach(cleanFixtures);
  afterAll(async () => {
    await cleanFixtures();
    delete process.env.FAKE_EMAIL_SENDER;
    resetEnvCache();
    await app.close();
  });

  const post = (url: string, payload: Record<string, unknown>, cookie?: string) =>
    app.inject({
      method: 'POST',
      url,
      headers: {
        host: 'localhost',
        'content-type': 'application/json',
        accept: 'application/json',
        ...(cookie ? { cookie } : {}),
      },
      remoteAddress: nextIp(),
      payload,
    });

  async function draftCookie() {
    const email = `${PREFIX}${randomUUID().slice(0, 8)}@example.com`;
    const start = await post('/api/v1/public/register/start', { email, password: 'rahasia-usaha-2026' });
    expect(start.statusCode).toBe(200);
    const verify = await post('/api/v1/public/register/verify', { email, code: lastCode(email) }, cookieJar(start));
    expect(verify.statusCode).toBe(200);
    return cookieJar(start, verify);
  }

  const business = (extra: Record<string, unknown>) => ({
    name: `${PREFIX} Kopi`,
    consent: true,
    consentVersion: '2026-11',
    captchaToken: 'captcha-test',
    pin: '7395',
    plan: 'BASIC',
    ...extra,
  });

  it('slug kosong -> dibuat dari nama; nama sama berikutnya diberi angka; redirect ke subdomain toko', async () => {
    const first = await post('/api/v1/public/register', business({}), await draftCookie());
    expect(first.statusCode).toBe(200);
    expect(new URL(first.json().data.redirectUrl).hostname).toBe(`${PREFIX}-kopi.localhost`);

    const second = await post('/api/v1/public/register', business({ slug: '' }), await draftCookie());
    expect(second.statusCode).toBe(200);
    expect(new URL(second.json().data.redirectUrl).hostname).toBe(`${PREFIX}-kopi-2.localhost`);
    expect(await prismaAdmin.tenant.count({ where: { slug: { in: [`${PREFIX}-kopi`, `${PREFIX}-kopi-2`] } } })).toBe(2);
  });

  it('slug yang sudah dipakai -> 409 dengan kolom slug', async () => {
    const res = await post('/api/v1/public/register', business({ slug: 'kopisore' }), await draftCookie());
    expect(res.statusCode).toBe(409);
    expect(res.json().error.message).toBe('Slug tenant sudah digunakan.');
  });

  it('slug cadangan atau lebih dari 30 karakter -> 400', async () => {
    for (const slug of ['webmail', 'a'.repeat(31)]) {
      const res = await post('/api/v1/public/register', business({ slug }), await draftCookie());
      expect(res.statusCode).toBe(400);
    }
  });
});
