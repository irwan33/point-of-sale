import bcrypt from 'bcryptjs';

const PASSWORD_SALT_ROUNDS = 12;
export const PASSWORD_LOCK_THRESHOLD = 5;
// Hash tetap untuk identitas yang tidak ada: waktu respons sama dengan password salah (tidak membocorkan akun).
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing-0', PASSWORD_SALT_ROUNDS);

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, PASSWORD_SALT_ROUNDS);
}

export function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  return bcrypt.compare(password, hash ?? DUMMY_HASH).then((valid) => valid && hash !== null);
}

/** Kunci sementara setelah 5 kali gagal: 5, 10, 20, 40, lalu maksimal 60 menit. */
export function passwordLockMinutes(failedAttempts: number): number | null {
  if (failedAttempts < PASSWORD_LOCK_THRESHOLD) return null;
  return Math.min(60, 5 * 2 ** (failedAttempts - PASSWORD_LOCK_THRESHOLD));
}
