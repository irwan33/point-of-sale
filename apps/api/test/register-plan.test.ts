import { randomUUID } from 'node:crypto';

import { TRIAL_DAYS } from '@pos/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { prismaAdmin } from '../src/lib/prisma';
import { cookieJar, lastCode } from './helpers/auth-flow';
import { deleteTenants } from './helpers/delete-tenants';

const PREFIX = 'regplan';
let ipCounter = 0;
const nextIp = () => `10.62.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

describe('Langkah 3 pendaftaran: paket wajib dipilih dan divalidasi server', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let slugs: string[] = [];

  async function cleanFixtures() {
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
      headers: { host: 'localhost', 'content-type': 'application/json', accept: 'application/json', ...(cookie ? { cookie } : {}) },
      remoteAddress: nextIp(),
      payload,
    });

  async function draftCookie() {
    const email = `${PREFIX}${randomUUID().slice(0, 8)}@example.com`;
    const start = await post('/api/v1/public/register/start', { email, password: 'rahasia-usaha-2026' });
    expect(start.statusCode).toBe(200);
    const verify = await post('/api/v1/public/register/verify', { email, code: lastCode(email) }, cookieJar(start));
    expect(verify.statusCode).toBe(200);
    return { cookie: cookieJar(start, verify), email };
  }

  function business(plan?: unknown) {
    const slug = `${PREFIX}-${randomUUID().slice(0, 8)}`;
    slugs.push(slug);
    return { slug, payload: { name: 'Usaha Paket', slug, consent: true, consentVersion: '2026-11', captchaToken: 'captcha-test', pin: '7395', ...(plan === undefined ? {} : { plan }) } };
  }

  it.each([
    ['BASIC', 'BASIC'],
    ['USAHA', 'USAHA'],
  ])(`pilih %s -> subscription %s, tenant TRIAL ${TRIAL_DAYS} hari, audit mencatat paket`, async (plan, code) => {
    const { cookie } = await draftCookie();
    const { slug, payload } = business(plan);
    const res = await post('/api/v1/public/register', payload, cookie);
    expect(res.statusCode).toBe(200);
    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug }, include: { subscription: { include: { plan: true } } } });
    expect(tenant.status).toBe('TRIAL');
    expect(tenant.subscription?.plan.code).toBe(code);
    const days = (tenant.trialEndsAt!.getTime() - tenant.createdAt.getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(TRIAL_DAYS);
    const audit = await prismaAdmin.auditLog.findFirstOrThrow({ where: { tenantId: tenant.id, entityType: 'subscription' } });
    expect(audit.metadata).toMatchObject({ planCode: code });
    expect(audit.action).toContain(code === 'USAHA' ? 'Expert' : 'Basic');
  });

  it.each([
    ['tidak valid (PRO)', 'PRO'],
    ['hilang', undefined],
    ['harga dari klien', { code: 'USAHA', price: 0 }],
  ])('plan %s -> 400 tanpa tenant, identitas, atau draf terpakai', async (_label, plan) => {
    const { cookie, email } = await draftCookie();
    const { slug, payload } = business(plan);
    const res = await post('/api/v1/public/register', payload, cookie);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.details.fields).toContain('plan');
    expect(await prismaAdmin.tenant.count({ where: { slug } })).toBe(0);
    expect(await prismaAdmin.accountIdentity.count({ where: { email } })).toBe(0);
    const draft = await prismaAdmin.registrationDraft.findFirstOrThrow({ where: { email } });
    expect(draft.consumedAt).toBeNull();
  });
});
