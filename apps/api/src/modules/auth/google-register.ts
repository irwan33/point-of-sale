import { createHash, createHmac, randomBytes } from 'node:crypto';

import { ownerPinSchema, registerAccountSchema, RESERVED_TENANT_SLUGS } from '@pos/shared';
import { z } from 'zod';

import { getEnv } from '../../env';
import { hashPassword } from '../../lib/account-password';
import {
  REGISTRATION_DRAFT_COOKIE,
  REGISTRATION_DRAFT_COOKIE_SECONDS,
  hasForeignOrigin,
  readTenantPicker,
  serializeCentralCookie,
} from '../../lib/browser-auth';
import { createCaptchaVerifier } from '../../lib/captcha';
import { badRequest, conflict, forbidden, notFound, rateLimited, unauthorized } from '../../lib/errors';
import { hashPin } from '../../lib/password';
import { success } from '../../lib/http';
import { Prisma, prismaAdmin } from '../../lib/prisma';
import { cookiesAreSecure, readCookie } from '../../lib/session-cookies';
import {
  SELF_SIGNUP_PLAN_CODE,
  SELF_SIGNUP_TRIAL_PLAN_CODE,
  assertTenantSlug,
  createTenant,
  normalizeTenantSlug,
} from '../../lib/tenant-provisioning';
import { buildTenantHandoffUrl } from '../../lib/tenant-url';
import type { AppInstance } from '../../types';

import { sendVerification } from './password';

const REGISTRATION_WINDOW_MS = 15 * 60_000;
const REGISTRATION_MAX_ATTEMPTS = 5;
const ipAttempts = new Map<string, { count: number; resetAt: number }>();
const emailAttempts = new Map<string, { count: number; resetAt: number }>();
const accountAttempts = new Map<string, { count: number; resetAt: number }>();

/** Akun password yang belum dibuat: disimpan di draf dan baru menjadi identitas saat usaha dibuat. */
type PendingAccount = { username: string; email: string; passwordHash: string };

const registerSchema = z.object({
  draftToken: z.string().trim().min(20).max(200).optional(),
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(3).max(63),
  consent: z.literal(true),
  consentVersion: z.string().trim().min(1).max(40),
  captchaToken: z.string().trim().min(5).max(2048),
  pin: ownerPinSchema,
});

function assertRateLimit(attempts: Map<string, { count: number; resetAt: number }>, key: string): void {
  const now = Date.now();
  const current = attempts.get(key);
  if (!current || current.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + REGISTRATION_WINDOW_MS });
    return;
  }
  if (current.count >= REGISTRATION_MAX_ATTEMPTS) {
    throw rateLimited('Terlalu banyak percobaan registrasi. Coba lagi nanti.');
  }
  current.count += 1;
  attempts.set(key, current);
}

function registrationHandoff(draftToken: string, jwtSecret: string): string {
  return createHmac('sha256', jwtSecret).update(draftToken).digest('base64url');
}

function isTenantSlugConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return false;
  }
  const target = error.meta?.target;
  if (target === 'slug' || target === 'tenants_slug_key') return true;
  return (
    Array.isArray(target) &&
    target.length === 1 &&
    (target[0] === 'slug' || target[0] === 'tenants_slug_key')
  );
}

const slugAttempts = new Map<string, { count: number; resetAt: number }>();
const slugQuerySchema = z.object({ slug: z.string().max(100) });

