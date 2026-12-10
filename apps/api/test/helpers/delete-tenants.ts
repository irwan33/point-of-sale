import type { Prisma } from '@pos/db';

import { prismaAdmin } from '../../src/lib/prisma';

/**
 * Hapus tenant tes beserta datanya. InnoDB memeriksa foreign key RESTRICT baris per baris saat cascade
 * (PostgreSQL di akhir statement), jadi perujuk kategori, bahan, dan supplier dihapus lebih dulu.
 */
export async function deleteTenants(where: Prisma.TenantWhereInput): Promise<void> {
  const ids = (await prismaAdmin.tenant.findMany({ where, select: { id: true } })).map(
    (tenant) => tenant.id,
  );
  if (ids.length === 0) return;
  const tenantId = { in: ids };
  await prismaAdmin.order.deleteMany({ where: { tenantId } });
  await prismaAdmin.recipeItem.deleteMany({ where: { tenantId } });
  await prismaAdmin.modifierEffect.deleteMany({ where: { tenantId } });
  await prismaAdmin.stockMovement.deleteMany({ where: { tenantId } });
  await prismaAdmin.purchaseItem.deleteMany({ where: { tenantId } });
  await prismaAdmin.purchase.deleteMany({ where: { tenantId } });
  await prismaAdmin.product.deleteMany({ where: { tenantId } });
  await prismaAdmin.tenant.deleteMany({ where: { id: tenantId } });
}
