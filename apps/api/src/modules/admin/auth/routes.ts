import { adminLoginSchema, adminLogoutSchema, adminRefreshSchema } from '@pos/shared';
import bcrypt from 'bcryptjs';

import { getEnv } from '../../../env';
import { signAdminAccessToken } from '../../../lib/admin-auth';
import { unauthorized } from '../../../lib/errors';
import { success } from '../../../lib/http';
import { prismaAdmin as prisma } from '../../../lib/prisma';
import {
  clearedSessionCookieHeaders,
  durationToSeconds,
  SESSION_COOKIE_NAMES,
  sessionCookieHeaders,
} from '../../../lib/session-cookies';
import {
  findValidRefreshToken,
  revokeRefreshTokenByValue,
  rotateRefreshToken,
  storeRefreshToken,
} from '../../../lib/refresh-tokens';
import type { AppInstance } from '../../../types';

function serializeAdmin(admin: {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'FINANCE' | 'SUPPORT';
}) {
  return {
    id: admin.id,
    email: admin.email,
    name: admin.name,
    role: admin.role,
  };
}

export async function adminAuthRoutes(app: AppInstance): Promise<void> {
  app.post(
    '/admin/auth/login',
    {
      schema: {
        tags: ['Admin'],
        summary: 'Login admin internal',
        body: adminLoginSchema,
      },
      config: {
        rateLimit: {
          max: getEnv().AUTH_RATE_LIMIT_MAX,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const email = request.body.email.trim().toLowerCase();
      const admin = await prisma.adminUser.findUnique({ where: { email } });

      if (!admin || !admin.isActive) {
        throw unauthorized('Email atau password salah.');
      }

      const valid = await bcrypt.compare(request.body.password, admin.passwordHash);
      if (!valid) {
        throw unauthorized('Email atau password salah.');
      }

      const accessToken = await signAdminAccessToken({
        adminId: admin.id,
        role: admin.role,
      });
      const refresh = await storeRefreshToken({
        type: 'ADMIN',
        userId: admin.id,
        days: getEnv().REFRESH_TOKEN_DAYS,
        userAgent: request.headers['user-agent'],
        ip: request.ip,
      });

      const env = getEnv();
      reply.header(
        'set-cookie',
        sessionCookieHeaders({
          sessionName: SESSION_COOKIE_NAMES.adminSession,
          sessionToken: accessToken,
          sessionSeconds: durationToSeconds(env.ADMIN_JWT_EXPIRES_IN, 900),
          refreshName: SESSION_COOKIE_NAMES.adminRefresh,
          refreshToken: refresh.token,
          refreshSeconds: env.REFRESH_TOKEN_DAYS * 86_400,
        }),
      );

      return success({
        admin: serializeAdmin(admin),
        accessToken,
        refreshToken: refresh.token,
      });
    },
  );

  app.post(
    '/admin/auth/refresh',
    {
      schema: {
        tags: ['Admin'],
        summary: 'Perbarui token admin',
        body: adminRefreshSchema,
      },
    },
    async (request, reply) => {
      const current = await findValidRefreshToken(request.body.refreshToken, 'ADMIN');
      if (!current) {
        throw unauthorized('Refresh token admin tidak valid atau sudah dicabut.');
      }

      const admin = await prisma.adminUser.findUnique({
        where: { id: current.userId },
      });

      if (!admin || !admin.isActive) {
        throw unauthorized('Akun admin tidak aktif atau tidak ditemukan.');
      }

      const accessToken = await signAdminAccessToken({
        adminId: admin.id,
        role: admin.role,
      });
      const next = await rotateRefreshToken({
        oldId: current.id,
        oldToken: request.body.refreshToken,
        type: 'ADMIN',
        userId: admin.id,
        days: getEnv().REFRESH_TOKEN_DAYS,
        userAgent: request.headers['user-agent'],
        ip: request.ip,
      });

      const env = getEnv();
      reply.header(
        'set-cookie',
        sessionCookieHeaders({
          sessionName: SESSION_COOKIE_NAMES.adminSession,
          sessionToken: accessToken,
          sessionSeconds: durationToSeconds(env.ADMIN_JWT_EXPIRES_IN, 900),
          refreshName: SESSION_COOKIE_NAMES.adminRefresh,
          refreshToken: next.token,
          refreshSeconds: env.REFRESH_TOKEN_DAYS * 86_400,
        }),
      );

      return success({
        admin: serializeAdmin(admin),
        accessToken,
        refreshToken: next.token,
      });
    },
  );

  app.post(
    '/admin/auth/logout',
    {
      schema: {
        tags: ['Admin'],
        summary: 'Logout admin',
        body: adminLogoutSchema,
      },
    },
    async (request, reply) => {
      await revokeRefreshTokenByValue(request.body.refreshToken, 'ADMIN');
      reply.header(
        'set-cookie',
        clearedSessionCookieHeaders(
          SESSION_COOKIE_NAMES.adminSession,
          SESSION_COOKIE_NAMES.adminRefresh,
        ),
      );
      return success({ message: 'Berhasil keluar.' });
    },
  );

  app.get(
    '/admin/auth/me',
    {
      preHandler: [app.requireAdminRole()],
      schema: {
        tags: ['Admin'],
        summary: 'Profil admin yang sedang login',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => success(serializeAdmin(request.admin)),
  );
}