export async function googleRegisterRoutes(app: AppInstance): Promise<void> {
  // Draf aktif dari cookie host-only untuk halaman /daftar/usaha (email Google yang akan menjadi OWNER).
  app.get('/public/register/draft', async (request, reply) => {
    if (!getEnv().SELF_SIGNUP_ENABLED) throw notFound('Pendaftaran mandiri tidak tersedia.');
    reply.header('cache-control', 'no-store');
    const draftToken = readCookie(request.headers.cookie, REGISTRATION_DRAFT_COOKIE);
    const draft = draftToken
      ? await prismaAdmin.registrationDraft.findUnique({
          where: { tokenHash: createHash('sha256').update(draftToken).digest('hex') },
        })
      : null;
    if (!draft || draft.consumedAt || draft.expiresAt <= new Date()) {
      throw notFound('Sesi pendaftaran kedaluwarsa.');
    }
    return success({ email: draft.email });
  });

  // Cek ketersediaan slug: label DNS valid, tidak dicadangkan, belum dipakai.
  app.get('/public/register/slug', async (request, reply) => {
    if (!getEnv().SELF_SIGNUP_ENABLED) throw notFound('Pendaftaran mandiri tidak tersedia.');
    reply.header('cache-control', 'no-store');
    const now = Date.now();
    const current = slugAttempts.get(request.ip);
    if (!current || current.resetAt <= now) slugAttempts.set(request.ip, { count: 1, resetAt: now + 60_000 });
    else if (current.count >= 60) throw rateLimited('Terlalu banyak permintaan. Coba lagi nanti.');
    else current.count += 1;
    const parsed = slugQuerySchema.safeParse(request.query);
    const slug = parsed.success ? parsed.data.slug : '';
    if ((RESERVED_TENANT_SLUGS as readonly string[]).includes(slug)) {
      return success({ available: false, reason: 'reserved' });
    }
    try {
      if (slug !== normalizeTenantSlug(slug)) throw new Error('invalid');
      assertTenantSlug(slug);
    } catch {
      return success({ available: false, reason: 'invalid' });
    }
    const taken = await prismaAdmin.tenant.findUnique({ where: { slug }, select: { id: true } });
    return success(taken ? { available: false, reason: 'taken' } : { available: true });
  });

  // Langkah 1 pendaftaran tanpa Google: username + email + password -> draf -> /daftar/usaha (langkah sama dengan Google).
  app.post(
    '/public/register/password',
    { schema: { tags: ['Public'], summary: 'Daftar akun username/email + password' }, bodyLimit: 2048 },
    async (request, reply) => {
      const env = getEnv();
      if (!env.SELF_SIGNUP_ENABLED) throw notFound('Pendaftaran mandiri tidak tersedia.');
      if (hasForeignOrigin(request, env.AUTH_CENTRAL_URL)) throw forbidden();
      reply.header('cache-control', 'no-store');
      const parsed = registerAccountSchema.safeParse(request.body);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw badRequest(issue?.message ?? 'Data akun tidak valid.', { field: issue?.path[0] });
      }
      assertRateLimit(accountAttempts, request.ip);
      const { username, email, password } = parsed.data;
      // Satu orang satu akun: email yang sudah dipakai identitas mana pun (Google atau password) ditolak.
      const [usernameTaken, emailTaken] = await Promise.all([
        prismaAdmin.googleIdentity.count({ where: { username } }),
        prismaAdmin.googleIdentity.count({ where: { email: { equals: email, mode: 'insensitive' } } }),
      ]);
      if (usernameTaken) throw conflict('Username sudah dipakai.', { field: 'username' });
      if (emailTaken) throw conflict('Email sudah terdaftar. Silakan masuk atau gunakan Lupa password.', { field: 'email' });

      const account: PendingAccount = { username, email, passwordHash: await hashPassword(password) };
      const draftToken = randomBytes(32).toString('base64url');
      const issuedAt = new Date();
      await prismaAdmin.registrationDraft.create({
        data: {
          tokenHash: createHash('sha256').update(draftToken).digest('hex'),
          email,
          data: { account },
          createdAt: issuedAt,
          expiresAt: new Date(issuedAt.getTime() + REGISTRATION_DRAFT_COOKIE_SECONDS * 1000),
        },
      });
      reply.header(
        'set-cookie',
        serializeCentralCookie(REGISTRATION_DRAFT_COOKIE, draftToken, REGISTRATION_DRAFT_COOKIE_SECONDS, cookiesAreSecure()),
      );
      return success({ redirectUrl: '/daftar/usaha' });
    },
  );

  // Tambah usaha dari pemilih usaha: akun yang sudah masuk (Google atau password) langsung ke langkah data usaha.
  app.post(
    '/public/register/add-tenant',
    {
      schema: { tags: ['Public'], summary: 'Tambah usaha untuk akun yang sedang masuk' },
      bodyLimit: 1024,
      config: { rateLimit: { max: getEnv().AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const env = getEnv();
      if (!env.SELF_SIGNUP_ENABLED) throw notFound('Pendaftaran mandiri tidak tersedia.');
      if (hasForeignOrigin(request, env.AUTH_CENTRAL_URL)) throw forbidden();
      reply.header('cache-control', 'no-store');
      const identityId = await readTenantPicker(request, env.JWT_SECRET);
      const identity = identityId ? await prismaAdmin.googleIdentity.findUnique({ where: { id: identityId } }) : null;
      if (!identity) throw unauthorized('Sesi berakhir. Masuk lagi untuk menambah usaha.');
      const draftToken = randomBytes(32).toString('base64url');
      const issuedAt = new Date();
      await prismaAdmin.registrationDraft.create({
        data: {
          tokenHash: createHash('sha256').update(draftToken).digest('hex'),
          email: identity.email,
          googleSub: identity.googleSub,
          data: { identityId: identity.id },
          createdAt: issuedAt,
          expiresAt: new Date(issuedAt.getTime() + REGISTRATION_DRAFT_COOKIE_SECONDS * 1000),
        },
      });
      reply.header(
        'set-cookie',
        serializeCentralCookie(REGISTRATION_DRAFT_COOKIE, draftToken, REGISTRATION_DRAFT_COOKIE_SECONDS, cookiesAreSecure()),
      );
      return success({ redirectUrl: '/daftar/usaha' });
    },
  );

  app.post(
    '/public/register/google',
    { schema: { tags: ['Public'], summary: 'Daftar tenant dengan Google' }, bodyLimit: 16 * 1024 },
    async (request, reply) => {
      if (!getEnv().SELF_SIGNUP_ENABLED) throw notFound('Pendaftaran mandiri tidak tersedia.');
      if (hasForeignOrigin(request, getEnv().AUTH_CENTRAL_URL)) throw forbidden();
      const parsed = registerSchema.safeParse(request.body);
      if (!parsed.success) {
        throw badRequest('Data pendaftaran tidak valid.', {
          fields: Object.keys(parsed.error.flatten().fieldErrors),
        });
      }
      const body = parsed.data;
      const draftToken = body.draftToken ?? readCookie(request.headers.cookie, REGISTRATION_DRAFT_COOKIE);
      if (!draftToken || draftToken.length < 20 || draftToken.length > 200) {
        throw badRequest('Sesi pendaftaran kedaluwarsa.', { field: 'session' });
      }
      const slug = normalizeTenantSlug(body.slug);
      try {
        assertTenantSlug(slug);
      } catch {
        throw badRequest('Slug tenant tidak valid.', { field: 'slug' });
      }

      assertRateLimit(ipAttempts, request.ip);
      const env = getEnv();
      let captchaValid = false;
      try {
        captchaValid = await createCaptchaVerifier(env).verify(body.captchaToken, request.ip);
      } catch {
        captchaValid = false;
      }
      if (!captchaValid) throw badRequest('CAPTCHA tidak valid.', { field: 'captchaToken' });

      const tokenHash = createHash('sha256').update(draftToken).digest('hex');
      const handoffCode = registrationHandoff(draftToken, env.JWT_SECRET);
      const codeHash = createHash('sha256').update(handoffCode).digest('hex');
      const redirectToTenant = (tenantSlug: string) => {
        const handoffUrl = buildTenantHandoffUrl({
          slug: tenantSlug,
          baseDomain: env.domain.baseDomain,
          centralUrl: env.AUTH_CENTRAL_URL,
          code: handoffCode,
        });
        reply.header('cache-control', 'no-store');
        reply.header('referrer-policy', 'no-referrer');
        if (readCookie(request.headers.cookie, REGISTRATION_DRAFT_COOKIE) !== null) {
          reply.header('set-cookie', serializeCentralCookie(REGISTRATION_DRAFT_COOKIE, '', 0, cookiesAreSecure()));
        }
        // Formulir browser memakai fetch JSON agar galat per kolom tampil; ia lalu membuka redirectUrl.
        if (/\bapplication\/json\b/i.test(request.headers.accept ?? '')) {
          return success({ redirectUrl: handoffUrl.toString() });
        }
        return reply.redirect(handoffUrl.toString(), 302);
      };

      const draft = await prismaAdmin.registrationDraft.findUnique({ where: { tokenHash } });
      if (!draft) throw badRequest('Sesi pendaftaran kedaluwarsa.');
      assertRateLimit(emailAttempts, draft.email.trim().toLowerCase());
      const draftData = draft.data as { identityId?: string; account?: PendingAccount } | null;
      // Draf akun password baru mendapat identityId saat usaha dibuat (lihat transaksi di bawah).
      const identityId = draftData?.identityId;
      const account = identityId ? undefined : draftData?.account;
      if (!identityId && !account) throw badRequest('Identitas pendaftaran tidak ditemukan.');
      // Nama staf pemilik = nama akun (nama Google atau username), bukan email; kolom staf maksimal 60 karakter.
      const identityName = identityId
        ? (await prismaAdmin.googleIdentity.findUnique({ where: { id: identityId }, select: { name: true } }))?.name.trim()
        : undefined;
      const ownerName = (account?.username ?? (identityName || draft.email)).slice(0, 60);

      if (draft.consumedAt) {
        if (!draft.tenantId) throw conflict('Registrasi sebelumnya tidak dapat dipulihkan.');
        const [tenant, handoff] = await Promise.all([
          prismaAdmin.tenant.findUnique({ where: { id: draft.tenantId } }),
          prismaAdmin.handoffCode.findUnique({ where: { codeHash } }),
        ]);
        if (!tenant || !handoff || handoff.tenantId !== tenant.id || handoff.identityId !== identityId) {
          throw conflict('Registrasi sebelumnya tidak dapat dipulihkan.');
        }
        return redirectToTenant(tenant.slug);
      }
      if (draft.expiresAt <= new Date()) throw badRequest('Sesi pendaftaran kedaluwarsa.');

      const existing = await prismaAdmin.tenant.findUnique({ where: { slug } });
      if (existing) throw conflict('Slug tenant sudah digunakan.', { field: 'slug' });
      const pinHash = await hashPin(body.pin);

      try {
        const result = await prismaAdmin.$transaction(async (tx) => {
          const claimedAt = new Date();
          const claimed = await tx.registrationDraft.updateMany({
            where: { id: draft.id, consumedAt: null, expiresAt: { gt: claimedAt } },
            data: { consumedAt: claimedAt },
          });

          if (claimed.count === 0) {
            const current = await tx.registrationDraft.findUnique({ where: { id: draft.id } });
            if (!current?.consumedAt || !current.tenantId) {
              throw badRequest('Sesi pendaftaran kedaluwarsa atau sudah dipakai.');
            }
            const [tenant, handoff] = await Promise.all([
              tx.tenant.findUnique({ where: { id: current.tenantId } }),
              tx.handoffCode.findUnique({ where: { codeHash } }),
            ]);
            const currentIdentityId = (current.data as { identityId?: string } | null)?.identityId;
            if (!tenant || !handoff || handoff.tenantId !== tenant.id || handoff.identityId !== currentIdentityId) {
              throw conflict('Registrasi sebelumnya tidak dapat dipulihkan.');
            }
            return { tenant, newAccount: null };
          }

          const plan = await tx.plan.findUniqueOrThrow({ where: { code: SELF_SIGNUP_PLAN_CODE } });
          const trialPlan = await tx.plan.findUniqueOrThrow({ where: { code: SELF_SIGNUP_TRIAL_PLAN_CODE } });
          const provisioning = await createTenant(tx, {
            name: body.name,
            slug,
            ownerName,
            planId: plan.id,
            trialPlanId: trialPlan.id,
            now: claimedAt,
          });
          const tenant = provisioning.tenant;
          const ownerIdentity = account
            ? await tx.googleIdentity.create({
                data: {
                  email: account.email,
                  emailVerified: false,
                  name: account.username,
                  username: account.username,
                  passwordHash: account.passwordHash,
                  passwordUpdatedAt: claimedAt,
                },
              })
            : null;
          const ownerIdentityId = ownerIdentity?.id ?? identityId!;
          // Hash password tidak disimpan lagi di draf setelah identitas dibuat.
          await tx.registrationDraft.update({
            where: { id: draft.id },
            data: { tenantId: tenant.id, data: { identityId: ownerIdentityId } },
          });
          await tx.staff.update({
            where: { id: provisioning.ownerId },
            data: {
              pinHash,
              pinUpdatedAt: claimedAt,
              mustChangePin: false,
              setupTokenHash: null,
              setupTokenExpiresAt: null,
            },
          });
          await tx.staffGoogleIdentity.create({
            data: { tenantId: tenant.id, staffId: provisioning.ownerId, identityId: ownerIdentityId },
          });
          await tx.consentRecord.create({
            data: { tenantId: tenant.id, identityId: ownerIdentityId, consentVersion: body.consentVersion },
          });
          await tx.handoffCode.create({
            data: {
              codeHash,
              identityId: ownerIdentityId,
              staffId: provisioning.ownerId,
              tenantId: tenant.id,
              tenantSlug: tenant.slug,
              expiresAt: new Date(claimedAt.getTime() + 60_000),
            },
          });
          await tx.authEvent.create({
            data: {
              eventType: account ? 'PASSWORD_REGISTRATION' : 'GOOGLE_REGISTRATION',
              outcome: 'SUCCESS',
              tenantSlug: tenant.slug,
              identityId: ownerIdentityId,
              staffId: provisioning.ownerId,
            },
          });
          return { tenant, newAccount: ownerIdentity };
        });
        if (result.newAccount) await sendVerification(result.newAccount).catch(() => false);
        return redirectToTenant(result.tenant.slug);
      } catch (error) {
        if (isTenantSlugConflict(error)) throw conflict('Slug tenant sudah digunakan.', { field: 'slug' });
        // Username/email direbut orang lain antara langkah 1 dan pembuatan usaha.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw conflict('Username atau email sudah dipakai akun lain. Daftar ulang dengan data lain.', { field: 'session' });
        }
        throw error;
      }
    },
  );
}
