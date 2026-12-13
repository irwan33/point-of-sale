import { createHash, createHmac, randomBytes } from 'node:crypto';

import {
  emailCodeConfirmSchema,
  ownerPinSchema,
  registerStartSchema,
  RESERVED_TENANT_SLUGS,
  SIGNUP_PLAN_CODES,
} from '@pos/shared';
import { z } from 'zod';

import { getEnv } from '../../env';
import { assertPasswordAllowed, hashPassword } from '../../lib/account-password';
import {
  REGISTRATION_DRAFT_COOKIE,
  REGISTRATION_DRAFT_COOKIE_SECONDS,
  hasForeignOrigin,
  readTenantPicker,
  serializeCentralCookie,
} from '../../lib/browser-auth';
import { createCaptchaVerifier } from '../../lib/captcha';
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  rateLimited,
  unauthorized,
} from '../../lib/errors';
import { hashPin } from '../../lib/password';
import { success } from '../../lib/http';
import { Prisma, prismaAdmin } from '../../lib/prisma';
import { cookiesAreSecure, readCookie } from '../../lib/session-cookies';
import {
  CHALLENGE_COOKIE,
  CHALLENGE_COOKIE_SECONDS,
  issueCode,
  verifyCode,
} from '../../lib/verification-codes';
import {
  assertTenantSlug,
  createTenant,
  normalizeTenantSlug,
  suggestTenantSlug,
} from '../../lib/tenant-provisioning';
import { buildTenantHandoffUrl } from '../../lib/tenant-url';
import type { AppInstance } from '../../types';

const REGISTRATION_WINDOW_MS = 15 * 60_000;
const REGISTRATION_MAX_ATTEMPTS = 5;
const ipAttempts = new Map<string, { count: number; resetAt: number }>();
const emailAttempts = new Map<string, { count: number; resetAt: number }>();
const accountAttempts = new Map<string, { count: number; resetAt: number }>();

/** Akun yang belum dibuat: hanya hash password di draf; `verifiedAt` diisi setelah kode REGISTER benar (Langkah 2). */
type PendingAccount = { email: string; passwordHash: string; verifiedAt?: string };

function draftHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Draf yang boleh lanjut ke Langkah 3-4: akun baru yang emailnya terverifikasi, atau Tambah usaha dari akun yang masuk. */
function draftReady(data: unknown): boolean {
  const value = data as { identityId?: string; account?: PendingAccount } | null;
  return Boolean(value?.identityId || value?.account?.verifiedAt);
}

/** Draf "tambah usaha" untuk akun yang sudah ada; cookie-nya membuka /daftar/usaha (langkah data usaha). */
export async function addTenantDraftCookie(identity: {
  id: string;
  email: string;
}): Promise<string> {
  const draftToken = randomBytes(32).toString('base64url');
  const issuedAt = new Date();
  await prismaAdmin.registrationDraft.create({
    data: {
      tokenHash: createHash('sha256').update(draftToken).digest('hex'),
      email: identity.email,
      data: { identityId: identity.id },
      createdAt: issuedAt,
      expiresAt: new Date(issuedAt.getTime() + REGISTRATION_DRAFT_COOKIE_SECONDS * 1000),
    },
  });
  return serializeCentralCookie(
    REGISTRATION_DRAFT_COOKIE,
    draftToken,
    REGISTRATION_DRAFT_COOKIE_SECONDS,
    cookiesAreSecure(),
  );
}

export function registeredNotice(centralUrl: string) {
  return {
    subject: 'Email Anda sudah terdaftar di UbyKasir',
    text: [
      'Seseorang (mungkin Anda) mencoba mendaftar dengan email ini, tetapi email ini sudah punya akun UbyKasir.',
      `Silakan masuk di ${new URL('/masuk', centralUrl).toString()} atau gunakan "Lupa password" di halaman itu.`,
      'Abaikan email ini bila Anda tidak memintanya.',
    ].join('\n'),
  };
}

