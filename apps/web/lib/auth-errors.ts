/** Kode `alasan` yang dikirim API lewat redirect; tidak pernah memuat token, kode, atau sub. */
export const AUTH_ERROR_CODES = [
  'akun_belum_terdaftar',
  'email_belum_terverifikasi',
  'login_dibatalkan',
  'sesi_kedaluwarsa',
  'tautan_tidak_valid',
  'terlalu_banyak_percobaan',
] as const;

export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

export const AUTH_ERROR_MESSAGES: Record<AuthErrorCode | 'login_gagal', { title: string; message: string }> = {
  akun_belum_terdaftar: {
    title: 'Akun belum terdaftar',
    message: 'Akun Google ini belum terhubung ke usaha mana pun. Daftarkan usaha baru atau minta undangan dari pemilik usaha.',
  },
  email_belum_terverifikasi: {
    title: 'Email belum terverifikasi',
    message: 'Email akun Google Anda belum terverifikasi. Verifikasi email di Google, lalu coba masuk lagi.',
  },
  login_dibatalkan: {
    title: 'Login dibatalkan',
    message: 'Anda membatalkan proses masuk dengan Google. Tidak ada perubahan yang disimpan.',
  },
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
