import {
  emailCodeConfirmSchema,
  emailLoginSchema,
  forgotPasswordSchema,
  passwordLoginSchema,
  resetPasswordSchema,
} from '@pos/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { getEnv } from '../../env';
import { assertPasswordAllowed, hashPassword, needsRehash, passwordLockMinutes, verifyPassword } from '../../lib/account-password';
import {
  hasForeignOrigin,
  serializeCentralCookie,
  signTenantPicker,
  TENANT_PICKER_COOKIE,
  TENANT_PICKER_TTL_SECONDS,
} from '../../lib/browser-auth';
import { badRequest, forbidden, unauthorized } from '../../lib/errors';
import { success } from '../../lib/http';
import { prismaAdmin } from '../../lib/prisma';
import { cookiesAreSecure, readCookie } from '../../lib/session-cookies';
import { revokeStaffSessions } from '../../lib/staff-sessions';
import { getTenantContext } from '../../lib/tenant-context';
import { CHALLENGE_COOKIE, CHALLENGE_COOKIE_SECONDS, issueCode, verifyCode } from '../../lib/verification-codes';
import type { AppInstance } from '../../types';

const LOGIN_FAILED = 'Email atau password salah.';
const USERNAME_LOGIN_FAILED = 'Username atau password salah.';
const LOCKED = 'Akun terkunci sementara karena terlalu banyak percobaan. Coba lagi nanti.';
const CODE_INVALID = 'Kode salah, kedaluwarsa, atau sudah dipakai.';

type Identity = NonNullable<Awaited<ReturnType<typeof prismaAdmin.accountIdentity.findUnique>>>;

/**
 * Pemeriksaan password bersama (email atau username lama): hash palsu untuk akun tak dikenal (waktu mirip),
 * kunci progresif di database (5, 10, 20, 40, 60 menit), pesan sama untuk akun tak dikenal dan password salah.
 */
async function checkPassword(identity: Identity | null, password: string, failed: string): Promise<Identity> {
  const valid = await verifyPassword(password, identity?.passwordHash ?? null);
  const now = new Date();
  const fail = async (reason: string) => {
    await prismaAdmin.authEvent.create({
      data: { eventType: 'PASSWORD_LOGIN', outcome: 'FAILURE', identityId: identity?.id ?? null, metadata: { reason } },
    });
  };
  if (!identity || !identity.passwordHash) {
    await fail('IDENTITY_UNKNOWN');
    throw unauthorized(failed);
  }
  if (identity.passwordLockedUntil && identity.passwordLockedUntil > now) {
    await fail('LOCKED');
    // Hanya pemegang password yang benar yang mengetahui akun ini terkunci.
    throw unauthorized(valid ? LOCKED : failed);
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
    throw unauthorized(failed);
  }
  await prismaAdmin.accountIdentity.update({
    where: { id: identity.id },
    data: {
      failedPasswordAttempts: 0,
      passwordLockedUntil: null,
      // Hash bcrypt lama diganti argon2id saat password terbukti benar.
      ...(needsRehash(identity.passwordHash) ? { passwordHash: await hashPassword(password) } : {}),
    },
  });
  return identity;
}

async function openTenantPicker(reply: FastifyReply, identityId: string, eventType: string) {
  await prismaAdmin.accountIdentity.update({ where: { id: identityId }, data: { lastLoginAt: new Date() } });
  await prismaAdmin.authEvent.create({ data: { eventType, outcome: 'SUCCESS', identityId } });
  const secure = cookiesAreSecure();
  reply.header('set-cookie', [
    serializeCentralCookie(TENANT_PICKER_COOKIE, await signTenantPicker(identityId, getEnv().JWT_SECRET), TENANT_PICKER_TTL_SECONDS, secure),
    serializeCentralCookie(CHALLENGE_COOKIE, '', 0, secure),
  ]);
  return success({ redirectUrl: '/pilih-tenant' });
}

function parseOrThrow<T>(result: { success: true; data: T } | { success: false; error: { issues: Array<{ message: string; path: PropertyKey[] }> } }): T {
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw badRequest(issue?.message ?? 'Data tidak valid.', { field: issue?.path[0] });
}

