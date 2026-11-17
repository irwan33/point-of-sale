import { createHash } from 'node:crypto';

import { createRandomToken } from '@pos/shared';

import { prismaAdmin as prisma } from './prisma';

export type RefreshTokenKind = 'ADMIN' | 'STAFF';

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createRefreshTokenValue(): string {
  return createRandomToken(32);
}

export function refreshTokenExpiry(days: number): Date {
  return new Date(Date.now() + days * 86_400_000);
}

export async function storeRefreshToken(input: {
  type: RefreshTokenKind;
  userId: string;
  days: number;
  userAgent?: string;
  ip?: string;
}): Promise<{ token: string; tokenHash: string; expiresAt: Date }> {
  const token = createRefreshTokenValue();
  const tokenHash = hashRefreshToken(token);
  const expiresAt = refreshTokenExpiry(input.days);

  await prisma.refreshToken.create({
    data: {
      type: input.type,
      userId: input.userId,
      tokenHash,
      expiresAt,
      userAgent: input.userAgent?.slice(0, 300) ?? null,
      ip: input.ip?.slice(0, 64) ?? null,
    },
  });

  return { token, tokenHash, expiresAt };
}

export async function findValidRefreshToken(
  token: string,
  type: RefreshTokenKind,
): Promise<{
  id: string;
  userId: string;
  expiresAt: Date;
} | null> {
  const tokenHash = hashRefreshToken(token);
  const row = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, type: true, revokedAt: true, expiresAt: true },
  });

  if (!row || row.type !== type || row.revokedAt || row.expiresAt.getTime() <= Date.now()) {
    return null;
  }

  return { id: row.id, userId: row.userId, expiresAt: row.expiresAt };
}

export async function revokeRefreshTokenById(id: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeRefreshTokenByValue(
  token: string,
  type: RefreshTokenKind,
): Promise<void> {
  const tokenHash = hashRefreshToken(token);
  await prisma.refreshToken.updateMany({
    where: { tokenHash, type, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function rotateRefreshToken(input: {
  oldId: string;
  oldToken: string;
  type: RefreshTokenKind;
  userId: string;
  days: number;
  userAgent?: string;
  ip?: string;
}): Promise<{ token: string; tokenHash: string; expiresAt: Date }> {
  const next = await storeRefreshToken({
    type: input.type,
    userId: input.userId,
    days: input.days,
    userAgent: input.userAgent,
    ip: input.ip,
  });

  await prisma.refreshToken.update({
    where: { id: input.oldId },
    data: {
      revokedAt: new Date(),
      replacedByTokenHash: next.tokenHash,
    },
  });

  return next;
}
