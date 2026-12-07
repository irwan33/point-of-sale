import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import { prismaAdmin } from '../src/lib/prisma';
import { createTenant } from '../src/lib/tenant-provisioning';

const MIGRATION = fileURLToPath(
  new URL('../../../packages/db/prisma/migrations/20261207140000_remove_legacy_plans/migration.sql', import.meta.url),
);

/** Migrasi penghapusan Starter/Growth/Pro: tenant pindah ke Expert, invoice lama tetap menyimpan nama paket lama. */
describe('migrasi hapus paket Starter, Growth, Pro', () => {
  const tenantIds: string[] = [];

  afterAll(async () => {
    await prismaAdmin.invoice.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prismaAdmin.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    await prismaAdmin.plan.deleteMany({ where: { code: { in: ['STARTER', 'GROWTH', 'PRO'] } } });
  });

  it('memindahkan langganan dan invoice ke Expert lalu menghapus paket lama; katalog hanya Basic dan Expert', async () => {
    expect((await prismaAdmin.plan.findMany({ select: { code: true }, orderBy: { code: 'asc' } })).map((plan) => plan.code)).toEqual(['BASIC', 'USAHA']);
    const legacy = await prismaAdmin.plan.create({
      data: { code: 'STARTER', name: 'Starter', price: 99_000, maxOutlets: 1, maxStaff: 2, maxProducts: 50 },
    });
    const slug = `legacy-${randomUUID().slice(0, 8)}`;
    const { tenant } = await prismaAdmin.$transaction((tx) => createTenant(tx, { name: 'Usaha Lama', slug, ownerName: 'Pemilik', planId: legacy.id }));
    tenantIds.push(tenant.id);
    const now = new Date();
    await prismaAdmin.invoice.create({
      data: {
        tenantId: tenant.id,
        invoiceNo: `INV-LEGACY-${randomUUID().slice(0, 8)}`,
        planId: legacy.id,
        planName: 'Starter',
        periodStart: now,
        periodEnd: now,
        dueAt: now,
        baseAmount: 99_000,
        uniqueCode: 1,
        totalAmount: 99_000,
      },
    });

    await prismaAdmin.$executeRawUnsafe(readFileSync(MIGRATION, 'utf8'));

    const expert = await prismaAdmin.plan.findUniqueOrThrow({ where: { code: 'USAHA' } });
    expect((await prismaAdmin.subscription.findUniqueOrThrow({ where: { tenantId: tenant.id } })).planId).toBe(expert.id);
    const invoice = await prismaAdmin.invoice.findFirstOrThrow({ where: { tenantId: tenant.id } });
    expect(invoice).toMatchObject({ planId: expert.id, planName: 'Starter' });
    expect(Number(invoice.totalAmount)).toBe(99_000);
    expect(await prismaAdmin.plan.count({ where: { code: { in: ['STARTER', 'GROWTH', 'PRO'] } } })).toBe(0);
  });
});
