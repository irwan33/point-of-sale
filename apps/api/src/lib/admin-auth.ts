import type { AdminRole } from '@pos/shared';
import { SignJWT, jwtVerify } from 'jose';

import { getEnv } from '../env';
import type { AdminJwtPayload } from '../types';

function secretKey(): Uint8Array {
  return new TextEncoder().encode(getEnv().ADMIN_JWT_SECRET);
}

export async function signAdminAccessToken(input: {
  adminId: string;
  role: AdminRole;
}): Promise<string> {
  return new SignJWT({
    role: input.role,
    type: 'admin',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(input.adminId)
    .setAudience('admin')
    .setIssuedAt()
    .setExpirationTime(getEnv().ADMIN_JWT_EXPIRES_IN)
    .sign(secretKey());
}

export async function verifyAdminAccessToken(token: string): Promise<AdminJwtPayload> {
  const result = await jwtVerify(token, secretKey(), {
    audience: 'admin',
  });
  const payload = result.payload;

  if (
    typeof payload.sub !== 'string' ||
    payload.type !== 'admin' ||
    (payload.role !== 'ADMIN' && payload.role !== 'FINANCE' && payload.role !== 'SUPPORT')
  ) {
    throw new Error('Token admin tidak valid.');
  }

  return {
    sub: payload.sub,
    role: payload.role,
    type: 'admin',
  };
}
