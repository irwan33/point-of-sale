import { createHash, createHmac, randomBytes } from 'node:crypto';

import { z } from 'zod';
import { jwtVerify } from 'jose';
import { allowInsecureRequests, ClientSecretBasic, discovery } from 'openid-client';

import type { FastifyReply } from 'fastify';

import { getEnv } from '../../env';
import {
  REGISTRATION_DRAFT_COOKIE,
  REGISTRATION_DRAFT_COOKIE_SECONDS,
  redirectToAuthError,
  serializeCentralCookie,
  signTenantPicker,
  TENANT_PICKER_COOKIE,
  TENANT_PICKER_TTL_SECONDS,
  wantsHtml,
} from '../../lib/browser-auth';
import { notFound, unauthorized } from '../../lib/errors';
import { GoogleTokenValidationError, validateGoogleIdToken } from '../../lib/google-id-token';
import { success } from '../../lib/http';
import { hashOAuthState, consumeOAuthTransaction } from '../../lib/oauth-transactions';
import { Prisma, prismaAdmin } from '../../lib/prisma';
import { cookiesAreSecure } from '../../lib/session-cookies';
import { writeStaffAudit } from './google-invitations';
import { loadEligibleTenants } from './google-tenant-picker';
import { buildTenantHandoffUrl } from '../../lib/tenant-url';
import type { AppInstance } from '../../types';

const callbackSchema = z.object({
  code: z.string().trim().min(1).max(4096).optional(),
  state: z.string().trim().min(1).max(256).optional(),
  error: z.string().trim().min(1).max(256).optional(),
});

type OAuthBrowserSession = {
  state?: string;
  nonce?: string;
  codeVerifier?: string;
  browserId?: string;
};

