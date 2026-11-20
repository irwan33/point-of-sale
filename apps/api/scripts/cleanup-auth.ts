import { cleanupAuthData } from '../src/lib/auth-cleanup';
import { prismaAdmin } from '../src/lib/prisma';

const result = await cleanupAuthData();
process.stdout.write(`${JSON.stringify(result)}\n`);
await prismaAdmin.$disconnect();
