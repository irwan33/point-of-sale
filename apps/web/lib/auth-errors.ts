/** Kode `alasan` yang dikirim API lewat redirect; tidak pernah memuat token, kode, atau sub. */
export const AUTH_ERROR_CODES = [
  'sesi_kedaluwarsa',
  'tautan_tidak_valid',
  'terlalu_banyak_percobaan',
] as const;

export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

export const AUTH_ERROR_MESSAGES: Record<AuthErrorCode | 'login_gagal', { title: string; message: string }> = {
  sesi_kedaluwarsa: {
    title: 'Sesi kedaluwarsa',
    message: 'Sesi masuk sudah kedaluwarsa. Mulai lagi proses masuk dari awal.',
  },
  tautan_tidak_valid: {
    title: 'Tautan tidak valid',
    message: 'Tautan ini tidak valid, sudah dipakai, atau sudah kedaluwarsa. Minta tautan baru.',
  },
  terlalu_banyak_percobaan: {
    title: 'Terlalu banyak percobaan',
    message: 'Terlalu banyak percobaan masuk dalam waktu singkat. Tunggu beberapa menit, lalu coba lagi.',
  },
  login_gagal: {
    title: 'Login gagal',
    message: 'Login tidak dapat diselesaikan. Coba lagi beberapa saat lagi.',
  },
};

export function authErrorFor(code: string | undefined) {
  const known = (AUTH_ERROR_CODES as readonly string[]).includes(code ?? '');
  return AUTH_ERROR_MESSAGES[known ? (code as AuthErrorCode) : 'login_gagal'];
}
