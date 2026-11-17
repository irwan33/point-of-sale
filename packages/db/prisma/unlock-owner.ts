import { PrismaClient } from '@prisma/client';
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });
config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const slug = process.argv[2];
  const name = process.argv[3] ?? 'Pemilik';
  if (!slug) {
    throw new Error('Usage: pnpm owner:unlock <tenant-slug> [nama-owner]');
  }

  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!tenant) throw new Error(`Tenant ${slug} tidak ditemukan.`);

  const owner = await prisma.staff.findFirst({
    where: { tenantId: tenant.id, name, role: 'OWNER' },
    select: { id: true, name: true, failedPinAttempts: true, lockedUntil: true },
  });
  if (!owner) throw new Error(`OWNER ${name} tidak ditemukan pada tenant ${slug}.`);

  await prisma.staff.update({
    where: { id: owner.id },
    data: { failedPinAttempts: 0, lockedUntil: null },
  });

  process.stdout.write(
    `Kunci OWNER ${owner.name} (${tenant.name}) dibuka. Sebelumnya attempts=${owner.failedPinAttempts}, lockedUntil=${owner.lockedUntil?.toISOString() ?? '-'}.\n`,
  );
}

main()
  .then(async () => prisma.$disconnect())
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