const registerSchema = z.object({
  draftToken: z.string().trim().min(20).max(200).optional(),
  name: z.string().trim().min(2).max(120),
  // Kosong = dibuat otomatis dari nama toko (suggestTenantSlug).
  slug: z.string().trim().max(30).optional(),
  consent: z.literal(true),
  consentVersion: z.string().trim().min(1).max(40),
  captchaToken: z.string().trim().min(5).max(2048),
  pin: ownerPinSchema,
  // Paket pilihan Langkah 3; hanya kode, harga dan fitur selalu dari database.
  plan: z.enum(SIGNUP_PLAN_CODES),
});

function assertRateLimit(
  attempts: Map<string, { count: number; resetAt: number }>,
  key: string,
): void {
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

export async function signupRoutes(app: AppInstance): Promise<void> {
  // Draf aktif dari cookie host-only untuk halaman /daftar/usaha (email akun yang akan menjadi OWNER).
  app.get('/public/register/draft', async (request, reply) => {
    if (!getEnv().SELF_SIGNUP_ENABLED) throw notFound('Pendaftaran mandiri tidak tersedia.');
    reply.header('cache-control', 'no-store');
    const draftToken = readCookie(request.headers.cookie, REGISTRATION_DRAFT_COOKIE);
    const draft = draftToken
      ? await prismaAdmin.registrationDraft.findUnique({
          where: { tokenHash: createHash('sha256').update(draftToken).digest('hex') },
        })
      : null;
    if (!draft || draft.consumedAt || draft.expiresAt <= new Date() || !draftReady(draft.data)) {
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
    if (!current || current.resetAt <= now)
      slugAttempts.set(request.ip, { count: 1, resetAt: now + 60_000 });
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

  // Langkah 1: email + password -> draf 24 jam (hanya hash password) + kode REGISTER. Email yang sudah terdaftar
  // mendapat respons dan cookie yang sama ("kode dikirim"), tetapi email-nya memberi tahu bahwa akun sudah ada.
  app.post(
    '/public/register/start',
    {
      schema: { tags: ['Public'], summary: 'Daftar: email + password, kirim kode' },
      bodyLimit: 2048,
    },
    async (request, reply) => {
      const env = getEnv();
      if (!env.SELF_SIGNUP_ENABLED) throw notFound('Pendaftaran mandiri tidak tersedia.');
      if (hasForeignOrigin(request, env.AUTH_CENTRAL_URL)) throw forbidden();
      reply.header('cache-control', 'no-store');
      const parsed = registerStartSchema.safeParse(request.body);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw badRequest(issue?.message ?? 'Data akun tidak valid.', { field: issue?.path[0] });
      }
      const { email, password } = parsed.data;
      assertPasswordAllowed(password);
      assertRateLimit(accountAttempts, request.ip);
      const [registered, passwordHash] = await Promise.all([
        prismaAdmin.accountIdentity.count({ where: { email } }),
        hashPassword(password),
      ]);
      const { challenge } = await issueCode({
        email,
        purpose: 'REGISTER',
        ip: request.ip,
        ...(registered ? { notice: registeredNotice(env.AUTH_CENTRAL_URL) } : {}),
      });
      const draftToken = randomBytes(32).toString('base64url');
      const issuedAt = new Date();
      const account: PendingAccount = { email, passwordHash };
      await prismaAdmin.registrationDraft.create({
        data: {
          tokenHash: draftHash(draftToken),
          email,
          data: { account },
          createdAt: issuedAt,
          expiresAt: new Date(issuedAt.getTime() + REGISTRATION_DRAFT_COOKIE_SECONDS * 1000),
        },
      });
      const secure = cookiesAreSecure();
      reply.header('set-cookie', [
        serializeCentralCookie(
          REGISTRATION_DRAFT_COOKIE,
          draftToken,
          REGISTRATION_DRAFT_COOKIE_SECONDS,
          secure,
        ),
        serializeCentralCookie(CHALLENGE_COOKIE, challenge, CHALLENGE_COOKIE_SECONDS, secure),
      ]);
      return success({ sent: true });
    },
  );

  // Langkah 2: kode REGISTER (terikat email, tujuan, dan cookie challenge) menandai draf terverifikasi.
  app.post(
    '/public/register/verify',
    {
      schema: { tags: ['Public'], summary: 'Daftar: verifikasi kode email' },
      bodyLimit: 1024,
      config: { rateLimit: { max: getEnv().AUTH_RATE_LIMIT_MAX * 4, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const env = getEnv();
      if (!env.SELF_SIGNUP_ENABLED) throw notFound('Pendaftaran mandiri tidak tersedia.');
      if (hasForeignOrigin(request, env.AUTH_CENTRAL_URL)) throw forbidden();
      reply.header('cache-control', 'no-store');
      const parsed = emailCodeConfirmSchema.safeParse(request.body);
      if (!parsed.success) throw badRequest('Kode harus 6 digit angka.', { field: 'code' });
      const { email, code } = parsed.data;
      const draftToken = readCookie(request.headers.cookie, REGISTRATION_DRAFT_COOKIE);
      const draft = draftToken
        ? await prismaAdmin.registrationDraft.findUnique({
            where: { tokenHash: draftHash(draftToken) },
          })
        : null;
      const account = (draft?.data as { account?: PendingAccount } | null)?.account;
      const valid = await verifyCode({
        email,
        purpose: 'REGISTER',
        challenge: readCookie(request.headers.cookie, CHALLENGE_COOKIE),
        code,
      });
      if (!valid)
        throw badRequest('Kode salah, kedaluwarsa, atau sudah dipakai.', { field: 'code' });
      if (
        !draft ||
        !account ||
        draft.email !== email ||
        draft.consumedAt ||
        draft.expiresAt <= new Date()
      ) {
        throw badRequest('Sesi pendaftaran kedaluwarsa. Mulai lagi pendaftaran.', {
          field: 'session',
        });
      }
      await prismaAdmin.registrationDraft.update({
        where: { id: draft.id },
        data: { data: { account: { ...account, verifiedAt: new Date().toISOString() } } },
      });
      reply.header(
        'set-cookie',
        serializeCentralCookie(CHALLENGE_COOKIE, '', 0, cookiesAreSecure()),
      );
      return success({ redirectUrl: '/daftar/usaha' });
    },
  );

  // Tambah usaha dari pemilih usaha: akun yang sudah masuk langsung ke langkah data usaha.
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
      const identity = identityId
        ? await prismaAdmin.accountIdentity.findUnique({ where: { id: identityId } })
        : null;
      if (!identity) throw unauthorized('Sesi berakhir. Masuk lagi untuk menambah usaha.');
      reply.header('set-cookie', await addTenantDraftCookie(identity));
      return success({ redirectUrl: '/daftar/usaha' });
    },
  );

  app.post(
    '/public/register',
    {
      schema: { tags: ['Public'], summary: 'Buat usaha dari draf pendaftaran' },
      bodyLimit: 16 * 1024,
    },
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
      const draftToken =
        body.draftToken ?? readCookie(request.headers.cookie, REGISTRATION_DRAFT_COOKIE);
      if (!draftToken || draftToken.length < 20 || draftToken.length > 200) {
        throw badRequest('Sesi pendaftaran kedaluwarsa.', { field: 'session' });
      }
      const requestedSlug = body.slug ? normalizeTenantSlug(body.slug) : null;
      if (requestedSlug !== null) {
        try {
          assertTenantSlug(requestedSlug);
        } catch {
          throw badRequest('Slug tenant tidak valid.', { field: 'slug' });
        }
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
          reply.header(
            'set-cookie',
            serializeCentralCookie(REGISTRATION_DRAFT_COOKIE, '', 0, cookiesAreSecure()),
          );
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
      // Draf akun baru mendapat identityId saat usaha dibuat (lihat transaksi di bawah); email wajib sudah terverifikasi.
      const identityId = draftData?.identityId;
      const account = identityId ? undefined : draftData?.account;
      if (!identityId && !account?.verifiedAt)
        throw badRequest('Verifikasi email lebih dulu.', { field: 'session' });
      // Nama staf pemilik = nama akun (username atau nama akun), bukan email; kolom staf maksimal 60 karakter.
      const identityName = identityId
        ? (
            await prismaAdmin.accountIdentity.findUnique({
              where: { id: identityId },
              select: { name: true },
            })
          )?.name.trim()
        : undefined;
      const ownerName = (identityName || draft.email.split('@')[0] || draft.email).slice(0, 60);

      if (draft.consumedAt) {
        if (!draft.tenantId) throw conflict('Registrasi sebelumnya tidak dapat dipulihkan.');
        const [tenant, handoff] = await Promise.all([
          prismaAdmin.tenant.findUnique({ where: { id: draft.tenantId } }),
          prismaAdmin.handoffCode.findUnique({ where: { codeHash } }),
        ]);
        if (
          !tenant ||
          !handoff ||
          handoff.tenantId !== tenant.id ||
          handoff.identityId !== identityId
        ) {
          throw conflict('Registrasi sebelumnya tidak dapat dipulihkan.');
        }
        return redirectToTenant(tenant.slug);
      }
      if (draft.expiresAt <= new Date()) throw badRequest('Sesi pendaftaran kedaluwarsa.');

      const slugTaken = async (candidate: string) =>
        Boolean(
          await prismaAdmin.tenant.findUnique({ where: { slug: candidate }, select: { id: true } }),
        );
      const slug = requestedSlug ?? (await suggestTenantSlug(body.name, slugTaken));
      if (requestedSlug !== null && (await slugTaken(slug))) {
        throw conflict('Slug tenant sudah digunakan.', { field: 'slug' });
      }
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
            if (
              !tenant ||
              !handoff ||
              handoff.tenantId !== tenant.id ||
              handoff.identityId !== currentIdentityId
            ) {
              throw conflict('Registrasi sebelumnya tidak dapat dipulihkan.');
            }
            return { tenant, newAccount: null };
          }

          const plan = await tx.plan.findUniqueOrThrow({ where: { code: body.plan } });
          const provisioning = await createTenant(tx, {
            name: body.name,
            slug,
            ownerName,
            planId: plan.id,
            now: claimedAt,
          });
          const tenant = provisioning.tenant;
          // Akun dibuat hanya di sini, dalam transaksi yang sama dengan tenant (email sudah dibuktikan lewat kode).
          const ownerIdentity = account
            ? await tx.accountIdentity.create({
                data: {
                  email: account.email,
                  emailVerified: true,
                  name: ownerName,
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
          await tx.staffIdentity.create({
            data: {
              tenantId: tenant.id,
              staffId: provisioning.ownerId,
              identityId: ownerIdentityId,
            },
          });
          await tx.consentRecord.create({
            data: {
              tenantId: tenant.id,
              identityId: ownerIdentityId,
              consentVersion: body.consentVersion,
            },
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
              eventType: account ? 'PASSWORD_REGISTRATION' : 'ADD_TENANT',
              outcome: 'SUCCESS',
              tenantSlug: tenant.slug,
              identityId: ownerIdentityId,
              staffId: provisioning.ownerId,
            },
          });
          return { tenant, newAccount: ownerIdentity };
        });
        return redirectToTenant(result.tenant.slug);
      } catch (error) {
        if (isTenantSlugConflict(error))
          throw conflict('Slug tenant sudah digunakan.', { field: 'slug' });
        // Username/email direbut orang lain antara langkah 1 dan pembuatan usaha.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw conflict('Email sudah terdaftar. Silakan masuk atau gunakan Lupa password.', {
            field: 'session',
          });
        }
        throw error;
      }
    },
  );
}
