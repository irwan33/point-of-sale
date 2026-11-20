import { z } from 'zod';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import {
  allowInsecureRequests,
  authorizationCodeGrant,
  ClientSecretBasic,
  discovery,
} from 'openid-client';

import { getEnv } from '../../env';
import { badRequest, notFound, unauthorized } from '../../lib/errors';
import { success } from '../../lib/http';
import { consumeOAuthTransaction } from '../../lib/oauth-transactions';
import type { AppInstance } from '../../types';

const callbackSchema = z.object({
  code: z.string().trim().min(1).max(4096),
  state: z.string().trim().min(1).max(256),
});

function cookieValue(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

export function assertTemporaryCallbackAllowed(nodeEnv: string): void {
  if (nodeEnv === 'production') {
    throw notFound('Callback Google belum tersedia di produksi.');
  }
}

export async function googleCallbackRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/auth/google/callback',
    { bodyLimit: 16 * 1024, schema: { tags: ['Auth'], summary: 'Callback Google', querystring: callbackSchema } },
    async (request) => {
      const env = getEnv();
      assertTemporaryCallbackAllowed(env.NODE_ENV);
      const cookie = cookieValue(request.headers.cookie, 'google_oauth');
      if (!cookie) throw badRequest('Sesi OAuth tidak ditemukan.');
      let session: { state?: string; nonce?: string; codeVerifier?: string };
      try {
        const verified = await jwtVerify(cookie, new TextEncoder().encode(env.JWT_SECRET), {
          algorithms: ['HS256'],
        });
        session = verified.payload as typeof session;
      } catch {
        throw badRequest('Sesi OAuth tidak valid.');
      }
      if (session.state !== request.query.state || !session.nonce || !session.codeVerifier) {
        throw badRequest('State OAuth tidak cocok.');
      }
      const transaction = await consumeOAuthTransaction(request.query.state);
      if (!transaction) throw badRequest('State OAuth kedaluwarsa atau sudah dipakai.');
      const issuer = new URL(env.GOOGLE_ISSUER);
      const config = await discovery(
        issuer,
        env.GOOGLE_CLIENT_ID,
        undefined,
        ClientSecretBasic(env.GOOGLE_CLIENT_SECRET),
        { execute: issuer.protocol === 'http:' ? [allowInsecureRequests] : [] },
      );
      const currentUrl = new URL(env.GOOGLE_REDIRECT_URI);
      currentUrl.searchParams.set('code', request.query.code);
      currentUrl.searchParams.set('state', request.query.state);
      let claims: Record<string, unknown>;
      try {
        const tokens = await authorizationCodeGrant(config, currentUrl, {
          pkceCodeVerifier: session.codeVerifier,
          expectedState: request.query.state,
          expectedNonce: transaction.nonce,
        });
        const idToken = tokens.id_token;
        const jwksUri = config.serverMetadata().jwks_uri;
        if (!idToken || !jwksUri) throw new Error('ID token tidak ada.');
        const verified = await jwtVerify(idToken, createRemoteJWKSet(new URL(jwksUri)), {
          issuer: config.serverMetadata().issuer,
          audience: env.GOOGLE_CLIENT_ID,
          algorithms: ['RS256'],
          clockTolerance: 60,
        });
        claims = verified.payload as Record<string, unknown>;
      } catch {
        throw unauthorized('Login Google gagal.');
      }
      if (typeof claims.sub !== 'string' || claims.sub.length === 0) {
        throw unauthorized('Identitas Google tidak valid.');
      }
      if (typeof claims.email !== 'string' || claims.email.length === 0) {
        throw unauthorized('Email Google tidak valid.');
      }
      if (claims.email_verified !== true) {
        throw unauthorized('Email Google belum terverifikasi.');
      }
      if (Array.isArray(claims.aud) && claims.azp !== env.GOOGLE_CLIENT_ID) {
        throw unauthorized('Audience Google tidak cocok.');
      }
      if (typeof claims.iat !== 'number' || claims.iat > Math.floor(Date.now() / 1000) + 60) {
        throw unauthorized('Waktu token Google tidak valid.');
      }
      return success({ validated: true, sub: claims.sub });
    },
  );
}
