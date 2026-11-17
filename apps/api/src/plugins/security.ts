import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { resolveHost } from '@pos/shared';
import type { FastifyInstance } from 'fastify';

import { getCorsOrigins, getEnv } from '../env';
import { prismaAdmin } from '../lib/prisma';

export async function registerSecurity(app: FastifyInstance): Promise<void> {
  const env = getEnv();
  const domain = env.domain;
  const configuredOrigins = getCorsOrigins();

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  async function isAllowedOrigin(origin: string): Promise<boolean> {
    if (configuredOrigins.includes(origin)) {
      return true;
    }

    try {
      const url = new URL(origin);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return false;
      }

      const resolved = resolveHost(url.host, domain.baseDomain, domain.adminSubdomain);
      if (resolved.kind === 'root' || resolved.kind === 'admin') {
        return true;
      }

      if (resolved.kind !== 'tenant') {
        return false;
      }

      const tenant = await prismaAdmin.tenant.findUnique({
        where: { slug: resolved.slug },
        select: { id: true },
      });
      return Boolean(tenant);
    } catch {
      return false;
    }
  }

  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }

      isAllowedOrigin(origin)
        .then((allowed) => callback(null, allowed))
        .catch(() => callback(null, false));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'content-type',
      'authorization',
      'x-tenant-slug',
      'x-outlet-id',
      'x-file-name',
    ],
  });

  await app.register(rateLimit, {
    max: env.RATE_LIMIT_MAX,
    timeWindow: env.RATE_LIMIT_WINDOW,
    errorResponseBuilder: (_request, context) => ({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: `Terlalu banyak permintaan. Coba lagi dalam ${context.after}.`,
      },
    }),
  });
}
