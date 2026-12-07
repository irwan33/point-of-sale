import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

import { getEnv } from '../env';
import { createEmailSender } from './email';
import { rateLimited } from './errors';
import { prismaAdmin } from './prisma';

export type CodePurpose = 'REGISTER' | 'LOGIN' | 'RESET' | 'VERIFY_EMAIL';

export const CODE_TTL_MS = 10 * 60_000;
export const CODE_MAX_ATTEMPTS = 5;
export const RESEND_COOLDOWN_MS = 60_000;
export const CODES_PER_HOUR_PER_EMAIL = 5;
export const CODES_PER_HOUR_PER_IP = 20;
export const CHALLENGE_COOKIE = 'auth_challenge';
export const CHALLENGE_COOKIE_SECONDS = 15 * 60;

const HOUR_MS = 60 * 60_000;

const SUBJECTS: Record<CodePurpose, string> = {
  REGISTER: 'Kode verifikasi pendaftaran UbyKasir',
  LOGIN: 'Kode masuk UbyKasir',
  RESET: 'Kode atur password UbyKasir',
  VERIFY_EMAIL: 'Kode verifikasi email UbyKasir',
};

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashChallenge(challenge: string): string {
  return createHash('sha256').update(challenge).digest('hex');
}

function hmacKey(): string {
  const env = getEnv();
  // Di luar produksi tanpa kunci khusus: turunan JWT_SECRET (produksi wajib VERIFICATION_CODE_KEY, lihat env.ts).
  return env.VERIFICATION_CODE_KEY || createHash('sha256').update(`verification-code:${env.JWT_SECRET}`).digest('hex');
}

function codeHmac(code: string): Buffer {
  return createHmac('sha256', hmacKey()).update(code).digest();
}

function codeText(code: string): string {
  return [
    `Kode verifikasi Anda: ${code}`,
    '',
    `Kode berlaku ${CODE_TTL_MS / 60_000} menit dan hanya bisa dipakai sekali.`,
    'Jangan bagikan kode ini kepada siapa pun, termasuk staf UbyKasir.',
    'Abaikan email ini bila Anda tidak memintanya.',
  ].join('\n');
}

/**
 * Menerbitkan kode baru untuk email + tujuan dengan challenge baru (cookie HttpOnly), membatalkan kode lama.
 * Batas: jeda 60 detik per email+tujuan, 5 per jam per email, 20 per jam per IP; semuanya dihitung dari tabel.
 * `notice` mengganti isi email (mis. "email sudah terdaftar") tanpa kode; baris tetap dibuat agar respons dan batas sama.
 */
export async function issueCode(input: {
  email: string;
  purpose: CodePurpose;
  ip: string;
  send?: boolean;
  notice?: { subject: string; text: string };
}): Promise<{ challenge: string }> {
  const email = normalizeEmail(input.email);
  const now = new Date();
  const hourAgo = new Date(now.getTime() - HOUR_MS);
  const [latest, perEmail, perIp] = await Promise.all([
    prismaAdmin.verificationCode.findFirst({
      where: { email, purpose: input.purpose },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    }),
    prismaAdmin.verificationCode.count({ where: { email, createdAt: { gt: hourAgo } } }),
    prismaAdmin.verificationCode.count({ where: { ip: input.ip, createdAt: { gt: hourAgo } } }),
  ]);
  if (latest && now.getTime() - latest.createdAt.getTime() < RESEND_COOLDOWN_MS) {
    const wait = Math.ceil((RESEND_COOLDOWN_MS - (now.getTime() - latest.createdAt.getTime())) / 1000);
    throw rateLimited(`Tunggu ${wait} detik sebelum meminta kode baru.`);
  }
  if (perEmail >= CODES_PER_HOUR_PER_EMAIL || perIp >= CODES_PER_HOUR_PER_IP) {
    throw rateLimited('Terlalu banyak permintaan kode. Coba lagi dalam satu jam.');
  }

  const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
  const challenge = randomBytes(32).toString('base64url');
  await prismaAdmin.$transaction([
    prismaAdmin.verificationCode.updateMany({
      where: { email, purpose: input.purpose, usedAt: null },
      data: { usedAt: now },
    }),
    prismaAdmin.verificationCode.create({
      data: {
        email,
        purpose: input.purpose,
        codeHmac: codeHmac(code).toString('hex'),
        challengeHash: hashChallenge(challenge),
        ip: input.ip.slice(0, 64),
        createdAt: now,
        expiresAt: new Date(now.getTime() + CODE_TTL_MS),
      },
    }),
  ]);
  if (input.send !== false) {
    const message = input.notice ?? { subject: SUBJECTS[input.purpose], text: codeText(code) };
    await createEmailSender(getEnv()).send({ to: email, ...message });
  }
  return { challenge };
}

/** Email + tujuan dari challenge yang masih tercatat (untuk kirim ulang); null bila challenge tidak dikenal. */
export async function challengeOwner(challenge: string | null) {
  if (!challenge) return null;
  return prismaAdmin.verificationCode.findUnique({
    where: { challengeHash: hashChallenge(challenge) },
    select: { email: true, purpose: true },
  });
}

/**
 * Memeriksa kode: challenge harus cocok, tujuan dan email sama, belum kedaluwarsa, belum dipakai, percobaan < 5.
 * Perbandingan HMAC waktu-konstan; salah menambah percobaan; benar dipakai sekali (klaim atomik).
 */
export async function verifyCode(input: {
  email: string;
  purpose: CodePurpose;
  challenge: string | null;
  code: string;
}): Promise<boolean> {
  if (!input.challenge || !/^\d{6}$/.test(input.code)) return false;
  const row = await prismaAdmin.verificationCode.findUnique({
    where: { challengeHash: hashChallenge(input.challenge) },
  });
  const now = new Date();
  if (!row || row.usedAt) return false;
  if (row.purpose !== input.purpose) return false;
  if (row.email !== normalizeEmail(input.email)) return false;
  if (row.expiresAt <= now) return false;
  if (row.attempts >= CODE_MAX_ATTEMPTS) return false;
  // Kode baru untuk email + tujuan yang sama membatalkan kode ini (selain penandaan used_at saat terbit).
  const newer = await prismaAdmin.verificationCode.count({
    where: { email: row.email, purpose: row.purpose, createdAt: { gt: row.createdAt } },
  });
  if (newer > 0) return false;
  if (!timingSafeEqual(codeHmac(input.code), Buffer.from(row.codeHmac, 'hex'))) {
    await prismaAdmin.verificationCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
    return false;
  }
  const claimed = await prismaAdmin.verificationCode.updateMany({
    where: { id: row.id, usedAt: null, attempts: { lt: CODE_MAX_ATTEMPTS } },
    data: { usedAt: now },
  });
  return claimed.count === 1;
}
