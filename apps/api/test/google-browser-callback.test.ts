import { randomUUID } from 'node:crypto';

import { SignJWT } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { prismaAdmin } from '../src/lib/prisma';
import { FakeOidcProvider } from './oidc/fake-provider';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
type Flow = { cookie: string; state: string; code: string };

const HTML = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
const SUB_PREFIX = 'browser-';
let ipCounter = 0;

function setCookies(response: { headers: Record<string, unknown> }): string[] {
  return ([] as string[]).concat((response.headers['set-cookie'] as string | string[] | undefined) ?? []);
}

/** URL tujuan hanya boleh memuat kode alasan; tidak pernah token, kode, state, atau sub. */
function expectReason(response: { statusCode: number; headers: Record<string, unknown> }, reason: string, secrets: string[]) {
  expect(response.statusCode).toBe(302);
  const location = String(response.headers.location ?? '');
  const url = new URL(location, 'http://localhost');
  expect(url.pathname).toBe('/auth/error');
  expect([...url.searchParams.keys()]).toEqual(['alasan']);
  expect(url.searchParams.get('alasan')).toBe(reason);
  for (const secret of secrets.filter(Boolean)) expect(location).not.toContain(secret);
  expect(setCookies(response).some((cookie) => /^tenant_(session|refresh)=[^;]/.test(cookie))).toBe(false);
}

