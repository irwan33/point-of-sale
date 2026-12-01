import { createHash, randomBytes } from 'node:crypto';

import { Prisma } from '@pos/db';
import {
  accountTokenSchema,
  forgotPasswordSchema,
  passwordLoginSchema,
  resetPasswordSchema,
  setAccountPasswordSchema,
} from '@pos/shared';

import { getEnv } from '../../env';
import { hashPassword, passwordLockMinutes, verifyPassword } from '../../lib/account-password';
import {
  hasForeignOrigin,
  serializeCentralCookie,
  signTenantPicker,
  TENANT_PICKER_COOKIE,
  TENANT_PICKER_TTL_SECONDS,
} from '../../lib/browser-auth';
import { createEmailSender, EmailUnavailableError } from '../../lib/email';
import { AppError, badRequest, conflict, forbidden, unauthorized } from '../../lib/errors';
import { success } from '../../lib/http';
import { prismaAdmin } from '../../lib/prisma';
import { cookiesAreSecure } from '../../lib/session-cookies';
import { revokeStaffSessions } from '../../lib/staff-sessions';
import { getTenantContext } from '../../lib/tenant-context';
import type { AppInstance } from '../../types';

import { writeStaffAudit } from './google-invitations';

const RESET_TTL_MS = 30 * 60_000;
const VERIFY_TTL_MS = 24 * 60 * 60_000;
const LOGIN_FAILED = 'Username/email atau password salah.';

type TokenPurpose = 'PASSWORD_RESET' | 'EMAIL_VERIFY';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function emailUnavailable(): AppError {
  return new AppError('EMAIL_UNAVAILABLE', 'Pengiriman email belum tersedia. Hubungi admin LOKA.', 503);
}

function uniqueTarget(error: unknown): string {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return '';
  return JSON.stringify(error.meta?.target ?? '');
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
        expiresAt: new Date(now.getTime() + (purpose === 'PASSWORD_RESET' ? RESET_TTL_MS : VERIFY_TTL_MS)),
      },
    }),
  ]);
  return token;
}

