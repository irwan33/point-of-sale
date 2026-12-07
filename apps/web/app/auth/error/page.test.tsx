import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import AuthErrorPage from './page';

afterEach(cleanup);

async function renderPage(code?: string) {
  render(await AuthErrorPage({ searchParams: Promise.resolve(code ? { alasan: code } : {}) }));
}

describe('halaman galat login', () => {
  it.each([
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

describe('tautan masuk', () => {
  it('mengarah ke halaman masuk email', async () => {
    await renderPage('sesi_kedaluwarsa');
    expect(screen.getByTestId('auth-error-login').getAttribute('href')).toBe('/masuk');
  });
});
