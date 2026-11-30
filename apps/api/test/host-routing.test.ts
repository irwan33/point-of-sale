import { describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';

async function databaseReachable(): Promise<boolean> {
  try {
    await Promise.race([
      prismaAdmin.$queryRaw`SELECT 1`,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1_500)),
    ]);
    return true;
  } catch {
    return false;
  }
}

const dbAvailable = await databaseReachable();

describe.runIf(dbAvailable)('host based tenant routing', () => {
  it('returns 404 for an unknown tenant slug', async () => {
    const app = await buildApp();
    await app.ready();

    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/store',
        headers: { host: 'tidak-ada.localhost' },
      });

      expect(response.statusCode).toBe(404);
      expect(response.json<{ error: { code: string } }>().error.code).toBe('NOT_FOUND');
    } finally {
      await app.close();
    }
  });

  it('rejects a multi-level subdomain host', async () => {
    const app = await buildApp();
    await app.ready();

    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/store',
        headers: { host: 'a.b.localhost' },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json<{ error: { code: string } }>().error.code).toBe('VALIDATION_ERROR');
    } finally {
      await app.close();
    }
  });

  it('returns 403 when a staff token belongs to another tenant than the Host', async () => {
    const app = await buildApp();
    await app.ready();

    try {
      const hostTenant = await prismaAdmin.tenant.findUnique({
        where: { slug: 'kopi-senja' },
        select: { id: true },
      });
      const tokenTenant = await prismaAdmin.tenant.findUnique({
        where: { slug: 'kopisore' },
        select: { id: true },
      });

      if (!hostTenant || !tokenTenant) {
        return;
      }

      const staff = await prismaAdmin.staff.findFirst({
        where: { tenantId: tokenTenant.id, isActive: true },
        select: {
          id: true,
          tenantId: true,
          storeId: true,
          name: true,
          role: true,
        },
      });

      if (!staff) {
        return;
      }

      const token = app.jwt.sign({ sv: 1,
        sub: staff.id,
        tenantId: staff.tenantId,
        storeId: staff.storeId,
        name: staff.name,
        role: staff.role,
      });

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/products',
        headers: {
          host: 'kopi-senja.localhost',
          authorization: `Bearer ${token}`,
        },
      });

      expect(response.statusCode).toBe(403);
      expect(response.json<{ error: { code: string } }>().error.code).toBe('FORBIDDEN');
    } finally {
      await app.close();
    }
  });
});
