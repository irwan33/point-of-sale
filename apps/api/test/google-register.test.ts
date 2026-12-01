import { createHash, randomUUID } from 'node:crypto';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { clearEntitlementsCache } from '../src/lib/entitlements';
import { verifyPin } from '../src/lib/password';
import { prismaAdmin } from '../src/lib/prisma';
import { FakeOidcProvider } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
type RegisterPayload = {
  draftToken: string;
  name: string;
  slug: string;
  consent: boolean;
  consentVersion: string;
  captchaToken: string;
  pin: string;
};
let ipCounter = 0;
let createdSlugs: string[] = [];

function nextIp(): string {
  ipCounter += 1;
  return `10.50.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`;
}

async function startFlow(app: TestApp, ip = nextIp()) {
  const started = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/google/start?mode=REGISTER',
    headers: { host: 'localhost' },
    remoteAddress: ip,
  });
  expect(started.statusCode).toBe(302);
  const cookie = (started.headers['set-cookie'] as string).split(';')[0] ?? '';
  const authorization = new URL(started.headers.location ?? '');
  const redirect = await fetch(authorization, { redirect: 'manual' });
  const target = new URL(redirect.headers.get('location') ?? '');
  return { cookie, state: authorization.searchParams.get('state') ?? '', code: target.searchParams.get('code') ?? '' };
}

