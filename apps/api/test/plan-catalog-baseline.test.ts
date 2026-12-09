import { describe, expect, it } from 'vitest';

import { prismaAdmin } from '../src/lib/prisma';

/**
 * Migrasi awal MariaDB membawa keadaan akhir migrasi PostgreSQL (termasuk 20261207140000_remove_legacy_plans):
 * katalog hanya Basic dan Expert (kode USAHA), tanpa Starter/Growth/Pro.
 */
describe('katalog paket dari migrasi awal MariaDB', () => {
  it('hanya BASIC dan USAHA', async () => {
    const plans = await prismaAdmin.plan.findMany({
      select: { code: true },
      orderBy: { code: 'asc' },
    });
    expect(plans.map((plan) => plan.code)).toEqual(['BASIC', 'USAHA']);
    expect(
      await prismaAdmin.plan.count({ where: { code: { in: ['STARTER', 'GROWTH', 'PRO'] } } }),
    ).toBe(0);
    expect(await prismaAdmin.feature.count()).toBe(12);
  });
});
