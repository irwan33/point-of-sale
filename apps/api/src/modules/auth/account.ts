import { emailCodeConfirmSchema, emailCodeRequestSchema, setAccountPasswordSchema } from '@pos/shared';

import { getEnv } from '../../env';
import { assertPasswordAllowed, hashPassword, verifyPassword } from '../../lib/account-password';
import { serializeCentralCookie } from '../../lib/browser-auth';
import { badRequest, conflict, forbidden } from '../../lib/errors';
import { success } from '../../lib/http';
import { Prisma, prismaAdmin } from '../../lib/prisma';
import { cookiesAreSecure, readCookie } from '../../lib/session-cookies';
import { revokeStaffSessions, writeStaffAudit } from '../../lib/staff-sessions';
import { CHALLENGE_COOKIE, CHALLENGE_COOKIE_SECONDS, issueCode, verifyCode } from '../../lib/verification-codes';
import type { AppInstance, JwtPayload } from '../../types';

function parseOrThrow<T>(result: { success: true; data: T } | { success: false; error: { issues: Array<{ message: string; path: PropertyKey[] }> } }): T {
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw badRequest(issue?.message ?? 'Data tidak valid.', { field: issue?.path[0] });
}

async function accountFor(user: JwtPayload) {
  // Kasir dan dapur tidak membuat akun sendiri: pemilik yang menautkan email (POST /staff/:id/email).
  if (user.role !== 'OWNER' && user.role !== 'MANAGER') throw forbidden('Akun login hanya untuk pemilik dan manajer.');
  const link = await prismaAdmin.staffIdentity.findFirst({
    where: { staffId: user.sub, tenantId: user.tenantId },
    select: { identityId: true },
  });
  return link ? prismaAdmin.accountIdentity.findUnique({ where: { id: link.identityId } }) : null;
}

/** Akun login pemilik/manajer dari dashboard: email terverifikasi lewat kode, lalu password. */
export async function accountRoutes(app: AppInstance): Promise<void> {
  const authRateLimit = { rateLimit: { max: getEnv().AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } };

  app.get('/auth/me/account', { preHandler: [app.authenticate] }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const identity = await accountFor(request.user);
    return success({
      linked: Boolean(identity),
      username: identity?.username ?? null,
      email: identity?.email ?? null,
      emailVerified: identity?.emailVerified ?? false,
      hasPassword: Boolean(identity?.passwordHash),
    });
  });

  // OWNER/MANAGER lama (login PIN) menambah atau mengganti email akun: kode ke email itu, belum diwajibkan.
  app.post('/auth/me/email/code', { preHandler: [app.authenticate], config: authRateLimit, bodyLimit: 1024 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    await accountFor(request.user);
    const { email } = parseOrThrow(emailCodeRequestSchema.safeParse(request.body));
    const { challenge } = await issueCode({ email, purpose: 'VERIFY_EMAIL', ip: request.ip });
    reply.header('set-cookie', serializeCentralCookie(CHALLENGE_COOKIE, challenge, CHALLENGE_COOKIE_SECONDS, cookiesAreSecure()));
    return success({ sent: true });
  });

  app.post('/auth/me/email/confirm', { preHandler: [app.authenticate], config: authRateLimit, bodyLimit: 1024 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const user = request.user;
    const identity = await accountFor(user);
    const { email, code } = parseOrThrow(emailCodeConfirmSchema.safeParse(request.body));
    const valid = await verifyCode({
      email,
      purpose: 'VERIFY_EMAIL',
      challenge: readCookie(request.headers.cookie, CHALLENGE_COOKIE),
      code,
    });
    if (!valid) throw badRequest('Kode salah, kedaluwarsa, atau sudah dipakai.', { field: 'code' });
    reply.header('set-cookie', serializeCentralCookie(CHALLENGE_COOKIE, '', 0, cookiesAreSecure()));
    try {
      await prismaAdmin.$transaction(async (tx) => {
        const staff = await tx.staff.findFirstOrThrow({ where: { id: user.sub, tenantId: user.tenantId } });
        if (identity) {
          await tx.accountIdentity.update({ where: { id: identity.id }, data: { email, emailVerified: true } });
        } else {
          // Email sudah dibuktikan milik staf ini: identitas yang sudah ada dengan email itu ditautkan, bukan digandakan.
          const existing = await tx.accountIdentity.findUnique({ where: { email } });
          const target =
            existing ?? (await tx.accountIdentity.create({ data: { email, emailVerified: true, name: staff.name.slice(0, 200) } }));
          if (existing && !existing.emailVerified) {
            await tx.accountIdentity.update({ where: { id: existing.id }, data: { emailVerified: true } });
          }
          await tx.staffIdentity.create({ data: { tenantId: staff.tenantId, staffId: staff.id, identityId: target.id } });
        }
        await writeStaffAudit(tx, {
          tenantId: staff.tenantId,
          staffId: staff.id,
          actor: { id: staff.id, name: staff.name },
          action: 'ACCOUNT_EMAIL_VERIFIED',
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflict('Email sudah dipakai akun lain.', { field: 'email' });
      }
      throw error;
    }
    return success({ email, emailVerified: true });
  });

  // Atur/ganti password akun. Mengganti password menaikkan session_version semua staf tertaut (sesi lama berakhir).
  app.post('/auth/me/password', { preHandler: [app.authenticate], config: authRateLimit, bodyLimit: 2048 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const user = request.user;
    const body = parseOrThrow(setAccountPasswordSchema.safeParse(request.body));
    const identity = await accountFor(user);
    if (!identity || (!identity.emailVerified && !identity.username)) {
      throw badRequest('Verifikasi email akun lebih dulu.', { field: 'email' });
    }
    if (identity.passwordHash) {
      if (!body.currentPassword || !(await verifyPassword(body.currentPassword, identity.passwordHash))) {
        throw badRequest('Password saat ini salah.', { field: 'currentPassword' });
      }
    }
    assertPasswordAllowed(body.password);
    const passwordHash = await hashPassword(body.password);
    const now = new Date();
    await prismaAdmin.$transaction(async (tx) => {
      await tx.accountIdentity.update({
        where: { id: identity.id },
        data: { passwordHash, passwordUpdatedAt: now, failedPasswordAttempts: 0, passwordLockedUntil: null },
      });
      const links = await tx.staffIdentity.findMany({ where: { identityId: identity.id }, select: { staffId: true } });
      for (const link of links) await revokeStaffSessions(tx, link.staffId);
      const staff = await tx.staff.findFirstOrThrow({ where: { id: user.sub, tenantId: user.tenantId } });
      await writeStaffAudit(tx, {
        tenantId: staff.tenantId,
        staffId: staff.id,
        actor: { id: staff.id, name: staff.name },
        action: identity.passwordHash ? 'ACCOUNT_PASSWORD_CHANGED' : 'ACCOUNT_PASSWORD_SET',
        metadata: { identityId: identity.id },
      });
    });
    return success({ saved: true, reauthenticate: true });
  });
}
