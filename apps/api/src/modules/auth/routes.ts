import { changePinSchema, staffLoginSchema, staffRefreshSchema } from '@pos/shared';

import { getEnv } from '../../env';
import { badRequest, unauthorized } from '../../lib/errors';
import { success } from '../../lib/http';
import { hashPin, verifyPin } from '../../lib/password';
import {
  findValidRefreshToken,
  revokeRefreshTokenByValue,
  rotateRefreshToken,
  storeRefreshToken,
} from '../../lib/refresh-tokens';
import { prisma } from '../../lib/prisma';
import { serializeStaff } from '../../lib/serialization';
import {
  clearedSessionCookieHeaders,
  durationToSeconds,
  SESSION_COOKIE_NAMES,
  sessionCookieHeaders,
} from '../../lib/session-cookies';
import { getTenantContext } from '../../lib/tenant-context';
import type { AppInstance } from '../../types';

const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_MINUTES = 15;
const PIN_LOCK_MS = PIN_LOCK_MINUTES * 60_000;

export async function authRoutes(app: AppInstance): Promise<void> {
  app.post(
    '/auth/staff/login',
    {
      schema: {
        tags: ['Auth'],
        summary: 'Login staf dengan PIN',
        body: staffLoginSchema,
      },
      config: {
        rateLimit: {
          max: getEnv().AUTH_RATE_LIMIT_MAX,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const { staffId, pin } = request.body;

      const tenantSlug = getTenantContext()?.tenantSlug;
      if (!tenantSlug) {
        throw badRequest('Login staf harus melalui subdomain tenant.');
      }

      const staff = await prisma.staff.findUnique({
        where: { id: staffId },
        include: { tenant: { select: { status: true, name: true } } },
      });

      if (!staff || !staff.isActive) {
        throw unauthorized('PIN atau akun tidak valid.');
      }

      const tenant = await prisma.tenant.findUnique({
        where: { slug: tenantSlug },
        select: { id: true },
      });

      if (!tenant || staff.tenantId !== tenant.id) {
        throw unauthorized('PIN atau akun tidak valid untuk tenant ini.');
      }

      if (staff.tenant.status === 'TERMINATED') {
        throw unauthorized('Langganan tenant telah berhenti. Hubungi admin.');
      }

      if (staff.lockedUntil && staff.lockedUntil.getTime() > Date.now()) {
        throw unauthorized('Akun terkunci sementara karena percobaan PIN gagal.');
      }

      const validPin = await verifyPin(pin, staff.pinHash);
      if (!validPin) {
        const nextAttempts = staff.failedPinAttempts + 1;
        await prisma.staff.update({
          where: { id: staff.id },
          data: {
            failedPinAttempts: nextAttempts,
            lockedUntil:
              nextAttempts >= MAX_PIN_ATTEMPTS ? new Date(Date.now() + PIN_LOCK_MS) : null,
          },
        });

        throw unauthorized('PIN atau akun tidak valid.');
      }

      await prisma.staff.update({
        where: { id: staff.id },
        data: {
          failedPinAttempts: 0,
          lockedUntil: null,
        },
      });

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
        days: getEnv().REFRESH_TOKEN_DAYS,
        userAgent: request.headers['user-agent'],
        ip: request.ip,
      });

      const env = getEnv();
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
        staff: serializeStaff(staff),
      });
    },
  );

  app.post(
    '/auth/staff/refresh',
    {
      schema: {
        tags: ['Auth'],
        summary: 'Perbarui token staf',
        body: staffRefreshSchema,
      },
    },
    async (request, reply) => {
      const current = await findValidRefreshToken(request.body.refreshToken, 'STAFF');
      if (!current) {
        throw unauthorized('Refresh token tidak valid atau sudah dicabut.');
      }

      const staff = await prisma.staff.findUnique({
        where: { id: current.userId },
        include: { tenant: { select: { status: true } } },
      });

      if (!staff || !staff.isActive || staff.tenant.status === 'TERMINATED') {
        throw unauthorized('Akun staf tidak aktif atau tenant telah berhenti.');
      }

      const token = await reply.jwtSign({
        sub: staff.id,
        tenantId: staff.tenantId,
        storeId: staff.storeId,
        name: staff.name,
        role: staff.role,
      });

      const next = await rotateRefreshToken({
        oldId: current.id,
        oldToken: request.body.refreshToken,
        type: 'STAFF',
        userId: staff.id,
        days: getEnv().REFRESH_TOKEN_DAYS,
        userAgent: request.headers['user-agent'],
        ip: request.ip,
      });

      const env = getEnv();
      reply.header(
        'set-cookie',
        sessionCookieHeaders({
          sessionName: SESSION_COOKIE_NAMES.tenantSession,
          sessionToken: token,
          sessionSeconds: durationToSeconds(env.JWT_EXPIRES_IN, 43_200),
          refreshName: SESSION_COOKIE_NAMES.tenantRefresh,
          refreshToken: next.token,
          refreshSeconds: env.REFRESH_TOKEN_DAYS * 86_400,
        }),
      );

      return success({
        token,
        refreshToken: next.token,
        staff: serializeStaff(staff),
      });
    },
  );

  app.get(
    '/auth/me',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Auth'],
        summary: 'Profil staf yang sedang login',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const staff = await prisma.staff.findUnique({
        where: { id: request.user.sub },
      });

      if (!staff || !staff.isActive) {
        throw unauthorized('Akun staf tidak aktif atau tidak ditemukan.');
      }

      return success(serializeStaff(staff));
    },
  );

  app.post(
    '/auth/staff/change-pin',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Auth'],
        summary: 'Ubah PIN staf',
        security: [{ bearerAuth: [] }],
        body: changePinSchema,
      },
    },
    async (request) => {
      const pinHash = await hashPin(request.body.pin);
      const staff = await prisma.staff.update({
        where: { id: request.user.sub },
        data: {
          pinHash,
          mustChangePin: false,
          pinUpdatedAt: new Date(),
          failedPinAttempts: 0,
          lockedUntil: null,
        },
      });

      return success(serializeStaff(staff));
    },
  );

  app.post(
    '/auth/logout',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Auth'],
        summary: 'Logout staf',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      const body = request.body as { refreshToken?: unknown } | undefined;
      if (typeof body?.refreshToken === 'string') {
        await revokeRefreshTokenByValue(body.refreshToken, 'STAFF');
      }

      reply.header(
        'set-cookie',
        clearedSessionCookieHeaders(
          SESSION_COOKIE_NAMES.tenantSession,
          SESSION_COOKIE_NAMES.tenantRefresh,
        ),
      );

      return success({ message: 'Berhasil keluar.' });
    },
  );
}
