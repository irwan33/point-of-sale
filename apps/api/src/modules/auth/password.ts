import { createHash, randomBytes } from 'node:crypto';

import {
  forgotPasswordSchema,
  passwordLoginSchema,
  resetPasswordSchema,
} from '@pos/shared';

import { getEnv } from '../../env';
import { assertPasswordAllowed, hashPassword, needsRehash, passwordLockMinutes, verifyPassword } from '../../lib/account-password';
import {
  hasForeignOrigin,
  serializeCentralCookie,
  signTenantPicker,
  TENANT_PICKER_COOKIE,
  TENANT_PICKER_TTL_SECONDS,
} from '../../lib/browser-auth';
import { createEmailSender } from '../../lib/email';
import { badRequest, forbidden, unauthorized } from '../../lib/errors';
import { success } from '../../lib/http';
import { prismaAdmin } from '../../lib/prisma';
import { cookiesAreSecure } from '../../lib/session-cookies';
import { revokeStaffSessions } from '../../lib/staff-sessions';
import { getTenantContext } from '../../lib/tenant-context';
import type { AppInstance } from '../../types';

const RESET_TTL_MS = 30 * 60_000;
const LOGIN_FAILED = 'Username/email atau password salah.';

type TokenPurpose = 'PASSWORD_RESET';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Token akun sekali pakai: acak 256-bit di tautan, hanya hash di database; token lama dengan tujuan sama dibatalkan. */
async function issueAccountToken(identity: { id: string; email: string }, purpose: TokenPurpose): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  await prismaAdmin.$transaction([
    prismaAdmin.accountToken.updateMany({
      where: { identityId: identity.id, purpose, usedAt: null },
      data: { usedAt: now },
    }),
    prismaAdmin.accountToken.create({
      data: {
        identityId: identity.id,
        purpose,
        tokenHash: hashToken(token),
        email: identity.email.toLowerCase(),
        createdAt: now,
        expiresAt: new Date(now.getTime() + RESET_TTL_MS),
      },
    }),
  ]);
  return token;
}

