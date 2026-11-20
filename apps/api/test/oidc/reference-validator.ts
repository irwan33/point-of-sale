import { createLocalJWKSet, jwtVerify } from 'jose';

export const CLOCK_SKEW_SECONDS = 60;

export type ReferenceValidationOptions = {
  jwks: { keys: Record<string, unknown>[] };
  issuer: string;
  audience: string;
  nonce: string;
};

export async function validateReferenceToken(
  token: string,
  options: ReferenceValidationOptions,
): Promise<Record<string, unknown>> {
  const keySet = createLocalJWKSet(options.jwks);
  const { payload } = await jwtVerify(token, keySet, {
    issuer: options.issuer,
    audience: options.audience,
    algorithms: ['RS256'],
    clockTolerance: 0,
  });
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
    throw new Error('sub wajib ada.');
  }
  if (typeof payload.email !== 'string' || payload.email.length === 0) {
    throw new Error('email wajib ada.');
  }
  if (Array.isArray(payload.aud) && payload.azp !== options.audience) {
    throw new Error('azp harus cocok dengan audience.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > Math.floor(Date.now() / 1000) + CLOCK_SKEW_SECONDS) {
    throw new Error('iat di masa depan atau selisih jam terlalu besar.');
  }
  if (payload.nonce !== options.nonce) {
    throw new Error('nonce tidak cocok.');
  }
  if (payload.email_verified !== true) {
    throw new Error('email_verified harus true.');
  }
  return payload;
}
