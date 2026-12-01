import { randomBytes } from 'node:crypto';

import { z } from 'zod';
import { SignJWT } from 'jose';
import {
  allowInsecureRequests,
  buildAuthorizationUrl,
  calculatePKCECodeChallenge,
  ClientSecretBasic,
  discovery,
  randomPKCECodeVerifier,
} from 'openid-client';

import { getEnv, isGoogleLoginEnabled } from '../../env';
import { hasForeignOrigin, redirectToAuthError, wantsHtml } from '../../lib/browser-auth';
import { badRequest, forbidden, notFound, rateLimited } from '../../lib/errors';
import { success } from '../../lib/http';
import { prismaAdmin } from '../../lib/prisma';
import { createOAuthNonce, createOAuthState, storeOAuthTransaction } from '../../lib/oauth-transactions';
import { serializeOAuthCookie } from '../../lib/oauth-cookie';
import type { AppInstance } from '../../types';
import { hashInvitationToken } from './google-invitations';

const startAttempts = new Map<string, { count: number; resetAt: number }>();

function assertStartRateLimit(ip: string): void {
  const now = Date.now();
  const current = startAttempts.get(ip);
  if (!current || current.resetAt <= now) {
    startAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    return;
  }
  if (current.count >= 20) throw rateLimited('Terlalu banyak permintaan. Coba lagi nanti.');
  current.count += 1;
  startAttempts.set(ip, current);
}

const startQuerySchema = z
  .object({
    mode: z.enum(['LOGIN', 'REGISTER', 'INVITE']).default('LOGIN'),
    tenant: z.string().trim().max(63).regex(/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/).optional(),
    invitation: z.string().trim().min(20).max(128).regex(/^[A-Za-z0-9_-]+$/).optional(),
  })
  .refine((query) => (query.mode === 'INVITE') === Boolean(query.invitation), {
    message: 'Undangan tidak valid.',
  });

export async function googleAuthRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/auth/google/start',
    {
      bodyLimit: 16 * 1024,
      schema: { tags: ['Auth'], summary: 'Mulai login Google', querystring: startQuerySchema },

    },
    async (request, reply) => {
      const env = getEnv();
      if (!isGoogleLoginEnabled(env)) throw notFound('Login Google tidak tersedia.');
      if (hasForeignOrigin(request, env.AUTH_CENTRAL_URL)) throw forbidden();
      if (request.query.mode === 'REGISTER' && !env.SELF_SIGNUP_ENABLED) {
        throw notFound('Pendaftaran mandiri tidak tersedia.');
      }
      try {
        assertStartRateLimit(request.ip);
      } catch (error) {
        if (wantsHtml(request)) return redirectToAuthError(reply, 'RATE_LIMITED');
        throw error;
      }
      if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
        throw badRequest('Login Google belum dikonfigurasi.');
      }
      const issuer = new URL(env.GOOGLE_ISSUER);
      const config = await discovery(
        issuer,
        env.GOOGLE_CLIENT_ID,
        undefined,
        ClientSecretBasic(env.GOOGLE_CLIENT_SECRET),
        { execute: issuer.protocol === 'http:' ? [allowInsecureRequests] : [] },
      );
      const state = createOAuthState();
      const nonce = createOAuthNonce();
      const browserId = randomBytes(32).toString('base64url');
      const codeVerifier = randomPKCECodeVerifier();
      const codeChallenge = await calculatePKCECodeChallenge(codeVerifier);
      const authorization = buildAuthorizationUrl(config, {
        redirect_uri: env.GOOGLE_REDIRECT_URI,
        scope: 'openid email profile',
        state,
        nonce,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      });
      await storeOAuthTransaction({
        state,
        nonce,
        mode: request.query.mode,
        tenantSlug: request.query.tenant ?? null,
        browserId,
        invitationHash: request.query.invitation ? hashInvitationToken(request.query.invitation) : null,
      });
      await prismaAdmin.authEvent.create({
        data: {
          eventType: 'GOOGLE_OAUTH_START',
          outcome: 'SUCCESS',
          tenantSlug: request.query.tenant ?? null,
          metadata: { mode: request.query.mode },
        },
      });
      const cookie = await new SignJWT({ state, nonce, codeVerifier, browserId })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime('10m')
        .sign(new TextEncoder().encode(env.JWT_SECRET));
      reply.header('set-cookie', serializeOAuthCookie(cookie, env.NODE_ENV === 'production'));
      reply.header('referrer-policy', 'no-referrer');
      return reply.redirect(authorization.toString());
    },
  );

  app.get('/auth/google/health', { bodyLimit: 16 * 1024 }, async () => success({ ready: true }));
}
