import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { fakeOutbox } from '../src/lib/email';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { createTenant } from '../src/lib/tenant-provisioning';
import { deleteTenants } from './helpers/delete-tenants';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
const KOPISORE = '00000000-0000-0000-0000-000000000001';

async function databaseReachable(): Promise<boolean> {
  try {
    await Promise.race([
      prismaAdmin.$queryRaw`SELECT 1`,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1_500)),
    ]);
    return true;
  } catch {
    return false;
  }
}

const dbAvailable = await databaseReachable();

describe.runIf(dbAvailable)('provisioning tenant baru', () => {
  let app: TestApp;
  let adminToken = '';
  let planId = '';
  const createdTenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    const plan = await prismaAdmin.plan.findFirstOrThrow({
      where: { code: 'BASIC', isActive: true },
      select: { id: true },
    });
    planId = plan.id;

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/login',
      headers: { host: 'admin.localhost' },
      payload: {
        email: process.env.ADMIN_BOOTSTRAP_EMAIL,
        password: process.env.ADMIN_BOOTSTRAP_PASSWORD,
      },
    });
    expect(login.statusCode).toBe(200);
    adminToken = login.json().data.accessToken as string;
  });

  afterAll(async () => {
    await prismaAdmin.accountIdentity.deleteMany({ where: { email: { startsWith: 'admin-owner-' } } });
    if (createdTenantIds.length > 0) {
      await deleteTenants({ id: { in: createdTenantIds } });
    }
    await app.close();
  });

  it('jalur admin: paket pilihan (BASIC) lewat createTenant yang sama, tercatat di audit log tenant', async () => {
    const basic = await prismaAdmin.plan.findUniqueOrThrow({ where: { code: 'BASIC' } });
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/tenants',
      headers: { host: 'admin.localhost', authorization: `Bearer ${adminToken}` },
      payload: { name: `Basic Admin ${Date.now()}`, ownerName: 'Pemilik', planId: basic.id, trialDays: 14 },
    });
    expect(response.statusCode).toBe(200);
    const id = response.json().data.id as string;
    createdTenantIds.push(id);
    const subscription = await prismaAdmin.subscription.findUniqueOrThrow({ where: { tenantId: id }, include: { plan: true } });
    expect(subscription.plan.code).toBe('BASIC');
    const audit = await prismaAdmin.auditLog.findFirstOrThrow({ where: { tenantId: id, entityType: 'subscription' } });
    expect(audit).toMatchObject({ actorName: 'Admin platform', metadata: { planCode: 'BASIC' } });
  });

  it('membuat slug, store, OWNER, dan langsung dapat diakses lewat host tanpa restart', async () => {
    const displayName = `Pizza Test ${Date.now()}`;
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/tenants',
      headers: { host: 'admin.localhost', authorization: `Bearer ${adminToken}` },
      payload: {
        name: displayName,
        slug: `  ${displayName.toUpperCase()}  `,
        ownerName: 'Pemilik Pizza',
        planId,
        trialDays: 14,
      },
    });
    expect(response.statusCode).toBe(200);
    const tenant = response.json().data as {
      id: string;
      slug: string;
      status: string;
      subdomainUrl: string;
      ownerSetupPending: boolean;
      ownerSetupUrl: string;
    };
    createdTenantIds.push(tenant.id);
    expect(tenant.slug).toMatch(/^pizza-test-/);
    expect(tenant.status).toBe('TRIAL');
    expect(tenant.subdomainUrl).toContain(`${tenant.slug}.localhost`);
    expect(tenant.ownerSetupPending).toBe(true);
    expect(tenant.ownerSetupUrl).toContain('/setup-owner?token=');

    const stores = await prismaAdmin.store.count({ where: { tenantId: tenant.id } });
    const owners = await prismaAdmin.staff.count({ where: { tenantId: tenant.id, role: 'OWNER' } });
    expect(stores).toBe(1);
    expect(owners).toBe(1);
    expect((await prismaAdmin.subscription.findUnique({ where: { tenantId: tenant.id } }))?.planId).toBe(planId);

    const hostResponse = await app.inject({
      method: 'GET',
      url: '/api/v1/public/store',
      headers: { host: `${tenant.slug}.localhost` },
    });
    expect(hostResponse.statusCode).toBe(200);

    const owner = await prismaAdmin.staff.findFirstOrThrow({
      where: { tenantId: tenant.id, role: 'OWNER' },
      select: { id: true, setupTokenHash: true, setupTokenExpiresAt: true },
    });
    const firstToken = new URL(tenant.ownerSetupUrl).searchParams.get('token')!;
    expect(owner.setupTokenHash).not.toBe(firstToken);
    expect(owner.setupTokenHash).toHaveLength(64);
    expect(owner.setupTokenExpiresAt!.getTime()).toBeGreaterThan(Date.now());

    const weak = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/owner/setup',
      headers: { host: 'localhost' },
      payload: { token: firstToken, pin: '1234' },
    });
    expect(weak.statusCode).toBe(400);

    const reissue = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/tenants/${tenant.id}/owner-setup-link`,
      headers: { host: 'admin.localhost', authorization: `Bearer ${adminToken}` },
    });
    expect(reissue.statusCode).toBe(200);
    const secondToken = new URL(reissue.json().data.ownerSetupUrl).searchParams.get('token')!;

    const oldToken = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/owner/setup',
      headers: { host: 'localhost' },
      payload: { token: firstToken, pin: '5739' },
    });
    expect(oldToken.statusCode).toBe(400);

    const setup = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/owner/setup',
      headers: { host: 'localhost' },
      payload: { token: secondToken, pin: '5739' },
    });
    expect(setup.statusCode).toBe(200);

    const reused = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/owner/setup',
      headers: { host: 'localhost' },
      payload: { token: secondToken, pin: '5739' },
    });
    expect(reused.statusCode).toBe(400);

    const loginOwner = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/staff/login',
      headers: { host: `${tenant.slug}.localhost` },
      payload: { staffId: owner.id, pin: '5739' },
    });
    expect(loginOwner.statusCode).toBe(200);
    const ownerToken = loginOwner.json().data.token as string;

    const qrDenied = await app.inject({
      method: 'GET',
      url: '/api/v1/tables?limit=10',
      headers: { host: `${tenant.slug}.localhost`, authorization: `Bearer ${ownerToken}` },
    });
    expect(qrDenied.statusCode).toBe(402);
    expect(qrDenied.json().error.code).toBe('fitur_tidak_tersedia');

    const coreStore = await app.inject({
      method: 'GET',
      url: '/api/v1/store',
      headers: { host: `${tenant.slug}.localhost`, authorization: `Bearer ${ownerToken}` },
    });
    expect(coreStore.statusCode).toBe(200);
    const coreProducts = await app.inject({
      method: 'GET',
      url: '/api/v1/products?limit=10',
      headers: { host: `${tenant.slug}.localhost`, authorization: `Bearer ${ownerToken}` },
    });
    expect(coreProducts.statusCode).toBe(200);

    const storeId = (
      await prismaAdmin.store.findFirstOrThrow({
        where: { tenantId: tenant.id },
        select: { id: true },
      })
    ).id;
    const category = await prismaAdmin.category.create({
      data: { tenantId: tenant.id, storeId, name: `E2E-HPP-${Date.now()}` },
      select: { id: true },
    });
    const product = await prismaAdmin.product.create({
      data: {
        tenantId: tenant.id,
        storeId,
        categoryId: category.id,
        name: `E2E-HPP-PRODUCT-${Date.now()}`,
        price: 10_000,
        isTracked: false,
      },
      select: { id: true },
    });
    const hppDenied = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${product.id}/hpp`,
      headers: { host: `${tenant.slug}.localhost`, authorization: `Bearer ${ownerToken}` },
    });
    expect(hppDenied.statusCode).toBe(402);
    expect(hppDenied.json().error.code).toBe('fitur_tidak_tersedia');

    const audit = await prismaAdmin.adminAuditLog.findFirst({
      where: { tenantId: tenant.id, action: { contains: 'Membuat tenant' } },
      orderBy: { createdAt: 'desc' },
    });
    expect(JSON.stringify(audit?.after)).not.toContain(secondToken);
    expect(JSON.stringify(audit?.after)).toContain('ownerSetupTokenIssued');

    await prismaAdmin.tenant.update({
      where: { id: tenant.id },
      data: { status: 'SUSPENDED' },
    });
    const suspended = await app.inject({
      method: 'GET',
      url: '/api/v1/public/store',
      headers: { host: `${tenant.slug}.localhost` },
    });
    expect(suspended.statusCode).toBe(403);
    expect(suspended.json().error.message).toContain('tidak aktif');
  });

  it('form admin dengan email pemilik: identitas email tertaut ke OWNER tanpa password, pemberitahuan tanpa kode', async () => {
    const email = `admin-owner-${Date.now()}@example.com`;
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/tenants',
      headers: { host: 'admin.localhost', authorization: `Bearer ${adminToken}` },
      payload: { name: `Email Owner ${Date.now()}`, ownerName: 'Pemilik Email', ownerEmail: email.toUpperCase(), planId, trialDays: 14 },
    });
    expect(response.statusCode).toBe(200);
    const tenantId = response.json().data.id as string;
    createdTenantIds.push(tenantId);
    const owner = await prismaAdmin.staff.findFirstOrThrow({ where: { tenantId, role: 'OWNER' } });
    const identity = await prismaAdmin.accountIdentity.findUniqueOrThrow({ where: { email } });
    expect(identity).toMatchObject({ emailVerified: false, passwordHash: null });
    expect(await prismaAdmin.staffIdentity.count({ where: { staffId: owner.id, identityId: identity.id } })).toBe(1);
    const notice = fakeOutbox().filter((message) => message.to === email).at(-1)!;
    expect(notice.text).toContain('/lupa-password');
    expect(notice.text).not.toMatch(/\b\d{6}\b/);
  });

  it('rollback penuh jika pembuatan store gagal di tengah provisioning', async () => {
    const slug = `rollback-${Date.now()}`;
    const blockingStore = await prismaAdmin.store.create({
      data: { tenantId: KOPISORE, name: 'Blocking Store', slug },
      select: { id: true },
    });
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/tenants',
        headers: { host: 'admin.localhost', authorization: `Bearer ${adminToken}` },
        payload: { name: 'Rollback Tenant', slug, ownerName: 'Rollback', planId },
      });
      expect(response.statusCode).toBeGreaterThanOrEqual(400);
      expect(await prismaAdmin.tenant.count({ where: { slug } })).toBe(0);

      const created = await prismaAdmin.tenant.findFirst({ where: { slug }, select: { id: true } });
      expect(created).toBeNull();
    } finally {
      await prismaAdmin.store.deleteMany({ where: { id: blockingStore.id } });
    }
  });

  it('slug maksimal 30 karakter, tidak berubah setelah dibuat', async () => {
    const longName = 'A'.repeat(80);
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/tenants',
      headers: { host: 'admin.localhost', authorization: `Bearer ${adminToken}` },
      payload: { name: longName, slug: longName, ownerName: 'Long', planId },
    });
    expect(response.statusCode).toBe(200);
    const tenant = response.json().data as { id: string; slug: string };
    createdTenantIds.push(tenant.id);
    expect(tenant.slug).toHaveLength(30);
    expect(tenant.slug.startsWith('-')).toBe(false);
    expect(tenant.slug.endsWith('-')).toBe(false);

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/tenants/${tenant.id}`,
      headers: { host: 'admin.localhost', authorization: `Bearer ${adminToken}` },
      payload: { slug: 'changed-slug' },
    });
    expect(patch.statusCode).toBe(400);
    const unchanged = await prismaAdmin.tenant.findUniqueOrThrow({
      where: { id: tenant.id },
      select: { slug: true },
    });
    expect(unchanged.slug).toBe(tenant.slug);
  });

  it('menolak slug terlarang', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/tenants',
      headers: { host: 'admin.localhost', authorization: `Bearer ${adminToken}` },
      payload: {
        name: 'Tenant Admin',
        slug: 'Admin',
        ownerName: 'Admin',
        planId,
      },
    });
    expect(response.statusCode).toBe(400);
  });

  it('membatalkan seluruh pembuatan tenant bila langkah subscription gagal', async () => {
    const slug = `rollback-sub-${Date.now()}`;
    await expect(
      prismaAdmin.$transaction((tx) =>
        createTenant(tx, {
          name: 'Rollback Sub',
          slug,
          ownerName: 'Pemilik',
          planId: '00000000-0000-0000-0000-00000000dead',
        }),
      ),
    ).rejects.toThrow();
    expect(await prismaAdmin.tenant.findUnique({ where: { slug } })).toBeNull();
    expect(await prismaAdmin.store.count({ where: { slug } })).toBe(0);
  });
  it('detail tenant membawa email + alamat; hapus tenant butuh slug yang cocok lalu menghapus semua datanya', async () => {
    const email = `admin-owner-hapus-${Date.now()}@example.com`;
    const headers = { host: 'admin.localhost', authorization: `Bearer ${adminToken}` };
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/tenants',
      headers,
      payload: { name: `Hapus Saya ${Date.now()}`, ownerName: 'Pemilik Hapus', ownerEmail: email, planId, trialDays: 14 },
    });
    const { id, slug } = created.json().data as { id: string; slug: string };
    createdTenantIds.push(id);
    await prismaAdmin.store.updateMany({ where: { tenantId: id }, data: { address: 'Jl. Uji No. 1' } });

    const detail = await app.inject({ method: 'GET', url: `/api/v1/admin/tenants/${id}`, headers });
    expect(detail.json().data.contact).toEqual({ email, address: 'Jl. Uji No. 1' });

    const wrong = await app.inject({ method: 'DELETE', url: `/api/v1/admin/tenants/${id}`, headers, payload: { confirmSlug: 'bukan-slug' } });
    expect(wrong.statusCode).toBe(400);
    expect(await prismaAdmin.tenant.count({ where: { id } })).toBe(1);

    const removed = await app.inject({ method: 'DELETE', url: `/api/v1/admin/tenants/${id}`, headers, payload: { confirmSlug: slug } });
    expect(removed.statusCode).toBe(200);
    expect(await prismaAdmin.tenant.count({ where: { id } })).toBe(0);
    expect(await prismaAdmin.store.count({ where: { tenantId: id } })).toBe(0);
    expect(await prismaAdmin.staff.count({ where: { tenantId: id } })).toBe(0);
    expect(await prismaAdmin.adminAuditLog.count({ where: { entityId: id, action: { startsWith: 'Menghapus tenant' } } })).toBe(1);
    const again = await app.inject({ method: 'DELETE', url: `/api/v1/admin/tenants/${id}`, headers, payload: { confirmSlug: slug } });
    expect(again.statusCode).toBe(404);
  });
});
