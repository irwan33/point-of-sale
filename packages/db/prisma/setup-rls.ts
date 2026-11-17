import { PrismaClient } from '@prisma/client';
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });
config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

const prisma = new PrismaClient();

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

async function main(): Promise<void> {
  const user = process.env.APP_DB_USER ?? 'pos_app';
  const password = process.env.APP_DB_PASSWORD;
  const database = process.env.POSTGRES_DB ?? 'pos';

  if (!/^[a-z_][a-z0-9_]*$/.test(user)) {
    throw new Error('APP_DB_USER hanya boleh huruf kecil, angka, dan underscore.');
  }

  if (!password || password.length < 8) {
    throw new Error('APP_DB_PASSWORD wajib diisi minimal 8 karakter.');
  }

  const role = quoteIdentifier(user);
  const pass = quoteLiteral(password);
  const db = quoteIdentifier(database);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${quoteLiteral(user)}) THEN
        CREATE ROLE ${role} LOGIN PASSWORD ${pass};
      ELSE
        ALTER ROLE ${role} WITH LOGIN PASSWORD ${pass};
      END IF;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`GRANT CONNECT ON DATABASE ${db} TO ${role};`);
  await prisma.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${role};`);
  await prisma.$executeRawUnsafe(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${role};`,
  );
  await prisma.$executeRawUnsafe(
    `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${role};`,
  );
  await prisma.$executeRawUnsafe(
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${role};`,
  );
  await prisma.$executeRawUnsafe(
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${role};`,
  );

  process.stdout.write(`RLS app role ${user} siap digunakan.\n`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
