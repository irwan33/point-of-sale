import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import { cleanupAuthData } from '../src/lib/auth-cleanup';
import { prismaAdmin } from '../src/lib/prisma';

describe('pembersihan data autentikasi', () => {
  afterAll(async () => {
    await prismaAdmin.oAuthTransaction.deleteMany({ where: { nonce: 'cleanup-test' } });
    await prismaAdmin.authEvent.deleteMany({ where: { eventType: 'CLEANUP_TEST' } });
    await prismaAdmin.registrationDraft.deleteMany({ where: { email: 'cleanup@example.test' } });
  });

  it('menghapus transaksi, audit, dan draf yang kedaluwarsa saja', async () => {
    const now = new Date();
    await prismaAdmin.oAuthTransaction.createMany({
      data: [
        { stateHash: randomUUID().replaceAll('-', ''), nonce: 'cleanup-test', mode: 'LOGIN', expiresAt: new Date(now.getTime() - 60_000) },
        { stateHash: randomUUID().replaceAll('-', ''), nonce: 'cleanup-test', mode: 'LOGIN', expiresAt: new Date(now.getTime() + 60_000) },
      ],
    });
    await prismaAdmin.authEvent.createMany({
      data: [
        { eventType: 'CLEANUP_TEST', outcome: 'SUCCESS', createdAt: new Date(now.getTime() - 181 * 86_400_000) },
        { eventType: 'CLEANUP_TEST', outcome: 'SUCCESS', createdAt: now },
      ],
    });
    await prismaAdmin.registrationDraft.createMany({
      data: [
        { tokenHash: randomUUID().replaceAll('-', ''), email: 'cleanup@example.test', expiresAt: new Date(now.getTime() - 60_000) },
        { tokenHash: randomUUID().replaceAll('-', ''), email: 'cleanup@example.test', expiresAt: new Date(now.getTime() + 60_000) },
      ],
    });

    const result = await cleanupAuthData(now);
    expect(result.oauthTransactions).toBeGreaterThanOrEqual(1);
    expect(result.authEvents).toBeGreaterThanOrEqual(1);
    expect(result.registrationDrafts).toBeGreaterThanOrEqual(1);
    expect(await prismaAdmin.oAuthTransaction.count({ where: { nonce: 'cleanup-test', expiresAt: { gt: now } } })).toBe(1);
    expect(await prismaAdmin.authEvent.count({ where: { eventType: 'CLEANUP_TEST' } })).toBe(1);
    expect(await prismaAdmin.registrationDraft.count({ where: { email: 'cleanup@example.test' } })).toBe(1);
  });
});