export async function passwordAuthRoutes(app: AppInstance): Promise<void> {
  const authRateLimit = { rateLimit: { max: getEnv().AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } };
  const codeRateLimit = { rateLimit: { max: getEnv().AUTH_RATE_LIMIT_MAX * 4, timeWindow: '1 minute' } };

  function assertCentral(request: FastifyRequest) {
    if (getTenantContext()?.tenantSlug) throw badRequest('Login akun hanya melalui domain pusat.');
    if (hasForeignOrigin(request, getEnv().AUTH_CENTRAL_URL)) throw forbidden();
  }

  // Login langkah 1: email + password benar -> kode LOGIN ke email (cookie challenge). Salah: pesan umum, tanpa email.
  app.post('/auth/login', { config: authRateLimit, bodyLimit: 2048 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    assertCentral(request);
    const body = parseOrThrow(emailLoginSchema.safeParse(request.body));
    const identity = await prismaAdmin.accountIdentity.findUnique({ where: { email: body.email } });
    await checkPassword(identity, body.password, LOGIN_FAILED);
    const { challenge } = await issueCode({ email: body.email, purpose: 'LOGIN', ip: request.ip });
    reply.header('set-cookie', serializeCentralCookie(CHALLENGE_COOKIE, challenge, CHALLENGE_COOKIE_SECONDS, cookiesAreSecure()));
    return success({ sent: true });
  });

  // Login langkah 2: kode LOGIN (email + tujuan + challenge) -> cookie pemilih usaha.
  app.post('/auth/login/verify', { config: codeRateLimit, bodyLimit: 1024 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    assertCentral(request);
    const body = parseOrThrow(emailCodeConfirmSchema.safeParse(request.body));
    const valid = await verifyCode({
      email: body.email,
      purpose: 'LOGIN',
      challenge: readCookie(request.headers.cookie, CHALLENGE_COOKIE),
      code: body.code,
    });
    const identity = valid ? await prismaAdmin.accountIdentity.findUnique({ where: { email: body.email } }) : null;
    if (!identity) {
      await prismaAdmin.authEvent.create({ data: { eventType: 'LOGIN_CODE', outcome: 'FAILURE', metadata: { reason: 'CODE_INVALID' } } });
      throw badRequest(CODE_INVALID, { field: 'code' });
    }
    return openTenantPicker(reply, identity.id, 'LOGIN_CODE');
  });

  // Jalur lama: username + password langsung ke pemilih usaha (akun lama tanpa email terverifikasi). Email ditolak di sini.
  app.post('/auth/password/login', { config: authRateLimit, bodyLimit: 2048 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    assertCentral(request);
    const parsed = passwordLoginSchema.safeParse(request.body);
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Data tidak valid.');
    const username = parsed.data.identifier.toLowerCase();
    const identity = username.includes('@') ? null : await prismaAdmin.accountIdentity.findUnique({ where: { username } });
    await checkPassword(identity, parsed.data.password, USERNAME_LOGIN_FAILED);
    return openTenantPicker(reply, identity!.id, 'PASSWORD_LOGIN');
  });

  // Lupa/atur password langkah 1: respons dan cookie sama untuk email terdaftar atau tidak; kode hanya ke akun yang ada.
  app.post('/auth/password/forgot', { config: authRateLimit, bodyLimit: 1024 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    assertCentral(request);
    const { email } = parseOrThrow(forgotPasswordSchema.safeParse(request.body));
    const identity = await prismaAdmin.accountIdentity.findUnique({ where: { email }, select: { id: true } });
    const { challenge } = await issueCode({ email, purpose: 'RESET', ip: request.ip, send: Boolean(identity) });
    await prismaAdmin.authEvent.create({
      data: { eventType: 'PASSWORD_FORGOT', outcome: identity ? 'SUCCESS' : 'FAILURE', identityId: identity?.id ?? null },
    });
    reply.header('set-cookie', serializeCentralCookie(CHALLENGE_COOKIE, challenge, CHALLENGE_COOKIE_SECONDS, cookiesAreSecure()));
    return success({ sent: true });
  });

  // Langkah 2: kode RESET + password baru. Menaikkan session_version semua staf tertaut dan membuka kunci login.
  app.post('/auth/password/reset', { config: codeRateLimit, bodyLimit: 2048 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    assertCentral(request);
    const body = parseOrThrow(resetPasswordSchema.safeParse(request.body));
    assertPasswordAllowed(body.password);
    const valid = await verifyCode({
      email: body.email,
      purpose: 'RESET',
      challenge: readCookie(request.headers.cookie, CHALLENGE_COOKIE),
      code: body.code,
    });
    const identity = valid ? await prismaAdmin.accountIdentity.findUnique({ where: { email: body.email } }) : null;
    if (!identity) throw badRequest(CODE_INVALID, { field: 'code' });
    const passwordHash = await hashPassword(body.password);
    const now = new Date();
    await prismaAdmin.$transaction(async (tx) => {
      await tx.accountIdentity.update({
        where: { id: identity.id },
        // Kode ke email membuktikan kepemilikan email (akun buatan admin/OWNER menjadi terverifikasi).
        data: { passwordHash, passwordUpdatedAt: now, emailVerified: true, failedPasswordAttempts: 0, passwordLockedUntil: null },
      });
      const links = await tx.staffIdentity.findMany({ where: { identityId: identity.id }, select: { staffId: true } });
      for (const link of links) await revokeStaffSessions(tx, link.staffId);
      await tx.authEvent.create({ data: { eventType: 'PASSWORD_RESET', outcome: 'SUCCESS', identityId: identity.id } });
    });
    reply.header('set-cookie', serializeCentralCookie(CHALLENGE_COOKIE, '', 0, cookiesAreSecure()));
    return success({ reset: true });
  });
}
