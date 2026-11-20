import { createHash } from 'node:crypto';
import { z } from 'zod';

import { getEnv } from '../../env';
import { badRequest, forbidden, unauthorized } from '../../lib/errors';
import { success } from '../../lib/http';
import { prisma, prismaAdmin } from '../../lib/prisma';
import {
  durationToSeconds,
  SESSION_COOKIE_NAMES,
  sessionCookieHeaders,
} from '../../lib/session-cookies';
import { storeRefreshToken } from '../../lib/refresh-tokens';
import { getTenantContext } from '../../lib/tenant-context';
import type { AppInstance } from '../../types';

const handoffSchema = z.object({ code: z.string().trim().min(20).max(128) });

export async function googleHandoffRoutes(app: AppInstance): Promise<void> {
  app.post(
    '/auth/google/handoff',
    { schema: { tags: ['Auth'], summary: 'Tukar kode handoff Google' }, bodyLimit: 16 * 1024 },
    async (request, reply) => {
      const body = handoffSchema.safeParse(request.body);
      if (!body.success) throw badRequest('Kode handoff tidak valid.');
      const slug = getTenantContext()?.tenantSlug;
      if (!slug) throw badRequest('Handoff harus melalui subdomain tenant.');
      const now = new Date();
      const codeHash = createHash('sha256').update(body.data.code).digest('hex');
      const claimed = await prismaAdmin.handoffCode.updateMany({
        where: { codeHash, usedAt: null, expiresAt: { gt: now }, tenantSlug: slug },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) throw badRequest('Kode handoff tidak valid atau kedaluwarsa.');
      const handoff = await prismaAdmin.handoffCode.findUnique({ where: { codeHash } });
      if (!handoff) throw badRequest('Kode handoff tidak ditemukan.');
      const staff = await prisma.staff.findUnique({
        where: { id: handoff.staffId },
        include: { tenant: { select: { status: true } } },
      });
      if (!staff || !staff.isActive) throw unauthorized('Akun staf tidak aktif.');
      if (staff.tenant.status === 'SUSPENDED' || staff.tenant.status === 'TERMINATED') {
        throw forbidden('Tenant tidak aktif.');
      }
      if (staff.role !== 'OWNER' && staff.role !== 'MANAGER') {
        throw unauthorized('Peran ini tidak diizinkan login Google.');
      }
      const env = getEnv();
      const token = await reply.jwtSign({
        sub: staff.id,
        tenantId: staff.tenantId,
        storeId: staff.storeId,
        name: staff.name,
        role: staff.role,
      });
      const refresh = await storeRefreshToken({
        type: 'STAFF',
        userId: staff.id,
        days: env.REFRESH_TOKEN_DAYS,
        userAgent: request.headers['user-agent'],
        ip: request.ip,
      });
      reply.header(
        'set-cookie',
        sessionCookieHeaders({
          sessionName: SESSION_COOKIE_NAMES.tenantSession,
          sessionToken: token,
          sessionSeconds: durationToSeconds(env.JWT_EXPIRES_IN, 43_200),
          refreshName: SESSION_COOKIE_NAMES.tenantRefresh,
          refreshToken: refresh.token,
          refreshSeconds: env.REFRESH_TOKEN_DAYS * 86_400,
        }),
      );
      return success({
        token,
        refreshToken: refresh.token,
        staff: { id: staff.id, name: staff.name, role: staff.role },
      });
    },
  );
}