function cookieValue(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

function registrationDraftToken(state: string, secret: string): string {
  return createHmac('sha256', secret).update(`registration:${state}`).digest('base64url');
}

async function exchangeAuthorizationCode(input: {
  tokenEndpoint: string;
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<string> {
  const basic = Buffer.from(
    `${encodeURIComponent(input.clientId)}:${encodeURIComponent(input.clientSecret)}`,
  ).toString('base64');
  const response = await fetch(input.tokenEndpoint, {
    method: 'POST',
    headers: {
      authorization: `Basic ${basic}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: input.code,
      redirect_uri: input.redirectUri,
      code_verifier: input.codeVerifier,
    }),
  });
  if (!response.ok) throw new Error('TOKEN_EXCHANGE_FAILED');
  const body = (await response.json()) as { id_token?: unknown };
  if (typeof body.id_token !== 'string' || body.id_token.length === 0) {
    throw new GoogleTokenValidationError('ID_TOKEN_MISSING');
  }
  return body.id_token;
}

export function assertTemporaryCallbackAllowed(nodeEnv: string): void {
  if (nodeEnv === 'production') {
    throw notFound('Callback Google belum tersedia di produksi.');
  }
}

async function rejectWith(reason: string, tenantSlug: string | null | undefined, browser: FastifyReply | null) {
  await prismaAdmin.authEvent.create({
    data: {
      eventType: 'GOOGLE_CALLBACK',
      outcome: 'FAILURE',
      tenantSlug: tenantSlug ?? null,
      metadata: { reason },
    },
  });
  if (browser) return redirectToAuthError(browser, reason);
  throw unauthorized('Login Google gagal.');
}

type InvitationResult =
  | { error: string }
  | { code: string; tenantSlug: string };

async function recordInvitationFailure(reason: string, invitationHash: string | null) {
  if (!invitationHash) return;
  const invitation = await prismaAdmin.staffInvitation.findUnique({ where: { tokenHash: invitationHash } });
  if (!invitation) return;
  await writeStaffAudit(prismaAdmin, {
    tenantId: invitation.tenantId,
    staffId: invitation.staffId,
    actor: { id: null, name: 'Google' },
    action: 'GOOGLE_INVITATION_REJECTED',
    metadata: { reason },
  });
}

async function acceptInvitation(input: {
  invitationHash: string | null;
  claims: { sub: string; email: string; name?: unknown };
}): Promise<InvitationResult> {
  const email = input.claims.email.toLowerCase();
  if (!input.invitationHash) return { error: 'INVITATION_INVALID' };
  const now = new Date();
  const invitation = await prismaAdmin.staffInvitation.findUnique({
    where: { tokenHash: input.invitationHash },
  });
  if (!invitation || invitation.usedAt || invitation.revokedAt || invitation.expiresAt <= now) {
    return { error: 'INVITATION_INVALID' };
  }
  if (email !== invitation.email) return { error: 'INVITATION_EMAIL_MISMATCH' };
  const staff = await prismaAdmin.staff.findFirst({
    where: { id: invitation.staffId, tenantId: invitation.tenantId },
    include: { tenant: { select: { slug: true, status: true } } },
  });
  if (
    !staff ||
    !staff.isActive ||
    staff.role !== invitation.role ||
    (staff.role !== 'OWNER' && staff.role !== 'MANAGER') ||
    staff.tenant.status === 'SUSPENDED' ||
    staff.tenant.status === 'TERMINATED' ||
    (staff.email !== null && staff.email !== invitation.email)
  ) {
    return { error: 'INVITATION_STAFF_INVALID' };
  }
  const code = randomBytes(32).toString('base64url');
  try {
    return await prismaAdmin.$transaction(async (tx) => {
      const claimed = await tx.staffInvitation.updateMany({
        where: { id: invitation.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) throw new InvitationRace();
      const name = typeof input.claims.name === 'string' ? input.claims.name : email;
      const identity = await tx.googleIdentity.upsert({
        where: { googleSub: input.claims.sub },
        update: { email, emailVerified: true, name, lastLoginAt: now },
        create: { googleSub: input.claims.sub, email, emailVerified: true, name },
      });
      const identityId = identity.id;
      const sameTenantLink = await tx.staffGoogleIdentity.count({
        where: { identityId, tenantId: staff.tenantId },
      });
      if (sameTenantLink > 0) throw new InvitationRace('IDENTITY_ALREADY_LINKED');
      await tx.staffGoogleIdentity.create({
        data: { tenantId: staff.tenantId, staffId: staff.id, identityId },
      });
      await tx.staff.update({
        where: { id: staff.id },
        data: { email: invitation.email, emailVerifiedAt: now },
      });
      await tx.handoffCode.create({
        data: {
          codeHash: createHash('sha256').update(code).digest('hex'),
          identityId,
          staffId: staff.id,
          tenantId: staff.tenantId,
          tenantSlug: staff.tenant.slug,
          createdAt: now,
          expiresAt: new Date(now.getTime() + 60_000),
        },
      });
      await tx.authEvent.create({
        data: {
          eventType: 'GOOGLE_INVITATION',
          outcome: 'SUCCESS',
          identityId,
          staffId: staff.id,
          tenantSlug: staff.tenant.slug,
        },
      });
      await writeStaffAudit(tx, {
        tenantId: staff.tenantId,
        staffId: staff.id,
        actor: { id: null, name: 'Google' },
        action: 'GOOGLE_INVITATION_ACCEPTED',
        metadata: { identityId },
      });
      return { code, tenantSlug: staff.tenant.slug };
    });
  } catch (error) {
    if (error instanceof InvitationRace) return { error: error.reason };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return { error: 'STAFF_ALREADY_LINKED' };
    }
    throw error;
  }
}

class InvitationRace extends Error {
  constructor(readonly reason = 'INVITATION_INVALID') {
    super(reason);
  }
}

export async function googleCallbackRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/auth/google/callback',
    { bodyLimit: 16 * 1024, schema: { tags: ['Auth'], summary: 'Callback Google', querystring: callbackSchema } },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      reply.header('referrer-policy', 'no-referrer');
      const env = getEnv();
      assertTemporaryCallbackAllowed(env.NODE_ENV);
      const html = wantsHtml(request);
      const rejectCallback = (reason: string, tenantSlug?: string | null) =>
        rejectWith(reason, tenantSlug, html ? reply : null);
      const registrationResponse = (identityId: string, draftToken: string) => {
        if (!html) return success({ status: 'REGISTRATION', identityId, draftToken });
        reply.header(
          'set-cookie',
          serializeCentralCookie(REGISTRATION_DRAFT_COOKIE, draftToken, REGISTRATION_DRAFT_COOKIE_SECONDS, cookiesAreSecure()),
        );
        return reply.redirect('/daftar/usaha', 302);
      };
      const rawQuery = new URL(request.raw.url ?? request.url, 'http://localhost').searchParams;
      if (rawQuery.has('return_url') || rawQuery.has('redirect_uri')) {
        return rejectCallback('REDIRECT_INPUT_REJECTED');
      }
      if (request.query.error) {
        return rejectCallback(request.query.error === 'access_denied' ? 'LOGIN_CANCELLED' : 'PROVIDER_ERROR');
      }
      const queryState = request.query.state;
      const queryCode = request.query.code;
      if (!queryState || !queryCode) return rejectCallback('CALLBACK_INVALID');

      const cookie = cookieValue(request.headers.cookie, 'google_oauth');
      if (!cookie) return rejectCallback('BROWSER_SESSION_MISSING');
      let session: OAuthBrowserSession;
      try {
        const verified = await jwtVerify(cookie, new TextEncoder().encode(env.JWT_SECRET), {
          algorithms: ['HS256'],
        });
        session = verified.payload as OAuthBrowserSession;
      } catch {
        return rejectCallback('BROWSER_SESSION_INVALID');
      }
      if (session.state !== queryState || !session.nonce || !session.codeVerifier || !session.browserId) {
        return rejectCallback('STATE_INVALID');
      }
      const browserHash = createHash('sha256').update(session.browserId).digest('hex');
      const stateHash = hashOAuthState(queryState);
      const replayedDraft = await prismaAdmin.registrationDraft.findUnique({ where: { stateHash } });
      if (replayedDraft) {
        const previous = await prismaAdmin.oAuthTransaction.findUnique({ where: { stateHash } });
        const replayIdentityId = (replayedDraft.data as { identityId?: string } | null)?.identityId;
        if (
          previous?.mode === 'REGISTER' &&
          previous.usedAt &&
          previous.browserHash === browserHash &&
          replayIdentityId
        ) {
          return registrationResponse(replayIdentityId, registrationDraftToken(queryState, env.JWT_SECRET));
        }
      }
      const transaction = await consumeOAuthTransaction(queryState);
      if (!transaction) return rejectCallback('STATE_CONSUMED_OR_EXPIRED');
      if (!transaction.browserHash || transaction.browserHash !== browserHash) {
        return rejectCallback('BROWSER_BINDING_INVALID', transaction.tenantSlug);
      }

      let claims;
      try {
        const issuer = new URL(env.GOOGLE_ISSUER);
        const config = await discovery(
          issuer,
          env.GOOGLE_CLIENT_ID,
          undefined,
          ClientSecretBasic(env.GOOGLE_CLIENT_SECRET),
          { execute: issuer.protocol === 'http:' ? [allowInsecureRequests] : [] },
        );
        const tokenEndpoint = config.serverMetadata().token_endpoint;
        const jwksUri = config.serverMetadata().jwks_uri;
        if (!tokenEndpoint || !jwksUri) return rejectCallback('ID_TOKEN_MISSING', transaction.tenantSlug);
        const idToken = await exchangeAuthorizationCode({
          tokenEndpoint,
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          code: queryCode,
          redirectUri: env.GOOGLE_REDIRECT_URI,
          codeVerifier: session.codeVerifier,
        });
        claims = await validateGoogleIdToken({
          idToken,
          jwksUri,
          issuer: config.serverMetadata().issuer,
          clientId: env.GOOGLE_CLIENT_ID,
          nonce: transaction.nonce,
        });
      } catch (error) {
        if (error instanceof GoogleTokenValidationError) {
          return rejectCallback(error.reason, transaction.tenantSlug);
        }
        return rejectCallback('TOKEN_EXCHANGE_FAILED', transaction.tenantSlug);
      }

      if (transaction.mode === 'INVITE') {
        const result = await acceptInvitation({
          invitationHash: transaction.invitationHash,
          claims,
        });
        if ('error' in result) {
          await recordInvitationFailure(result.error, transaction.invitationHash);
          return rejectCallback(result.error, transaction.tenantSlug);
        }
        const handoffUrl = buildTenantHandoffUrl({
          slug: result.tenantSlug,
          baseDomain: env.domain.baseDomain,
          centralUrl: env.AUTH_CENTRAL_URL,
          code: result.code,
        });
        return reply.redirect(handoffUrl.toString(), 302);
      }

      const identity = await prismaAdmin.googleIdentity.upsert({
        where: { googleSub: claims.sub },
        update: {
          email: claims.email.toLowerCase(),
          emailVerified: true,
          name: typeof claims.name === 'string' ? claims.name : claims.email,
          lastLoginAt: new Date(),
        },
        create: {
          googleSub: claims.sub,
          email: claims.email.toLowerCase(),
          emailVerified: true,
          name: typeof claims.name === 'string' ? claims.name : claims.email,
        },
      });

      const startRegistration = async () => {
        const existingDraft = await prismaAdmin.registrationDraft.findUnique({ where: { stateHash } });
        if (existingDraft) {
          return registrationResponse(identity.id, registrationDraftToken(queryState, env.JWT_SECRET));
        }
        const draftToken = registrationDraftToken(queryState, env.JWT_SECRET);
        const issuedAt = new Date();
        await prismaAdmin.registrationDraft.create({
          data: {
            tokenHash: createHash('sha256').update(draftToken).digest('hex'),
            stateHash,
            email: identity.email,
            googleSub: identity.googleSub,
            data: { identityId: identity.id },
            createdAt: issuedAt,
            expiresAt: new Date(issuedAt.getTime() + 24 * 60 * 60_000),
          },
        });
        await prismaAdmin.authEvent.create({
          data: { eventType: 'GOOGLE_CALLBACK', outcome: 'SUCCESS', identityId: identity.id },
        });
        return registrationResponse(identity.id, draftToken);
      };
      if (transaction.mode === 'REGISTER') return startRegistration();

      const eligible = await loadEligibleTenants(identity.id);
      const linked = eligible.length > 0 || (await prismaAdmin.staffGoogleIdentity.count({ where: { identityId: identity.id } })) > 0;
      if (!linked) {
        // Belum terdaftar: dengan pendaftaran mandiri, navigasi browser diarahkan ke formulir usaha.
        if (html && env.SELF_SIGNUP_ENABLED && !transaction.tenantSlug) return startRegistration();
        await prismaAdmin.authEvent.create({
          data: {
            eventType: 'GOOGLE_CALLBACK',
            outcome: 'FAILURE',
            identityId: identity.id,
            metadata: { reason: 'IDENTITY_UNLINKED' },
          },
        });
        if (html) return redirectToAuthError(reply, 'IDENTITY_UNLINKED');
        return success({ status: 'UNLINKED', identityId: identity.id });
      }
      if (eligible.length === 0) return rejectCallback('ROLE_OR_TENANT_DENIED');
      const tenants = new Map(eligible.map((tenant) => [tenant.slug, tenant]));
      if (transaction.tenantSlug && !tenants.has(transaction.tenantSlug)) {
        return rejectCallback('TENANT_SELECTION_INVALID', transaction.tenantSlug);
      }
      if (html && !transaction.tenantSlug) {
        await prismaAdmin.authEvent.create({
          data: { eventType: 'GOOGLE_CALLBACK', outcome: 'SUCCESS', identityId: identity.id },
        });
        reply.header(
          'set-cookie',
          serializeCentralCookie(
            TENANT_PICKER_COOKIE,
            await signTenantPicker(identity.id, env.JWT_SECRET),
            TENANT_PICKER_TTL_SECONDS,
            cookiesAreSecure(),
          ),
        );
        return reply.redirect('/pilih-tenant', 302);
      }
      if (tenants.size > 1 && !transaction.tenantSlug) {
        return success({
          status: 'TENANTS',
          identityId: identity.id,
          tenants: eligible.map(({ slug, name }) => ({ slug, name })),
        });
      }
      const slug = transaction.tenantSlug ?? [...tenants.keys()][0]!;
      const selected = tenants.get(slug)!;
      const code = randomBytes(32).toString('base64url');
      const issuedAt = new Date();
      await prismaAdmin.handoffCode.create({
        data: {
          codeHash: createHash('sha256').update(code).digest('hex'),
          identityId: identity.id,
          staffId: selected.staffId,
          tenantId: selected.tenantId,
          tenantSlug: slug,
          createdAt: issuedAt,
          expiresAt: new Date(issuedAt.getTime() + 60_000),
        },
      });
      await prismaAdmin.authEvent.create({
        data: {
          eventType: 'GOOGLE_CALLBACK',
          outcome: 'SUCCESS',
          identityId: identity.id,
          staffId: selected.staffId,
          tenantSlug: slug,
        },
      });
      const handoffUrl = buildTenantHandoffUrl({
        slug,
        baseDomain: env.domain.baseDomain,
        centralUrl: env.AUTH_CENTRAL_URL,
        code,
      });
      return reply.redirect(handoffUrl.toString(), 302);
    },
  );
}
