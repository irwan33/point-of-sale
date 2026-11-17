import { getEnv } from '../src/env';
import { prismaAdmin } from '../src/lib/prisma';
import { provisionTenant } from '../src/lib/tenant-provisioning';

async function main(): Promise<void> {
  const slug = process.argv[2];
  if (!slug) throw new Error('Usage: pnpm tenant:provision <slug>');

  const tenant = await prismaAdmin.tenant.findUnique({
    where: { slug },
    include: { stores: true, staff: { where: { role: 'OWNER' } } },
  });
  if (!tenant) throw new Error(`Tenant ${slug} tidak ditemukan.`);

  process.stdout.write(
    `Sebelum: ${tenant.name} (${tenant.slug}) status=${tenant.status} stores=${tenant.stores.length} owners=${tenant.staff.length}\n`,
  );

  if (tenant.stores.length > 0 && tenant.staff.some((staff) => staff.role === 'OWNER')) {
    process.stdout.write('Tenant sudah memiliki store dan OWNER; tidak ada perubahan.\n');
    return;
  }

  const result = await prismaAdmin.$transaction((tx) =>
    provisionTenant(tx, {
      tenantId: tenant.id,
      tenantName: tenant.name,
      slug: tenant.slug,
      ownerName: tenant.ownerName || 'Pemilik',
    }),
  );
  const setupUrl = new URL('/setup-owner', getEnv().PUBLIC_APP_URL);
  setupUrl.searchParams.set('token', result.setupToken);
  process.stdout.write(
    `Store dan OWNER dibuat. storeId=${result.storeId} ownerId=${result.ownerId}\nSetup PIN: ${setupUrl.toString()}\n`,
  );
}

main()
  .then(async () => prismaAdmin.$disconnect())
  .catch(async (error: unknown) => {
    console.error(error);
    await prismaAdmin.$disconnect();
    process.exit(1);
  });