describe('callback Google untuk navigasi browser', () => {
  let provider: FakeOidcProvider;
  let app: TestApp;

  async function cleanFixtures() {
    const identities = await prismaAdmin.googleIdentity.findMany({
      where: { googleSub: { startsWith: SUB_PREFIX } },
      select: { id: true },
    });
    const identityIds = identities.map((identity) => identity.id);
    await prismaAdmin.handoffCode.deleteMany({ where: { identityId: { in: identityIds } } });
    await prismaAdmin.staffGoogleIdentity.deleteMany({ where: { identityId: { in: identityIds } } });
    await prismaAdmin.registrationDraft.deleteMany({ where: { googleSub: { startsWith: SUB_PREFIX } } });
    await prismaAdmin.googleIdentity.deleteMany({ where: { id: { in: identityIds } } });
  }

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
  });

  beforeEach(async () => {
    provider.setTokenOverrides({});
    provider.setClaims({ sub: `${SUB_PREFIX}${randomUUID()}`, email: `${randomUUID().slice(0, 8)}@example.com` });
    await cleanFixtures();
  });

  afterAll(async () => {
    process.env.SELF_SIGNUP_ENABLED = 'true';
    resetEnvCache();
    await cleanFixtures();
    await app.close();
    await provider.stop();
  });

  async function startFlow(mode: 'LOGIN' | 'REGISTER', tenant?: string): Promise<Flow> {
    const started = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/start?mode=${mode}${tenant ? `&tenant=${tenant}` : ''}`,
      headers: { host: 'localhost', accept: HTML },
      remoteAddress: `10.97.0.${++ipCounter}`,
    });
    expect(started.statusCode).toBe(302);
    expect(started.headers['referrer-policy']).toBe('no-referrer');
    const cookie = (started.headers['set-cookie'] as string).split(';')[0] ?? '';
    const authorization = new URL(started.headers.location ?? '');
    const redirect = await fetch(authorization, { redirect: 'manual' });
    const target = new URL(redirect.headers.get('location') ?? '');
    return { cookie, state: authorization.searchParams.get('state') ?? '', code: target.searchParams.get('code') ?? '' };
  }

  function callback(flow: Flow, options: { accept?: string; state?: string; extra?: string } = {}) {
    return app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?code=${encodeURIComponent(flow.code)}&state=${encodeURIComponent(options.state ?? flow.state)}${options.extra ?? ''}`,
      headers: { host: 'localhost', cookie: flow.cookie, accept: options.accept ?? HTML },
    });
  }

  async function linkToKopisore(sub: string) {
    const owner = await prismaAdmin.staff.findFirstOrThrow({
      where: { role: 'OWNER', isActive: true, tenant: { slug: 'kopisore' } },
    });
    const identity = await prismaAdmin.googleIdentity.create({
      data: { googleSub: sub, email: `${sub}@example.com`, emailVerified: true, name: 'Browser' },
    });
    provider.setClaims({ sub, email: `${sub}@example.com` });
    const existing = await prismaAdmin.staffGoogleIdentity.findFirst({ where: { staffId: owner.id } });
    if (existing) await prismaAdmin.staffGoogleIdentity.delete({ where: { id: existing.id } });
    await prismaAdmin.staffGoogleIdentity.create({
      data: { tenantId: owner.tenantId, staffId: owner.id, identityId: identity.id },
    });
    return { owner, identity };
  }

  async function pickerCookie() {
    const sub = `${SUB_PREFIX}${randomUUID()}`;
    const { identity, owner } = await linkToKopisore(sub);
    const flow = await startFlow('LOGIN');
    const response = await callback(flow);
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe('/pilih-tenant');
    const cookie = setCookies(response).find((value) => value.startsWith('tenant_picker='));
    expect(cookie).toBeDefined();
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).not.toContain('Domain=');
    expect(String(response.headers.location)).not.toContain(sub);
    return { cookie: cookie!.split(';')[0]!, identity, owner, flow };
  }

  function selectTenant(cookie: string, tenant: string, headers: Record<string, string> = {}) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/auth/google/select-tenant',
      headers: {
        host: 'localhost',
        accept: HTML,
        cookie,
        origin: 'http://localhost:3000',
        'content-type': 'application/x-www-form-urlencoded',
        ...headers,
      },
      payload: `tenant=${encodeURIComponent(tenant)}`,
    });
  }

  it('mengarahkan pendaftaran browser ke /daftar/usaha dengan draf di cookie host-only, bukan di URL', async () => {
    const flow = await startFlow('REGISTER');
    const response = await callback(flow);
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe('/daftar/usaha');
    const cookie = setCookies(response).find((value) => value.startsWith('registration_draft='));
    expect(cookie).toMatch(/^registration_draft=[A-Za-z0-9_-]{20,}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=86400$/);
    const draft = await prismaAdmin.registrationDraft.findFirst({ where: { email: { contains: '@example.com' } }, orderBy: { createdAt: 'desc' } });
    expect(draft).not.toBeNull();
    for (const secret of [flow.code, flow.state, draft!.googleSub, cookie!.split(';')[0]!.split('=')[1]!]) {
      expect(String(response.headers.location)).not.toContain(secret);
    }
  });

  it('tetap membalas JSON REGISTRATION untuk klien API tanpa Accept text/html', async () => {
    const flow = await startFlow('REGISTER');
    const response = await callback(flow, { accept: 'application/json' });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.status).toBe('REGISTRATION');
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('mengarahkan login identitas belum terdaftar ke /daftar/usaha bila pendaftaran mandiri aktif', async () => {
    const response = await callback(await startFlow('LOGIN'));
    expect(response.headers.location).toBe('/daftar/usaha');
    expect(setCookies(response).some((value) => value.startsWith('registration_draft='))).toBe(true);
  });

  it('mengarahkan login identitas belum terdaftar ke akun_belum_terdaftar bila pendaftaran mandiri mati', async () => {
    process.env.SELF_SIGNUP_ENABLED = 'false';
    resetEnvCache();
    try {
      const flow = await startFlow('LOGIN');
      const response = await callback(flow);
      expectReason(response, 'akun_belum_terdaftar', [flow.code, flow.state]);
      expect(await prismaAdmin.registrationDraft.count({ where: { googleSub: { startsWith: SUB_PREFIX } } })).toBe(0);
    } finally {
      process.env.SELF_SIGNUP_ENABLED = 'true';
      resetEnvCache();
    }
  });

  it('mengarahkan login dari halaman tenant untuk identitas belum terdaftar ke akun_belum_terdaftar', async () => {
    const flow = await startFlow('LOGIN', 'kopisore');
    expectReason(await callback(flow), 'akun_belum_terdaftar', [flow.code, flow.state]);
  });

  it('mengarahkan identitas bertenant ke /pilih-tenant lalu handoff 302 setelah memilih', async () => {
    const { cookie, owner } = await pickerCookie();
    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/google/tenants',
      headers: { host: 'localhost', cookie },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().data.tenants).toEqual([{ slug: 'kopisore', name: expect.any(String), role: 'OWNER' }]);
    const before = await prismaAdmin.handoffCode.count({ where: { staffId: owner.id } });
    const response = await selectTenant(cookie, 'kopisore');
    expect(response.statusCode).toBe(302);
    const location = new URL(String(response.headers.location));
    expect(location.host).toBe('kopisore.localhost:3000');
    expect(location.pathname).toBe('/api/v1/auth/google/handoff');
    expect(setCookies(response)).toContain('tenant_picker=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    expect(await prismaAdmin.handoffCode.count({ where: { staffId: owner.id } })).toBe(before + 1);
  });

  it.each([
    ['tenant asing', 'tenant-lain', {}, 'akun_belum_terdaftar'],
    ['Origin asing', 'kopisore', { origin: 'https://evil.example' }, 'login_gagal'],
  ] as const)('menolak pilihan tenant dengan %s tanpa membuat kode handoff', async (_label, tenant, headers, reason) => {
    const { cookie, owner } = await pickerCookie();
    const before = await prismaAdmin.handoffCode.count({ where: { staffId: owner.id } });
    expectReason(await selectTenant(cookie, tenant, headers), reason, []);
    expect(await prismaAdmin.handoffCode.count({ where: { staffId: owner.id } })).toBe(before);
  });

  it.each([
    ['tanpa cookie', async () => ''],
    ['cookie OAuth dipakai sebagai cookie pemilih', async () => `tenant_picker=${(await (async () => {
      const flow = await startFlow('LOGIN');
      return flow.cookie.split('=').slice(1).join('=');
    })())}`],
    ['cookie berrahasia benar tanpa purpose tenant_picker', async () => `tenant_picker=${await new SignJWT({ purpose: 'lain', identityId: randomUUID() })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode(process.env.JWT_SECRET ?? ''))}`],
    ['cookie ditandatangani rahasia lain', async () => `tenant_picker=${await new SignJWT({ purpose: 'tenant_picker', identityId: randomUUID() })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode('rahasia-lain-yang-panjangnya-lebih-dari-32-karakter'))}`],
  ])('menolak pemilih tenant %s', async (_label, makeCookie) => {
    const cookie = await makeCookie();
    const before = await prismaAdmin.handoffCode.count();
    expectReason(await selectTenant(cookie, 'kopisore'), 'sesi_kedaluwarsa', []);
    expect(await prismaAdmin.handoffCode.count()).toBe(before);
    const list = await app.inject({ method: 'GET', url: '/api/v1/auth/google/tenants', headers: { host: 'localhost', cookie } });
    expect(list.statusCode).toBe(401);
  });

  it('langsung handoff bila login dimulai dari halaman tenant yang tertaut', async () => {
    await linkToKopisore(`${SUB_PREFIX}${randomUUID()}`);
    const response = await callback(await startFlow('LOGIN', 'kopisore'));
    expect(response.statusCode).toBe(302);
    expect(new URL(String(response.headers.location)).host).toBe('kopisore.localhost:3000');
  });

  it('mengarahkan state salah ke sesi_kedaluwarsa', async () => {
    const flow = await startFlow('LOGIN');
    expectReason(await callback(flow, { state: 'state-yang-salah' }), 'sesi_kedaluwarsa', [flow.code, flow.state]);
  });

  it('mengarahkan email_verified false ke email_belum_terverifikasi tanpa identitas tersimpan', async () => {
    provider.setTokenOverrides({ emailVerified: false });
    const flow = await startFlow('LOGIN');
    expectReason(await callback(flow), 'email_belum_terverifikasi', [flow.code, flow.state]);
    expect(await prismaAdmin.googleIdentity.count({ where: { googleSub: { startsWith: SUB_PREFIX } } })).toBe(0);
  });

  it('mengarahkan nonce salah ke login_gagal', async () => {
    provider.setTokenOverrides({ nonce: 'nonce-lain' });
    const flow = await startFlow('LOGIN');
    expectReason(await callback(flow), 'login_gagal', [flow.code, flow.state]);
  });

  it('mengarahkan pembatalan di Google ke login_dibatalkan', async () => {
    const flow = await startFlow('LOGIN');
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?error=access_denied&state=${encodeURIComponent(flow.state)}`,
      headers: { host: 'localhost', cookie: flow.cookie, accept: HTML },
    });
    expectReason(response, 'login_dibatalkan', [flow.state]);
  });

  it('mengarahkan tujuan redirect asing ke login_gagal tanpa mengikuti tujuan', async () => {
    const flow = await startFlow('LOGIN');
    const response = await callback(flow, { extra: `&return_url=${encodeURIComponent('https://evil.example/')}` });
    expectReason(response, 'login_gagal', [flow.code, flow.state, 'evil']);
  });

  it('mengarahkan kode handoff yang dipakai dua kali ke tautan_tidak_valid tanpa sesi kedua', async () => {
    await linkToKopisore(`${SUB_PREFIX}${randomUUID()}`);
    const response = await callback(await startFlow('LOGIN', 'kopisore'));
    const handoff = new URL(String(response.headers.location));
    const consume = () =>
      app.inject({
        method: 'GET',
        url: `${handoff.pathname}${handoff.search}`,
        headers: { host: handoff.host, accept: HTML },
      });
    const first = await consume();
    expect(first.statusCode).toBe(302);
    expect(first.headers.location).toBe('/app/home');
    expectReason(await consume(), 'tautan_tidak_valid', [handoff.searchParams.get('code') ?? '']);
  });

  it('mengarahkan batas laju mulai OAuth ke terlalu_banyak_percobaan', async () => {
    let response;
    for (let attempt = 0; attempt < 21; attempt += 1) {
      response = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/google/start?mode=LOGIN',
        headers: { host: 'localhost', accept: HTML },
        remoteAddress: '10.97.1.1',
      });
    }
    expectReason(response!, 'terlalu_banyak_percobaan', []);
  });
});
