import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { prisma, prismaAdmin } from '../src/lib/prisma';
import { runWithTenantContext } from '../src/lib/tenant-context';

/** Pengganti RLS PostgreSQL: filter tenant di client Prisma (apps/api/src/lib/prisma.ts). */
describe('isolasi tenant di client Prisma', () => {
  let tenantA: { id: string };
  let tenantB: { id: string };

  beforeAll(async () => {
    const staffGroups = await prismaAdmin.staff.groupBy({
      by: ['tenantId'],
      _count: { _all: true },
    });
    if (staffGroups.length < 1) throw new Error('Seed tenant dengan staf diperlukan.');
    tenantA = { id: staffGroups[0]!.tenantId };
    tenantB = { id: randomUUID() };
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('tenant client hanya membaca staf dari tenant konteks', async () => {
    const rows = await runWithTenantContext({ tenantId: tenantA.id, source: 'staff' }, async () =>
      prisma.staff.findMany({ select: { tenantId: true } }),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((row) => row.tenantId))).toEqual(new Set([tenantA.id]));
  });

  it('tenant client tidak dapat membaca staf tenant lain', async () => {
    const rows = await runWithTenantContext({ tenantId: tenantB.id, source: 'staff' }, async () =>
      prisma.staff.findMany({ select: { tenantId: true } }),
    );
    expect(rows.some((row) => row.tenantId === tenantA.id)).toBe(false);
  });
  it('findUnique berdasarkan id tidak mengembalikan baris tenant lain', async () => {
    const other = await prismaAdmin.staff.findFirstOrThrow({
      where: { tenantId: tenantA.id },
      select: { id: true },
    });
    const row = await runWithTenantContext({ tenantId: tenantB.id, source: 'staff' }, async () =>
      prisma.staff.findUnique({ where: { id: other.id } }),
    );
    expect(row).toBeNull();
    const tenant = await runWithTenantContext({ tenantId: tenantB.id, source: 'staff' }, async () =>
      prisma.tenant.findUnique({ where: { id: tenantA.id } }),
    );
    expect(tenant).toBeNull();
  });

  it('update/delete baris tenant lain tidak mengubah apa pun', async () => {
    const other = await prismaAdmin.staff.findFirstOrThrow({
      where: { tenantId: tenantA.id },
      select: { id: true, name: true },
    });
    const result = await runWithTenantContext({ tenantId: tenantB.id, source: 'staff' }, async () =>
      prisma.staff.updateMany({ where: { id: other.id }, data: { name: 'Diretas' } }),
    );
    expect(result.count).toBe(0);
    await expect(
      runWithTenantContext({ tenantId: tenantB.id, source: 'staff' }, async () =>
        prisma.staff.delete({ where: { id: other.id } }),
      ),
    ).rejects.toThrow();
    expect((await prismaAdmin.staff.findUniqueOrThrow({ where: { id: other.id } })).name).toBe(
      other.name,
    );
  });

  it('menulis data dengan tenantId lain ditolak, termasuk nested dan di dalam transaksi', async () => {
    const category = {
      tenantId: tenantA.id,
      storeId: randomUUID(),
      name: `x-${randomUUID().slice(0, 6)}`,
    };
    await expect(
      runWithTenantContext({ tenantId: tenantB.id, source: 'staff' }, async () =>
        prisma.category.create({ data: category as never }),
      ),
    ).rejects.toThrow('tenant lain');
    await expect(
      runWithTenantContext({ tenantId: tenantB.id, source: 'staff' }, async () =>
        prisma.$transaction(async (tx) => tx.category.createMany({ data: [category as never] })),
      ),
    ).rejects.toThrow('tenant lain');
    await expect(
      runWithTenantContext({ tenantId: tenantB.id, source: 'staff' }, async () =>
        prisma.store.update({
          where: { id: randomUUID() },
          data: { categories: { create: [category as never] } } as never,
        }),
      ),
    ).rejects.toThrow('tenant lain');
  });

  it('di dalam transaksi tenant, baca tetap difilter', async () => {
    const rows = await runWithTenantContext({ tenantId: tenantB.id, source: 'staff' }, async () =>
      prisma.$transaction(async (tx) => tx.staff.findMany({ where: { tenantId: tenantA.id } })),
    );
    expect(rows).toEqual([]);
  });
});
