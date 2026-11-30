import { createHash, randomBytes } from 'node:crypto';

import { prismaAdmin } from './prisma';

export function hashOAuthState(state: string): string {
  return createHash('sha256').update(state).digest('hex');
}

export function createOAuthState(): string {
  return randomBytes(32).toString('base64url');
}

export function createOAuthNonce(): string {
  return randomBytes(32).toString('base64url');
}

export async function storeOAuthTransaction(input: {
  state: string;
  nonce: string;
  mode: 'LOGIN' | 'REGISTER' | 'LINK' | 'INVITE';
  tenantSlug?: string | null;
  browserId?: string;
  invitationHash?: string | null;
}): Promise<void> {
  await prismaAdmin.oAuthTransaction.create({
    data: {
      stateHash: hashOAuthState(input.state),
      nonce: input.nonce,
      mode: input.mode,
      tenantSlug: input.tenantSlug ?? null,
      browserHash: input.browserId ? hashOAuthState(input.browserId) : null,
      invitationHash: input.invitationHash ?? null,
      expiresAt: new Date(Date.now() + 10 * 60_000),
    },
  });
}

export async function consumeOAuthTransaction(state: string) {
  const stateHash = hashOAuthState(state);
  const now = new Date();
  const updated = await prismaAdmin.oAuthTransaction.updateMany({
    where: { stateHash, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (updated.count !== 1) return null;
  return prismaAdmin.oAuthTransaction.findUnique({ where: { stateHash } });
}
