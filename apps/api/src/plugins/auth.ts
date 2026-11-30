import fastifyJwt from '@fastify/jwt';
import type { StaffPermission } from '@pos/shared';
import { roleCan } from '@pos/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { getEnv } from '../env';
import { readSessionToken, SESSION_COOKIE_NAMES } from '../lib/session-cookies';
import { forbidden, subscriptionSuspended, unauthorized } from '../lib/errors';
import { prismaAdmin as prisma } from '../lib/prisma';
import { getTenantContext, setTenantContext } from '../lib/tenant-context';
import type { JwtPayload } from '../types';

export async function registerAuth(app: FastifyInstance): Promise<void> {
  const env = getEnv();

  await app.register(fastifyJwt, {
    secret: env.JWT_SECRET,
    sign: {
      expiresIn: env.JWT_EXPIRES_IN,
    },
  });

  const authenticate = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const header = request.headers.authorization;
    const bearer = header?.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : null;
    const token = bearer ?? readSessionToken(request, SESSION_COOKIE_NAMES.tenantSession);

    if (!token) {
      throw unauthorized('Token tidak ditemukan.');
    }

    let payload: JwtPayload;

    try {
      payload = await app.jwt.verify<JwtPayload>(token);
    } catch {
      throw unauthorized();
    }

    const staff = await prisma.staff.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        tenantId: true,
        storeId: true,
        name: true,
        role: true,
        isActive: true,
        sessionVersion: true,
        tenant: { select: { status: true, slug: true } },
      },
    });

    if (!staff || !staff.isActive || typeof payload.sv !== 'number' || payload.sv !== staff.sessionVersion) {
      throw unauthorized('Akun staf tidak aktif atau tidak ditemukan.');
    }

    const context = getTenantContext();
    if (context?.tenantId && context.tenantId !== staff.tenantId) {
      throw forbidden('Token staf tidak cocok dengan tenant pada Host.');
    }

    if (staff.tenant.status === 'TERMINATED') {
      throw unauthorized('Langganan tenant telah berhenti. Hubungi admin.');
    }

    if (
      staff.tenant.status === 'SUSPENDED' &&
      request.method !== 'GET' &&
      !request.url.startsWith('/api/v1/auth/') &&
      !request.url.startsWith('/api/v1/billing/')
    ) {
      throw subscriptionSuspended({
        status: staff.tenant.status,
        writeAllowed: false,
      });
    }

    setTenantContext({
      tenantId: staff.tenantId,
      tenantSlug: staff.tenant.slug,
      source: 'staff',
    });

    request.user = {
      sub: staff.id,
      tenantId: staff.tenantId,
      storeId: staff.storeId,
      name: staff.name,
      role: staff.role,
      sv: staff.sessionVersion,
    };

    void reply;
  };

  app.decorate('authenticate', authenticate);

  app.decorate(
    'requirePermission',
    (permission: StaffPermission) =>
      async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
        await authenticate(request, reply);

        if (!roleCan(request.user.role, permission)) {
          throw forbidden('Peran Anda tidak memiliki izin untuk aksi ini.');
        }
      },
  );
}