/** Klaim token (sekali pakai, belum kedaluwarsa, email identitas belum berubah sejak token dibuat). */
async function claimAccountToken(token: string, purpose: TokenPurpose) {
  const now = new Date();
  const tokenHash = hashToken(token);
  const claimed = await prismaAdmin.accountToken.updateMany({
    where: { tokenHash, purpose, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (claimed.count !== 1) return null;
  const row = await prismaAdmin.accountToken.findUniqueOrThrow({ where: { tokenHash }, include: { identity: true } });
  if (row.identity.email.toLowerCase() !== row.email) return null;
  return row.identity;
}

export async function passwordAuthRoutes(app: AppInstance): Promise<void> {
  const authRateLimit = { rateLimit: { max: getEnv().AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } };

  function assertCentral(request: Parameters<typeof hasForeignOrigin>[0]) {
    if (getTenantContext()?.tenantSlug) throw badRequest('Login akun hanya melalui domain pusat.');
    if (hasForeignOrigin(request, getEnv().AUTH_CENTRAL_URL)) throw forbidden();
  }

  app.post('/auth/password/login', { config: authRateLimit, bodyLimit: 2048 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    assertCentral(request);
    const parsed = passwordLoginSchema.safeParse(request.body);
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Data tidak valid.');
    const identifier = parsed.data.identifier.toLowerCase();
    const identity = identifier.includes('@')
      ? await prismaAdmin.accountIdentity.findFirst({
          where: { email: { equals: identifier, mode: 'insensitive' }, emailVerified: true, passwordHash: { not: null } },
        })
      : await prismaAdmin.accountIdentity.findUnique({ where: { username: identifier } });
    const valid = await verifyPassword(parsed.data.password, identity?.passwordHash ?? null);
    const now = new Date();
    const fail = async (reason: string) => {
      await prismaAdmin.authEvent.create({
        data: { eventType: 'PASSWORD_LOGIN', outcome: 'FAILURE', identityId: identity?.id ?? null, metadata: { reason } },
      });
    };
    if (!identity || !identity.passwordHash) {
      await fail('IDENTITY_UNKNOWN');
      throw unauthorized(LOGIN_FAILED);
    }
    if (identity.passwordLockedUntil && identity.passwordLockedUntil > now) {
      await fail('LOCKED');
      // Hanya pemegang password yang benar yang mengetahui akun ini terkunci.
      throw unauthorized(valid ? 'Akun terkunci sementara karena terlalu banyak percobaan. Coba lagi nanti.' : LOGIN_FAILED);
    }
    if (!valid) {
      const attempts = identity.failedPasswordAttempts + 1;
      const lockMinutes = passwordLockMinutes(attempts);
      await prismaAdmin.accountIdentity.update({
        where: { id: identity.id },
        data: {
          failedPasswordAttempts: attempts,
          passwordLockedUntil: lockMinutes ? new Date(now.getTime() + lockMinutes * 60_000) : null,
        },
      });
      await fail('PASSWORD_INVALID');
      throw unauthorized(LOGIN_FAILED);
    }
    await prismaAdmin.accountIdentity.update({
      where: { id: identity.id },
      data: {
        failedPasswordAttempts: 0,
        passwordLockedUntil: null,
        lastLoginAt: now,
        // Hash bcrypt lama diganti argon2id saat login berhasil.
        ...(needsRehash(identity.passwordHash) ? { passwordHash: await hashPassword(parsed.data.password) } : {}),
      },
    });
    await prismaAdmin.authEvent.create({
      data: { eventType: 'PASSWORD_LOGIN', outcome: 'SUCCESS', identityId: identity.id },
    });
    const env = getEnv();
    reply.header(
      'set-cookie',
      serializeCentralCookie(
        TENANT_PICKER_COOKIE,
        await signTenantPicker(identity.id, env.JWT_SECRET),
        TENANT_PICKER_TTL_SECONDS,
        cookiesAreSecure(),
      ),
    );
    return success({ redirectUrl: '/pilih-tenant' });
  });

  app.post('/auth/password/forgot', { config: authRateLimit, bodyLimit: 1024 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    assertCentral(request);
    const parsed = forgotPasswordSchema.safeParse(request.body);
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Email tidak valid.');
    const env = getEnv();
    const sender = createEmailSender(env);
    const identity = await prismaAdmin.accountIdentity.findFirst({
      where: { email: { equals: parsed.data.email, mode: 'insensitive' }, emailVerified: true, passwordHash: { not: null } },
    });
    if (identity) {
      const token = await issueAccountToken(identity, 'PASSWORD_RESET');
      const link = new URL(`/atur-ulang-password/${token}`, env.AUTH_CENTRAL_URL);
      await sender.send({
        to: identity.email,
        subject: 'Atur ulang password LOKA',
        text: `Buka tautan ini untuk mengatur ulang password (berlaku 30 menit, sekali pakai):\n${link.toString()}\n\nAbaikan email ini bila Anda tidak memintanya.`,
      });
    }
    await prismaAdmin.authEvent.create({
      data: { eventType: 'PASSWORD_FORGOT', outcome: identity ? 'SUCCESS' : 'FAILURE', identityId: identity?.id ?? null },
    });
    // Respons sama untuk email terdaftar atau tidak.
    return success({ sent: true });
  });

  app.post('/auth/password/reset', { config: authRateLimit, bodyLimit: 2048 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    reply.header('referrer-policy', 'no-referrer');
    assertCentral(request);
    const parsed = resetPasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw badRequest(issue?.path[0] === 'password' ? issue.message : 'Tautan tidak valid.', { field: issue?.path[0] });
    }
    assertPasswordAllowed(parsed.data.password);
    const passwordHash = await hashPassword(parsed.data.password);
    const identity = await claimAccountToken(parsed.data.token, 'PASSWORD_RESET');
    if (!identity) throw badRequest('Tautan atur ulang password tidak valid, sudah dipakai, atau kedaluwarsa.', { field: 'token' });
    const now = new Date();
    await prismaAdmin.$transaction(async (tx) => {
      await tx.accountIdentity.update({
        where: { id: identity.id },
        data: { passwordHash, passwordUpdatedAt: now, failedPasswordAttempts: 0, passwordLockedUntil: null },
      });
      await tx.accountToken.updateMany({
        where: { identityId: identity.id, purpose: 'PASSWORD_RESET', usedAt: null },
        data: { usedAt: now },
      });
      // Password berubah: sesi dashboard yang sedang berjalan dari identitas ini diakhiri.
      const links = await tx.staffIdentity.findMany({ where: { identityId: identity.id }, select: { staffId: true } });
      for (const link of links) await revokeStaffSessions(tx, link.staffId);
      await tx.authEvent.create({ data: { eventType: 'PASSWORD_RESET', outcome: 'SUCCESS', identityId: identity.id } });
    });
    return success({ reset: true });
  });
}