export async function sendVerification(identity: { id: string; email: string }): Promise<boolean> {
  const env = getEnv();
  let sender;
  try {
    sender = createEmailSender(env);
  } catch {
    return false;
  }
  const token = await issueAccountToken(identity, 'EMAIL_VERIFY');
  const link = new URL(`/verifikasi-email/${token}`, env.AUTH_CENTRAL_URL);
  await sender.send({
    to: identity.email,
    subject: 'Verifikasi email akun LOKA',
    text: `Buka tautan ini untuk memverifikasi email akun Anda (berlaku 24 jam):\n${link.toString()}`,
  });
  return true;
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
      ? await prismaAdmin.googleIdentity.findFirst({
          where: { email: { equals: identifier, mode: 'insensitive' }, emailVerified: true, passwordHash: { not: null } },
        })
      : await prismaAdmin.googleIdentity.findUnique({ where: { username: identifier } });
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
      await prismaAdmin.googleIdentity.update({
        where: { id: identity.id },
        data: {
          failedPasswordAttempts: attempts,
          passwordLockedUntil: lockMinutes ? new Date(now.getTime() + lockMinutes * 60_000) : null,
        },
      });
      await fail('PASSWORD_INVALID');
      throw unauthorized(LOGIN_FAILED);
    }
    await prismaAdmin.googleIdentity.update({
      where: { id: identity.id },
      data: { failedPasswordAttempts: 0, passwordLockedUntil: null, lastLoginAt: now },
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
    let sender;
    try {
      sender = createEmailSender(env);
    } catch (error) {
      if (error instanceof EmailUnavailableError) throw emailUnavailable();
      throw error;
    }
    const identity = await prismaAdmin.googleIdentity.findFirst({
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
    const passwordHash = await hashPassword(parsed.data.password);
    const identity = await claimAccountToken(parsed.data.token, 'PASSWORD_RESET');
    if (!identity) throw badRequest('Tautan atur ulang password tidak valid, sudah dipakai, atau kedaluwarsa.', { field: 'token' });
    const now = new Date();
    await prismaAdmin.$transaction(async (tx) => {
      await tx.googleIdentity.update({
        where: { id: identity.id },
        data: { passwordHash, passwordUpdatedAt: now, failedPasswordAttempts: 0, passwordLockedUntil: null },
      });
      await tx.accountToken.updateMany({
        where: { identityId: identity.id, purpose: 'PASSWORD_RESET', usedAt: null },
        data: { usedAt: now },
      });
      // Password berubah: sesi dashboard yang sedang berjalan dari identitas ini diakhiri.
      const links = await tx.staffGoogleIdentity.findMany({ where: { identityId: identity.id }, select: { staffId: true } });
      for (const link of links) await revokeStaffSessions(tx, link.staffId);
      await tx.authEvent.create({ data: { eventType: 'PASSWORD_RESET', outcome: 'SUCCESS', identityId: identity.id } });
    });
    return success({ reset: true });
  });

  app.post('/auth/email/verify', { config: authRateLimit, bodyLimit: 1024 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    reply.header('referrer-policy', 'no-referrer');
    assertCentral(request);
    const parsed = accountTokenSchema.safeParse(request.body);
    if (!parsed.success) throw badRequest('Tautan verifikasi tidak valid.');
    const identity = await claimAccountToken(parsed.data.token, 'EMAIL_VERIFY');
    if (!identity) throw badRequest('Tautan verifikasi tidak valid, sudah dipakai, atau kedaluwarsa.');
    await prismaAdmin.googleIdentity.update({ where: { id: identity.id }, data: { emailVerified: true } });
    return success({ verified: true });
  });

  async function accountFor(user: { sub: string; tenantId: string; role: string }) {
    if (user.role !== 'OWNER' && user.role !== 'MANAGER') throw forbidden('Akun login hanya untuk pemilik dan manajer.');
    const link = await prismaAdmin.staffGoogleIdentity.findFirst({
      where: { staffId: user.sub, tenantId: user.tenantId },
      select: { identityId: true },
    });
    return link ? prismaAdmin.googleIdentity.findUnique({ where: { id: link.identityId } }) : null;
  }

  app.get('/auth/me/account', { preHandler: [app.authenticate] }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const identity = await accountFor(request.user);
    return success({
      linked: Boolean(identity),
      google: Boolean(identity?.googleSub),
      username: identity?.username ?? null,
      email: identity?.email ?? null,
      emailVerified: identity?.emailVerified ?? false,
      hasPassword: Boolean(identity?.passwordHash),
    });
  });

  // Mengatur username + password pada identitas staf yang login. Tanpa identitas: membuat akun baru (email belum terverifikasi).
  app.post('/auth/me/password', { preHandler: [app.authenticate], config: authRateLimit, bodyLimit: 2048 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const parsed = setAccountPasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw badRequest(issue?.message ?? 'Data tidak valid.', { field: issue?.path[0] });
    }
    const user = request.user;
    const identity = await accountFor(user);
    const body = parsed.data;
    if (identity?.passwordHash) {
      // Mengganti password lama wajib membuktikan password saat ini.
      if (!body.currentPassword || !(await verifyPassword(body.currentPassword, identity.passwordHash))) {
        throw badRequest('Password saat ini salah.', { field: 'currentPassword' });
      }
    }
    if (!identity && (!body.email || !body.username)) {
      throw badRequest('Username dan email wajib diisi untuk membuat akun.', { field: !body.username ? 'username' : 'email' });
    }
    const passwordHash = await hashPassword(body.password);
    const now = new Date();
    let saved;
    try {
      saved = await prismaAdmin.$transaction(async (tx) => {
        const staff = await tx.staff.findFirstOrThrow({ where: { id: user.sub, tenantId: user.tenantId } });
        const result = identity
          ? await tx.googleIdentity.update({
              where: { id: identity.id },
              data: {
                ...(body.username ? { username: body.username } : {}),
                passwordHash,
                passwordUpdatedAt: now,
                failedPasswordAttempts: 0,
                passwordLockedUntil: null,
              },
            })
          : await tx.googleIdentity.create({
              data: {
                email: body.email!,
                emailVerified: false,
                name: staff.name,
                username: body.username!,
                passwordHash,
                passwordUpdatedAt: now,
              },
            });
        if (!identity) {
          await tx.staffGoogleIdentity.create({ data: { tenantId: staff.tenantId, staffId: staff.id, identityId: result.id } });
        }
        await writeStaffAudit(tx, {
          tenantId: staff.tenantId,
          staffId: staff.id,
          actor: { id: staff.id, name: staff.name },
          action: identity?.passwordHash ? 'ACCOUNT_PASSWORD_CHANGED' : 'ACCOUNT_PASSWORD_SET',
          metadata: { identityId: result.id },
        });
        return result;
      });
    } catch (error) {
      const target = uniqueTarget(error);
      if (target.includes('username')) throw conflict('Username sudah dipakai.', { field: 'username' });
      if (target) throw conflict('Email sudah dipakai akun lain.', { field: 'email' });
      throw error;
    }
    const verificationSent = saved.emailVerified ? false : await sendVerification(saved);
    return success({ username: saved.username, email: saved.email, emailVerified: saved.emailVerified, verificationSent });
  });

  app.post('/auth/me/email/verify', { preHandler: [app.authenticate], config: authRateLimit }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const identity = await accountFor(request.user);
    if (!identity) throw badRequest('Akun login belum dibuat.');
    if (identity.emailVerified) return success({ verificationSent: false });
    if (!(await sendVerification(identity))) throw emailUnavailable();
    return success({ verificationSent: true });
  });
}
