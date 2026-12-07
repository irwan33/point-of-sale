import { hash, verify } from '@node-rs/argon2';
import bcrypt from 'bcryptjs';

import { COMMON_PASSWORDS_TEXT } from './common-passwords.data';
import { badRequest } from './errors';

// Parameter argon2id minimum OWASP Password Storage Cheat Sheet: m=19 MiB, t=2, p=1.
const ARGON2_OPTIONS = { algorithm: 2 /* Algorithm.Argon2id (const enum ambient) */, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;
export const PASSWORD_LOCK_THRESHOLD = 5;

const COMMON_PASSWORDS = new Set(COMMON_PASSWORDS_TEXT.split('\n'));
// Hash tetap untuk identitas yang tidak ada: waktu respons sama dengan password salah (tidak membocorkan akun).
const DUMMY_HASH = hash('dummy-password-for-timing-0', ARGON2_OPTIONS);

export function isCommonPassword(password: string): boolean {
  return COMMON_PASSWORDS.has(password.toLowerCase());
}

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/** Hash bcrypt lama (sebelum argon2id) masih diterima; pemanggil menggantinya dengan argon2id setelah login berhasil. */
export function needsRehash(storedHash: string): boolean {
  return !storedHash.startsWith('$argon2id$');
}

export async function verifyPassword(password: string, storedHash: string | null): Promise<boolean> {
  if (storedHash?.startsWith('$2')) return bcrypt.compare(password, storedHash);
  const valid = await verify(storedHash ?? (await DUMMY_HASH), password).catch(() => false);
  return valid && storedHash !== null;
}

/** Kunci sementara setelah 5 kali gagal: 5, 10, 20, 40, lalu maksimal 60 menit. */
export function passwordLockMinutes(failedAttempts: number): number | null {
  if (failedAttempts < PASSWORD_LOCK_THRESHOLD) return null;
  return Math.min(60, 5 * 2 ** (failedAttempts - PASSWORD_LOCK_THRESHOLD));
}

/** Aturan server di atas skema bersama: password umum ditolak (galat per kolom `password`). */
export function assertPasswordAllowed(password: string): void {
  if (isCommonPassword(password)) {
    throw badRequest('Password ini terlalu umum dan mudah ditebak. Pilih password lain.', { field: 'password' });
  }
}
