import { randomUUID } from 'node:crypto';

import { PLAN_CATALOG } from '@pos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { createTenant } from '../src/lib/tenant-provisioning';
import { deleteTenants } from './helpers/delete-tenants';

describe('konfigurasi paket di packages/shared adalah sumber tunggal', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
  });

  afterAll(async () => {
    await deleteTenants({ id: { in: tenantIds } });
    await app.close();
  });

  it.each(PLAN_CATALOG.map((plan) => [plan.code, plan] as const))('%s di database sama dengan konfigurasi (harga, batas, fitur)', async (code, entry) => {
    const plan = await prismaAdmin.plan.findUniqueOrThrow({
      where: { code },
      include: { features: { where: { enabled: true }, include: { feature: true } } },
    });
    expect({
      price: Number(plan.price),
      maxOutlets: plan.maxOutlets,
      maxStaff: plan.maxStaff,
      maxProducts: plan.maxProducts,
      features: plan.features.map((item) => item.feature.code).sort(),
    }).toEqual({
      price: entry.price,
      maxOutlets: entry.maxOutlets,
      maxStaff: entry.maxStaff,
      maxProducts: entry.maxProducts,
      features: [...entry.features].sort(),
    });
  });

  it('tenant USAHA melihat nama tampilan "Expert" dengan kode internal USAHA', async () => {
    const plan = await prismaAdmin.plan.findUniqueOrThrow({ where: { code: 'USAHA' } });
    const slug = `expert-${randomUUID().slice(0, 6)}`;
    const created = await prismaAdmin.$transaction((tx) => createTenant(tx, { name: slug, slug, ownerName: 'Pemilik', planId: plan.id }));
    tenantIds.push(created.tenant.id);
    const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: created.ownerId } });
    const token = app.jwt.sign({ sub: owner.id, tenantId: owner.tenantId, storeId: owner.storeId, name: owner.name, role: owner.role, sv: owner.sessionVersion });
    const res = await app.inject({ method: 'GET', url: '/api/v1/entitlements', headers: { host: `${slug}.localhost`, authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.plan).toMatchObject({ code: 'USAHA', name: 'Expert' });
  });
});
