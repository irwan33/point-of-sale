import { createLocalJWKSet, compactVerify, decodeProtectedHeader } from 'jose';

export class GoogleTokenValidationError extends Error {
  constructor(readonly reason: string) {
    super('Validasi token Google gagal.');
    this.name = 'GoogleTokenValidationError';
  }
}

export interface ValidGoogleClaims extends Record<string, unknown> {
  sub: string;
  email: string;
  name?: string;
}

export async function validateGoogleIdToken(input: {
  idToken: string;
  jwksUri: string;
  issuer: string;
  clientId: string;
  nonce: string;
  now?: Date;
}): Promise<ValidGoogleClaims> {
  let header: ReturnType<typeof decodeProtectedHeader>;
  try {
    header = decodeProtectedHeader(input.idToken);
  } catch {
    throw new GoogleTokenValidationError('ALG_INVALID');
  }
  if (header.alg !== 'RS256' || !header.kid) {
    throw new GoogleTokenValidationError('ALG_INVALID');
  }

  const jwksResponse = await fetch(input.jwksUri);
  if (!jwksResponse.ok) throw new GoogleTokenValidationError('JWKS_UNAVAILABLE');
  const jwks = (await jwksResponse.json()) as { keys?: Array<{ kid?: string }> };
  if (!Array.isArray(jwks.keys) || !jwks.keys.some((key) => key.kid === header.kid)) {
    throw new GoogleTokenValidationError('KID_UNKNOWN');
  }

  let verified: { payload: Uint8Array };
  try {
    verified = await compactVerify(input.idToken, createLocalJWKSet(jwks as never));
  } catch {
    throw new GoogleTokenValidationError('SIGNATURE_INVALID');
  }

  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(new TextDecoder().decode(verified.payload)) as Record<string, unknown>;
  } catch {
    throw new GoogleTokenValidationError('CLAIMS_INVALID');
  }

  if (claims.iss !== input.issuer) throw new GoogleTokenValidationError('ISS_INVALID');
  const audiences = typeof claims.aud === 'string' ? [claims.aud] : claims.aud;
  if (!Array.isArray(audiences) || !audiences.includes(input.clientId)) {
    throw new GoogleTokenValidationError('AUD_INVALID');
  }
  const nowSeconds = Math.floor((input.now ?? new Date()).getTime() / 1000);
  if (typeof claims.exp !== 'number' || claims.exp < nowSeconds - 60) {
    throw new GoogleTokenValidationError('EXP_INVALID');
  }
  if (claims.nonce !== input.nonce) throw new GoogleTokenValidationError('NONCE_INVALID');
  if (claims.email_verified !== true) {
    throw new GoogleTokenValidationError('EMAIL_VERIFIED_INVALID');
  }
  if (Array.isArray(claims.aud) && claims.azp !== input.clientId) {
    throw new GoogleTokenValidationError('AZP_INVALID');
  }
  if (typeof claims.iat !== 'number') throw new GoogleTokenValidationError('IAT_INVALID');
  if (claims.iat > nowSeconds + 60) throw new GoogleTokenValidationError('CLOCK_SKEW_INVALID');
  if (typeof claims.sub !== 'string' || claims.sub.length === 0) {
    throw new GoogleTokenValidationError('SUB_INVALID');
  }
  if (typeof claims.email !== 'string' || claims.email.length === 0) {
    throw new GoogleTokenValidationError('EMAIL_INVALID');
  }

  return claims as ValidGoogleClaims;
}

