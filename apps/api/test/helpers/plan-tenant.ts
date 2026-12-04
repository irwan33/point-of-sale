import { randomUUID } from 'node:crypto';

import type { buildApp } from '../../src/app';
import { prismaAdmin } from '../../src/lib/prisma';
import { createTenant } from '../../src/lib/tenant-provisioning';

type App = Awaited<ReturnType<typeof buildApp>>;

/** Tenant baru berstatus ACTIVE pada paket `planCode` dengan pemanggil API sebagai OWNER. */
export async function tenantOnPlan(app: App, planCode: string, tenantIds: string[]) {
  const slug = `paket-${planCode.toLowerCase()}-${randomUUID().slice(0, 8)}`;
  const plan = await prismaAdmin.plan.findUniqueOrThrow({ where: { code: planCode } });
  const created = await prismaAdmin.$transaction((tx) => createTenant(tx, { name: slug, slug, ownerName: 'Pemilik', planId: plan.id }));
  tenantIds.push(created.tenant.id);
  await prismaAdmin.tenant.update({ where: { id: created.tenant.id }, data: { status: 'ACTIVE' } });
  const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: created.ownerId } });
  const headers = {
    host: `${slug}.localhost`,
    authorization: `Bearer ${app.jwt.sign({ sub: owner.id, tenantId: owner.tenantId, storeId: owner.storeId, name: owner.name, role: owner.role, sv: owner.sessionVersion })}`,
  };
  const call = async (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object) => {
    const res = await app.inject({ method, url: `/api/v1${url}`, headers, payload });
    const body = res.body ? res.json() : {};
    return { status: res.statusCode, data: body.data, error: body.error };
  };
  return { slug, tenantId: created.tenant.id, storeId: created.storeId, ownerId: created.ownerId, call };
}

export async function cleanupTenants(tenantIds: string[]) {
  await prismaAdmin.order.deleteMany({ where: { tenantId: { in: tenantIds } } });
  // Bahan dirujuk Restrict oleh resep dan pergerakan stok; hapus perujuknya dulu.
  await prismaAdmin.recipeItem.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await prismaAdmin.stockMovement.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await prismaAdmin.expense.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await prismaAdmin.tenant.deleteMany({ where: { id: { in: tenantIds } } });
}
