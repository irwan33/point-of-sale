import type { Prisma } from '@pos/db';

import { prismaAdmin } from './prisma';

/**
 * Hapus tenant beserta datanya. InnoDB memeriksa foreign key RESTRICT baris per baris saat cascade
 * (PostgreSQL di akhir statement), jadi perujuk kategori, bahan, dan supplier dihapus lebih dulu.
 */
export async function deleteTenants(where: Prisma.TenantWhereInput): Promise<void> {
  const ids = (await prismaAdmin.tenant.findMany({ where, select: { id: true } })).map(
    (tenant) => tenant.id,
  );
  if (ids.length === 0) return;
  const tenantId = { in: ids };
  await prismaAdmin.$transaction([
    prismaAdmin.order.deleteMany({ where: { tenantId } }),
    prismaAdmin.recipeItem.deleteMany({ where: { tenantId } }),
    prismaAdmin.modifierEffect.deleteMany({ where: { tenantId } }),
    prismaAdmin.stockMovement.deleteMany({ where: { tenantId } }),
    prismaAdmin.purchaseItem.deleteMany({ where: { tenantId } }),
    prismaAdmin.purchase.deleteMany({ where: { tenantId } }),
    prismaAdmin.product.deleteMany({ where: { tenantId } }),
    prismaAdmin.tenant.deleteMany({ where: { id: tenantId } }),
  ]);
}
