import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { hashPin } from '../src/lib/password';
import { prismaAdmin } from '../src/lib/prisma';
import { createTenant } from '../src/lib/tenant-provisioning';
import { deleteTenants } from './helpers/delete-tenants';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
type StaffRow = {
  id: string;
  tenantId: string;
  storeId: string;
  name: string;
  role: 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN';
  sessionVersion: number;
};

describe('minimal satu OWNER aktif per tenant', () => {
  let app: TestApp;
  const tenantIds: string[] = [];
  const identityIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await prismaAdmin.staffIdentity.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prismaAdmin.accountIdentity.deleteMany({ where: { id: { in: identityIds } } });
    await deleteTenants({ id: { in: tenantIds } });
    await app.close();
  });

  async function tenantWithOwners(count: number) {
    const slug = `owner-${randomUUID().slice(0, 8)}`;
    const plan = await prismaAdmin.plan.findUniqueOrThrow({ where: { code: 'USAHA' } });
    const result = await prismaAdmin.$transaction((tx) =>
      createTenant(tx, { name: 'Tenant Owner', slug, ownerName: 'Owner Satu', planId: plan.id }),
    );
    const tenant = result.tenant;
    tenantIds.push(tenant.id);
    const owners = [(await prismaAdmin.staff.findUniqueOrThrow({ where: { id: result.ownerId } })) as StaffRow];
    for (let index = 1; index < count; index += 1) {
      owners.push(
        (await prismaAdmin.staff.create({
          data: {
            tenantId: tenant.id,
            storeId: result.storeId,
            name: `Owner ${index + 1}`,
            role: 'OWNER',
            pinHash: await hashPin('7395'),
          },
        })) as StaffRow,
      );
    }
    return { slug, owners };
  }

  function bearer(staff: StaffRow) {
    const { id, tenantId, storeId, name, role, sessionVersion } = staff;
    return `Bearer ${app.jwt.sign({ sub: id, tenantId, storeId, name, role, sv: sessionVersion })}`;
  }

  function patch(slug: string, actor: StaffRow, url: string, payload: object) {
    return app.inject({
      method: 'PATCH',
      url,
      headers: { host: `${slug}.localhost`, authorization: bearer(actor) },
      payload,
    });
  }

  const activeOwners = (tenantId: string) =>
    prismaAdmin.staff.count({ where: { tenantId, role: 'OWNER', isActive: true } });

  it('menolak menurunkan peran OWNER aktif terakhir', async () => {
    const { slug, owners } = await tenantWithOwners(1);
    const [owner] = owners as [StaffRow];
    const response = await patch(slug, owner, `/api/v1/staff/${owner.id}`, { role: 'MANAGER' });
    expect(response.statusCode).toBe(409);
    expect(await activeOwners(owner.tenantId)).toBe(1);
    expect((await prismaAdmin.staff.findUniqueOrThrow({ where: { id: owner.id } })).sessionVersion).toBe(1);
  });

  it('menolak menonaktifkan OWNER aktif terakhir', async () => {
    const { slug, owners } = await tenantWithOwners(1);
    const [owner] = owners as [StaffRow];
    const response = await patch(slug, owner, `/api/v1/staff/${owner.id}/status`, { isActive: false });
    expect(response.statusCode).toBe(409);
    expect(await activeOwners(owner.tenantId)).toBe(1);
  });

  it('menurunkan satu dari dua OWNER sebagai kontrol positif', async () => {
    const { slug, owners } = await tenantWithOwners(2);
    const [first, second] = owners as [StaffRow, StaffRow];
    const response = await patch(slug, first, `/api/v1/staff/${second.id}`, { role: 'MANAGER' });
    expect(response.statusCode).toBe(200);
    expect(await activeOwners(first.tenantId)).toBe(1);
  });

  it.each([
    ['menurunkan peran', (id: string) => `/api/v1/staff/${id}`, { role: 'MANAGER' }],
    ['menonaktifkan', (id: string) => `/api/v1/staff/${id}/status`, { isActive: false }],
  ] as const)('tidak meloloskan dua permintaan bersamaan %s dua OWNER', async (_label, url, payload) => {
    for (let round = 0; round < 5; round += 1) {
      const { slug, owners } = await tenantWithOwners(2);
      const [first, second] = owners as [StaffRow, StaffRow];
      const responses = await Promise.all([
        patch(slug, first, url(second.id), payload),
        patch(slug, second, url(first.id), payload),
      ]);
      expect(responses.filter((response) => response.statusCode === 200)).toHaveLength(1);
      expect(await activeOwners(first.tenantId)).toBe(1);
    }
  });
});
