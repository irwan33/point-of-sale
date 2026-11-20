import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { prisma, prismaAdmin } from '../src/lib/prisma';
import { runWithTenantContext } from '../src/lib/tenant-context';

describe('baseline migrasi dan RLS tenant', () => {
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
});