describe('registrasi tenant dengan Google', () => {
  let provider: FakeOidcProvider;
  let app: TestApp;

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
  });

  async function cleanFixtures() {
    for (const slug of createdSlugs) {
      const tenant = await prismaAdmin.tenant.findUnique({ where: { slug } });
      if (!tenant) continue;
      await prismaAdmin.consentRecord.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.handoffCode.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.registrationDraft.deleteMany({ where: { tenantId: tenant.id } });
      await prismaAdmin.tenant.delete({ where: { id: tenant.id } });
    }
    createdSlugs = [];
    const identities = await prismaAdmin.googleIdentity.findMany({
      where: { googleSub: { startsWith: 'register-sub' } },
      select: { id: true },
    });
    const identityIds = identities.map((identity) => identity.id);
    await prismaAdmin.handoffCode.deleteMany({ where: { identityId: { in: identityIds } } });
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { identityId: { in: identityIds } } });
    await prismaAdmin.registrationDraft.deleteMany({ where: { googleSub: { startsWith: 'register-sub' } } });
    await prismaAdmin.googleIdentity.deleteMany({ where: { id: { in: identityIds } } });
    await prismaAdmin.store.deleteMany({ where: { name: 'Registration Conflict Store' } });
  }

  afterEach(cleanFixtures);

  afterAll(async () => {
    await cleanFixtures();
    await app.close();
    await provider.stop();
  });

  async function callback(flow: Awaited<ReturnType<typeof startFlow>>) {
    return app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?code=${encodeURIComponent(flow.code)}&state=${encodeURIComponent(flow.state)}`,
      headers: { host: 'localhost', cookie: flow.cookie },
    });
  }

  async function createDraft(options: { email?: string; ip?: string } = {}) {
    const key = randomUUID().slice(0, 8);
    const email = options.email ?? `register-${key}@example.com`;
    provider.setClaims({ sub: `register-sub-${key}`, email });
    const flow = await startFlow(app, options.ip);
    const response = await callback(flow);
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    return {
      flow,
      response,
      token: response.json().data.draftToken as string,
      identityId: response.json().data.identityId as string,
    };
  }

  function validPayload(draftToken: string, slug: string): RegisterPayload {
    return {
      draftToken,
      name: 'Kafe Registrasi',
      slug,
      consent: true,
      consentVersion: '2026-11',
      captchaToken: 'captcha-test',
      pin: '7395',
    };
  }

  function register(payload: unknown, ip = nextIp()) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/public/register/google',
      headers: { host: 'localhost', 'content-type': 'application/json' },
      remoteAddress: ip,
      payload: payload as Record<string, unknown>,
    });
  }

  function newSlug(prefix = 'reg') {
    const slug = `${prefix}-${randomUUID().slice(0, 8)}`;
    createdSlugs.push(slug);
    return slug;
  }

  async function expectNoRegistration(slug: string, draftToken: string) {
    expect(await prismaAdmin.tenant.findUnique({ where: { slug } })).toBeNull();
    const draft = await prismaAdmin.registrationDraft.findUniqueOrThrow({
      where: { tokenHash: createHash('sha256').update(draftToken).digest('hex') },
    });
    expect(draft.consumedAt).toBeNull();
    expect(await prismaAdmin.handoffCode.count({ where: { tenantSlug: slug } })).toBe(0);
  }

  it('membuat tenant TRIAL, OWNER, consent, PIN kuat, dan handoff sebagai kontrol valid', async () => {
    const { token, identityId } = await createDraft();
    const slug = newSlug();
    const response = await register(validPayload(token, slug));
    expect(response.statusCode).toBe(302);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['set-cookie']).toBeUndefined();
    const location = new URL(response.headers.location ?? '');
    expect(location.hostname).toBe(`${slug}.localhost`);
    expect(location.searchParams.get('code')).toBeTruthy();
    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug } });
    expect(tenant.status).toBe('TRIAL');
    const owner = await prismaAdmin.staff.findFirstOrThrow({ where: { tenantId: tenant.id, role: 'OWNER' } });
    expect(await verifyPin('7395', owner.pinHash)).toBe(true);
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { tenantId: tenant.id, identityId } })).toBe(1);
    expect(await prismaAdmin.consentRecord.count({ where: { tenantId: tenant.id, consentVersion: '2026-11' } })).toBe(1);
    expect(await prismaAdmin.handoffCode.count({ where: { tenantId: tenant.id } })).toBe(1);
  });

  it('tenant hasil pendaftaran punya subscription Starter TRIAL 14 hari dan POST /staff berhasil', async () => {
    const { token } = await createDraft();
    const slug = newSlug('sub');
    expect((await register(validPayload(token, slug))).statusCode).toBe(302);
    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({
      where: { slug },
      include: { subscription: { include: { plan: true } } },
    });
    expect(tenant.subscription?.plan.code).toBe('STARTER');
    expect(tenant.subscription?.currentPeriodEnd?.getTime()).toBe(tenant.trialEndsAt?.getTime());
    expect(Math.round(((tenant.trialEndsAt?.getTime() ?? 0) - tenant.createdAt.getTime()) / 86_400_000)).toBe(14);
    const owner = await prismaAdmin.staff.findFirstOrThrow({ where: { tenantId: tenant.id, role: 'OWNER' } });
    const jwt = app.jwt.sign({
      sub: owner.id,
      tenantId: owner.tenantId,
      storeId: owner.storeId,
      name: owner.name,
      role: owner.role,
      sv: owner.sessionVersion,
    });
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/staff',
      headers: { host: `${slug}.localhost`, authorization: `Bearer ${jwt}` },
      payload: { name: 'Kasir Baru', role: 'CASHIER', pin: '7395' },
    });
    expect(created.statusCode).toBe(200);
  });

  it('tenant trial memakai batas staf Growth: menambah dan mengundang staf sampai batas, lalu ditolak', async () => {
    const { token } = await createDraft();
    const slug = newSlug('growth');
    expect((await register(validPayload(token, slug))).statusCode).toBe(302);
    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({
      where: { slug },
      include: { subscription: { include: { plan: true, trialPlan: true } } },
    });
    expect(tenant.subscription?.plan.code).toBe('STARTER');
    expect(tenant.subscription?.trialPlan?.code).toBe('GROWTH');
    const limit = tenant.subscription?.trialPlan?.maxStaff ?? 0;
    expect(limit).toBeGreaterThan(tenant.subscription?.plan.maxStaff ?? 0);
    const owner = await prismaAdmin.staff.findFirstOrThrow({ where: { tenantId: tenant.id, role: 'OWNER' } });
    const headers = {
      host: `${slug}.localhost`,
      authorization: `Bearer ${app.jwt.sign({
        sub: owner.id,
        tenantId: owner.tenantId,
        storeId: owner.storeId,
        name: owner.name,
        role: owner.role,
        sv: owner.sessionVersion,
      })}`,
    };
    const pins = ['7395', '8406', '9517', '6284', '5173', '4062', '3951', '2840'];
    const addStaff = (index: number) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/staff',
        headers,
        payload: { name: `Manajer ${index}`, role: 'MANAGER', pin: pins[index] },
      });

    for (let index = 0; index < limit - 1; index += 1) {
      const created = await addStaff(index);
      expect(created.statusCode).toBe(200);
      const invited = await app.inject({
        method: 'POST',
        url: `/api/v1/staff/${created.json().data.id}/google-invitations`,
        headers,
        payload: { email: `manajer${index}-${slug}@example.com` },
      });
      expect(invited.statusCode).toBe(200);
    }
    expect(await prismaAdmin.staff.count({ where: { tenantId: tenant.id, isActive: true } })).toBe(limit);
    const over = await addStaff(limit - 1);
    expect(over.statusCode).toBe(403);
    expect(over.json().error.code).toBe('PLAN_LIMIT');
    expect(over.json().error.details.limit).toBe(limit);

    // Setelah trial berakhir batas kembali ke paket langganan (Starter).
    await prismaAdmin.tenant.update({ where: { id: tenant.id }, data: { trialEndsAt: new Date(Date.now() - 1_000) } });
    clearEntitlementsCache(tenant.id);
    const afterTrial = await addStaff(limit);
    expect(afterTrial.statusCode).toBe(403);
    expect(afterTrial.json().error.details.limit).toBe(tenant.subscription?.plan.maxStaff);
  });

  it('menolak slug tenant yang sudah digunakan tanpa efek samping', async () => {
    const { token } = await createDraft();
    const response = await register(validPayload(token, 'kopisore'));
    expect(response.statusCode).toBe(409);
    const draft = await prismaAdmin.registrationDraft.findUniqueOrThrow({
      where: { tokenHash: createHash('sha256').update(token).digest('hex') },
    });
    expect(draft.consumedAt).toBeNull();
    expect(await prismaAdmin.handoffCode.count({ where: { tenantSlug: 'kopisore' } })).toBe(0);
  });

  it('menolak slug tenant tidak valid tanpa efek samping', async () => {
    const { token } = await createDraft();
    const slug = 'a';
    const response = await register(validPayload(token, slug));
    expect(response.statusCode).toBe(400);
    await expectNoRegistration(slug, token);
  });

  it('menolak registrasi tanpa persetujuan tanpa efek samping', async () => {
    const { token } = await createDraft();
    const slug = newSlug('consent');
    const response = await register({ ...validPayload(token, slug), consent: false });
    expect(response.statusCode).toBe(400);
    await expectNoRegistration(slug, token);
  });

  it('menolak PIN lemah memakai daftar yang sama dengan setup OWNER', async () => {
    const { token } = await createDraft();
    const slug = newSlug('weak-pin');
    const response = await register({ ...validPayload(token, slug), pin: '2468' });
    expect(response.statusCode).toBe(400);
    await expectNoRegistration(slug, token);
  });

  it('menolak CAPTCHA yang gagal diverifikasi tanpa efek samping', async () => {
    const { token } = await createDraft();
    const slug = newSlug('captcha');
    const response = await register({ ...validPayload(token, slug), captchaToken: 'captcha-gagal' });
    expect(response.statusCode).toBe(400);
    await expectNoRegistration(slug, token);
  });

  it('menolak CAPTCHA yang hilang tanpa efek samping', async () => {
    const { token } = await createDraft();
    const slug = newSlug('captcha-missing');
    const { captchaToken: _omitted, ...payload } = validPayload(token, slug);
    const response = await register(payload);
    expect(response.statusCode).toBe(400);
    await expectNoRegistration(slug, token);
  });

  it('menolak CAPTCHA ketika verifier error tanpa efek samping', async () => {
    const { token } = await createDraft();
    const slug = newSlug('captcha-error');
    const response = await register({ ...validPayload(token, slug), captchaToken: 'captcha-provider-error' });
    expect(response.statusCode).toBe(400);
    await expectNoRegistration(slug, token);
  });

  it('menolak body registrasi lebih dari 16 KB tanpa efek samping', async () => {
    const { token } = await createDraft();
    const slug = newSlug('body');
    const response = await register({ ...validPayload(token, slug), captchaToken: 'a'.repeat(20_000) });
    expect(response.statusCode).toBe(413);
    await expectNoRegistration(slug, token);
  });

  it('menerbitkan draft registrasi dengan TTL tepat 24 jam', async () => {
    const { token } = await createDraft();
    const draft = await prismaAdmin.registrationDraft.findUniqueOrThrow({
      where: { tokenHash: createHash('sha256').update(token).digest('hex') },
    });
    expect(draft.expiresAt.getTime() - draft.createdAt.getTime()).toBe(24 * 60 * 60_000);
  });

  it('menolak draft registrasi kedaluwarsa tanpa efek samping', async () => {
    const { token } = await createDraft();
    const slug = newSlug('expired');
    await prismaAdmin.registrationDraft.update({
      where: { tokenHash: createHash('sha256').update(token).digest('hex') },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    const response = await register(validPayload(token, slug));
    expect(response.statusCode).toBe(400);
    await expectNoRegistration(slug, token);
  });

  it('menjalankan callback registrasi dua kali tanpa membuat draft kedua', async () => {
    const first = await createDraft();
    const second = await callback(first.flow);
    expect(second.statusCode).toBe(200);
    expect(second.json().data.draftToken).toBe(first.token);
    expect(await prismaAdmin.registrationDraft.count({ where: { googleSub: { startsWith: 'register-sub' } } })).toBe(1);
    expect(await prismaAdmin.googleIdentity.count({ where: { googleSub: { startsWith: 'register-sub' } } })).toBe(1);
  });

  it('menjaga callback dan formulir registrasi idempoten dengan satu tenant', async () => {
    const first = await createDraft();
    const repeatedCallback = await callback(first.flow);
    expect(repeatedCallback.json().data.draftToken).toBe(first.token);
    const slug = newSlug('idempotent');
    const firstResponse = await register(validPayload(first.token, slug));
    const repeatedResponse = await register(validPayload(first.token, newSlug('idempotent-retry')));
    expect(firstResponse.statusCode).toBe(302);
    expect(repeatedResponse.statusCode).toBe(302);
    expect(repeatedResponse.headers.location).toBe(firstResponse.headers.location);
    expect(await prismaAdmin.tenant.count({ where: { slug: { startsWith: 'idempotent-' } } })).toBe(1);
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { identityId: first.identityId } })).toBe(1);
  });

  it('memakai draft sekali dan tidak membuat tenant kedua saat slug diubah', async () => {
    const { token } = await createDraft();
    const slug = newSlug('single-use');
    expect((await register(validPayload(token, slug))).statusCode).toBe(302);
    const retrySlug = newSlug('single-use-retry');
    const retry = await register(validPayload(token, retrySlug));
    expect(retry.statusCode).toBe(302);
    expect(new URL(retry.headers.location ?? '').hostname).toBe(`${slug}.localhost`);
    expect(await prismaAdmin.tenant.findUnique({ where: { slug: retrySlug } })).toBeNull();
    expect(await prismaAdmin.tenant.count({ where: { slug: { startsWith: 'single-use-' } } })).toBe(1);
  });

  it('melakukan rollback seluruh perubahan ketika provisioning gagal', async () => {
    const { token, identityId } = await createDraft();
    const slug = newSlug('rollback');
    const owner = await prismaAdmin.staff.findFirstOrThrow({ where: { tenant: { slug: 'kopisore' }, role: 'OWNER' } });
    await prismaAdmin.store.create({
      data: { tenantId: owner.tenantId, name: 'Registration Conflict Store', slug },
    });
    const response = await register(validPayload(token, slug));
    expect(response.statusCode).toBe(409);
    expect(await prismaAdmin.tenant.findUnique({ where: { slug } })).toBeNull();
    expect(await prismaAdmin.staffGoogleIdentity.count({ where: { identityId } })).toBe(0);
    expect(await prismaAdmin.consentRecord.count({ where: { identityId } })).toBe(0);
    expect(await prismaAdmin.handoffCode.count({ where: { identityId } })).toBe(0);
    await expectNoRegistration(slug, token);
  });

  it('menangani balapan slug dengan satu pemenang dan satu konflik', async () => {
    const first = await createDraft();
    const second = await createDraft();
    const slug = newSlug('race');
    const responses = await Promise.all([
      register(validPayload(first.token, slug)),
      register(validPayload(second.token, slug)),
    ]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([302, 409]);
    expect(await prismaAdmin.tenant.count({ where: { slug } })).toBe(1);
    expect(await prismaAdmin.handoffCode.count({ where: { tenantSlug: slug } })).toBe(1);
  });

  it('menerapkan batas laju registrasi per IP', async () => {
    const ip = nextIp();
    const requests = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { token } = await createDraft();
      requests.push(await register(validPayload(token, 'kopisore'), ip));
    }
    expect(requests.map((response) => response.statusCode)).toEqual([409, 409, 409, 409, 409]);
    const sixth = await createDraft();
    expect((await register(validPayload(sixth.token, 'kopisore'), ip)).statusCode).toBe(429);
  });

  it('menerapkan batas laju registrasi per email identitas', async () => {
    const email = `register-limit-${randomUUID().slice(0, 8)}@example.com`;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { token } = await createDraft({ email });
      expect((await register(validPayload(token, 'kopisore'))).statusCode).toBe(409);
    }
    const sixth = await createDraft({ email });
    expect((await register(validPayload(sixth.token, 'kopisore'))).statusCode).toBe(429);
  });
});
