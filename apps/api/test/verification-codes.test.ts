import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import { fakeOutbox } from '../src/lib/email';
import { prismaAdmin } from '../src/lib/prisma';
import { issueCode, verifyCode } from '../src/lib/verification-codes';

const PREFIX = 'vc-svc-';
const codeFromOutbox = (to: string) => fakeOutbox().filter((m) => m.to === to).at(-1)!.text.match(/\b(\d{6})\b/)![1]!;

describe('layanan kode verifikasi', () => {
  afterAll(async () => {
    await prismaAdmin.verificationCode.deleteMany({ where: { email: { startsWith: PREFIX } } });
  });

  it('mengirim kode 6 digit tanpa tautan, menyimpan hanya HMAC, dan menerima kode benar sekali', async () => {
    const email = `${PREFIX}${randomUUID().slice(0, 8)}@Example.com `;
    const normalized = email.trim().toLowerCase();
    const { challenge } = await issueCode({ email, purpose: 'LOGIN', ip: '10.50.0.1' });
    const message = fakeOutbox().at(-1)!;
    expect(message.to).toBe(normalized);
    expect(message.text).toContain('Jangan bagikan kode ini');
    expect(message.text).toContain('10 menit');
    expect(message.text).not.toMatch(/https?:\/\//);
    const code = codeFromOutbox(normalized);
    const row = await prismaAdmin.verificationCode.findFirstOrThrow({ where: { email: normalized } });
    expect(row.codeHmac).not.toContain(code);
    expect(row.challengeHash).not.toBe(challenge);
    expect(await verifyCode({ email: normalized, purpose: 'LOGIN', challenge, code })).toBe(true);
    expect(await verifyCode({ email: normalized, purpose: 'LOGIN', challenge, code })).toBe(false);
  });
});
