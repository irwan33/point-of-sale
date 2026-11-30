import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import AuthErrorPage from './page';

afterEach(cleanup);

async function renderPage(code?: string) {
  render(await AuthErrorPage({ searchParams: Promise.resolve(code ? { alasan: code } : {}) }));
}

describe('halaman galat login', () => {
  it.each([
    ['akun_belum_terdaftar', 'Akun belum terdaftar', 'belum terhubung ke usaha'],
    ['email_belum_terverifikasi', 'Email belum terverifikasi', 'Verifikasi email di Google'],
    ['login_dibatalkan', 'Login dibatalkan', 'membatalkan proses masuk'],
    ['sesi_kedaluwarsa', 'Sesi kedaluwarsa', 'Mulai lagi proses masuk'],
    ['tautan_tidak_valid', 'Tautan tidak valid', 'Minta tautan baru'],
    ['terlalu_banyak_percobaan', 'Terlalu banyak percobaan', 'Tunggu beberapa menit'],
  ])('menampilkan pesan %s', async (code, title, fragment) => {
    await renderPage(code);
    expect(screen.getByTestId('auth-error-title').textContent).toBe(title);
    expect(screen.getByRole('alert').textContent).toContain(fragment);
  });

  it.each(['<script>alert(1)</script>', 'AKUN_BELUM_TERDAFTAR', 'login_gagal', undefined])(
    'menampilkan pesan umum untuk kode tidak dikenal %s tanpa memantulkan input',
    async (code) => {
      await renderPage(code);
      expect(screen.getByTestId('auth-error-title').textContent).toBe('Login gagal');
      if (code) expect(document.body.textContent).not.toContain(code);
    },
  );
});

describe('tombol Google', () => {
  it('mengikuti panduan merek Google tema terang', async () => {
    await renderPage('sesi_kedaluwarsa');
    const button = screen.getByTestId('google-button');
    expect(button.getAttribute('href')).toBe('/api/v1/auth/google/start?mode=LOGIN');
    expect(button.textContent).toBe('Masuk dengan Google');
    expect(button.style.background).toBe('rgb(255, 255, 255)');
    expect(button.style.border).toBe('1px solid rgb(116, 119, 117)');
    expect(button.style.color).toBe('rgb(31, 31, 31)');
    expect(button.style.height).toBe('40px');
    expect(button.style.borderRadius).toBe('4px');
    expect(button.style.fontWeight).toBe('500');
    expect(button.style.fontSize).toBe('14px');
    const logo = within(button).getByTestId('google-logo');
    expect(logo.getAttribute('aria-hidden')).toBe('true');
    expect([...logo.querySelectorAll('path')].map((path) => path.getAttribute('fill'))).toEqual([
      '#EA4335',
      '#4285F4',
      '#FBBC05',
      '#34A853',
    ]);
  });
});
