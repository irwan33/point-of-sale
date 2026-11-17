import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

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
      where: { code: 'STARTER', isActive: true },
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
    if (createdTenantIds.length > 0) {
      await prismaAdmin.tenant.deleteMany({ where: { id: { in: createdTenantIds } } });
    }
    await app.close();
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

    const hostResponse = await app.inject({
      method: 'GET',
      url: '/api/v1/public/store',
      headers: { host: `${tenant.slug}.localhost` },
    });
    expect(hostResponse.statusCode).toBe(200);

    const token = new URL(tenant.ownerSetupUrl).searchParams.get('token')!;
    const setup = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/owner/setup',
      headers: { host: 'localhost' },
      payload: { token, pin: '2468' },
    });
    expect(setup.statusCode).toBe(200);

    const loginOwner = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/staff/login',
      headers: { host: `${tenant.slug}.localhost` },
      payload: {
        staffId: (
          await prismaAdmin.staff.findFirstOrThrow({
            where: { tenantId: tenant.id, role: 'OWNER' },
            select: { id: true },
          })
        ).id,
        pin: '2468',
      },
    });
    expect(loginOwner.statusCode).toBe(200);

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
});
