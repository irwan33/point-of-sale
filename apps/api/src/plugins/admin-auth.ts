import type { AdminRole } from '@pos/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { forbidden, unauthorized } from '../lib/errors';
import { verifyAdminAccessToken } from '../lib/admin-auth';
import { readSessionToken, SESSION_COOKIE_NAMES } from '../lib/session-cookies';
import { prismaAdmin as prisma } from '../lib/prisma';

export async function registerAdminAuth(app: FastifyInstance): Promise<void> {
  app.decorate(
    'authenticateAdmin',
    async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
      const header = request.headers.authorization;
      const bearer = header?.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : null;
      const token = bearer ?? readSessionToken(request, SESSION_COOKIE_NAMES.adminSession);

      if (!token) {
        throw unauthorized('Token admin tidak ditemukan.');
      }

      let payload;

      try {
        payload = await verifyAdminAccessToken(token);
      } catch {
        throw unauthorized('Token admin tidak valid atau kedaluwarsa.');
      }

      const admin = await prisma.adminUser.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
        },
      });

      if (!admin || !admin.isActive) {
        throw unauthorized('Akun admin tidak aktif atau tidak ditemukan.');
      }

      request.admin = {
        id: admin.id,
        email: admin.email,
        name: admin.name,
        role: admin.role,
      };

      void reply;
    },
  );

  app.decorate(
    'requireAdminRole',
    (roles?: AdminRole[]) =>
      async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
        await app.authenticateAdmin(request, reply);
        if (roles && roles.length > 0 && !roles.includes(request.admin.role)) {
          throw forbidden('Peran admin tidak memiliki akses untuk aksi ini.');
        }
      },
  );
}
