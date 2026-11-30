export const AUTH_ERROR_CODES = [
  'ACCOUNT_NOT_REGISTERED',
  'EMAIL_NOT_VERIFIED',
  'LOGIN_CANCELLED',
  'SESSION_EXPIRED',
  'LINK_INVALID',
] as const;

export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

export const AUTH_ERROR_MESSAGES: Record<AuthErrorCode | 'UNKNOWN', { title: string; message: string }> = {
  ACCOUNT_NOT_REGISTERED: {
    title: 'Akun belum terdaftar',
    message: 'Akun Google ini belum terhubung ke usaha mana pun. Daftarkan usaha baru atau minta undangan dari pemilik usaha.',
  },
  EMAIL_NOT_VERIFIED: {
    title: 'Email belum terverifikasi',
    message: 'Email akun Google Anda belum terverifikasi. Verifikasi email di Google, lalu coba masuk lagi.',
  },
  LOGIN_CANCELLED: {
    title: 'Login dibatalkan',
    message: 'Anda membatalkan proses masuk dengan Google. Tidak ada perubahan yang disimpan.',
  },
  SESSION_EXPIRED: {
    title: 'Sesi kedaluwarsa',
    message: 'Sesi masuk sudah kedaluwarsa. Mulai lagi proses masuk dari awal.',
  },
  LINK_INVALID: {
    title: 'Tautan tidak valid',
    message: 'Tautan ini tidak valid, sudah dipakai, atau sudah kedaluwarsa. Minta tautan baru.',
  },
  UNKNOWN: {
    title: 'Login gagal',
    message: 'Login tidak dapat diselesaikan. Coba lagi beberapa saat lagi.',
  },
};

export function authErrorFor(code: string | undefined) {
  const known = (AUTH_ERROR_CODES as readonly string[]).includes(code ?? '');
  return AUTH_ERROR_MESSAGES[known ? (code as AuthErrorCode) : 'UNKNOWN'];
}
