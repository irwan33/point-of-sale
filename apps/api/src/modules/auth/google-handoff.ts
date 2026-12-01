import { createHash } from 'node:crypto';
import { parseHost } from '@pos/shared';
import { z } from 'zod';

import { getEnv } from '../../env';
import { redirectToAuthError, wantsHtml } from '../../lib/browser-auth';
import { badRequest } from '../../lib/errors';
import { prismaAdmin } from '../../lib/prisma';
import { durationToSeconds, SESSION_COOKIE_NAMES, sessionCookieHeaders } from '../../lib/session-cookies';
import { storeRefreshToken } from '../../lib/refresh-tokens';
import { getTenantContext } from '../../lib/tenant-context';
import type { AppInstance } from '../../types';

const handoffSchema = z.object({ code: z.string().trim().min(20).max(128) }).strict();

async function rejectHandoff(reason: string, tenantSlug: string): Promise<never> {
  await prismaAdmin.authEvent.create({
    data: {
      eventType: 'GOOGLE_HANDOFF',
      outcome: 'FAILURE',
      tenantSlug,
      metadata: { reason },
    },
  });
  throw badRequest('Kode handoff tidak valid atau kedaluwarsa.');
}

export async function googleHandoffRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/auth/google/handoff',
    {
      schema: { tags: ['Auth'], summary: 'Tukar kode handoff Google', querystring: handoffSchema },
      bodyLimit: 16 * 1024,
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      reply.header('referrer-policy', 'no-referrer');
      const tenant = getTenantContext();
      if (!tenant?.tenantId || !tenant.tenantSlug || !parseHost(request.host)) {
        throw badRequest('Handoff harus melalui subdomain tenant.');
      }
      const tenantId = tenant.tenantId;
      const tenantSlug = tenant.tenantSlug;
      const now = new Date();
      const codeHash = createHash('sha256').update(request.query.code).digest('hex');
      const result = await prismaAdmin.$transaction(async (tx) => {
        const claimed = await tx.handoffCode.updateMany({
          where: {
            codeHash,
            purpose: 'TENANT_LOGIN',
            usedAt: null,
            expiresAt: { gt: now },
            tenantId,
            tenantSlug,
          },
          data: { usedAt: now },
        });
        if (claimed.count !== 1) return { error: 'CODE_INVALID' } as const;
        const handoff = await tx.handoffCode.findUnique({ where: { codeHash } });
        if (!handoff) return { error: 'CODE_INVALID' } as const;
        const staff = await tx.staff.findFirst({
          where: { id: handoff.staffId, tenantId: handoff.tenantId },
          include: { tenant: { select: { status: true } } },
        });
        if (!staff || !staff.isActive || staff.tenantId !== tenantId) {
          return { error: 'STAFF_BINDING_INVALID' } as const;
        }
        if (staff.tenant.status === 'SUSPENDED' || staff.tenant.status === 'TERMINATED') {
          return { error: 'TENANT_INACTIVE' } as const;
        }
        if (staff.role !== 'OWNER' && staff.role !== 'MANAGER') {
          return { error: 'ROLE_DENIED' } as const;
        }
        const link = await tx.staffGoogleIdentity.findFirst({
          where: {
            identityId: handoff.identityId,
            staffId: handoff.staffId,
            tenantId: handoff.tenantId,
          },
          select: { id: true },
        });
        if (!link) return { error: 'IDENTITY_BINDING_INVALID' } as const;
        return { staff, identityId: handoff.identityId } as const;
      });
      if ('error' in result && typeof result.error === 'string') {
        if (wantsHtml(request)) {
          await rejectHandoff(result.error, tenantSlug).catch(() => undefined);
          return redirectToAuthError(reply, result.error);
        }
        return rejectHandoff(result.error, tenantSlug);
      }

      const { staff, identityId } = result;
      const env = getEnv();
      const token = await reply.jwtSign({
        sub: staff.id,
        tenantId: staff.tenantId,
        storeId: staff.storeId,
        name: staff.name,
        role: staff.role,
        sv: staff.sessionVersion,
      });
      const refresh = await storeRefreshToken({
        type: 'STAFF',
        userId: staff.id,
        days: env.REFRESH_TOKEN_DAYS,
        userAgent: request.headers['user-agent'],
        ip: request.ip,
      });
      await prismaAdmin.authEvent.create({
        data: {
          eventType: 'GOOGLE_HANDOFF',
          outcome: 'SUCCESS',
          identityId,
          staffId: staff.id,
          tenantSlug,
        },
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
      return reply.redirect('/app/home', 302);
    },
  );
}
