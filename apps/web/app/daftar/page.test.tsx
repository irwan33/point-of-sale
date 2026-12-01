import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import DaftarPage from './page';

afterEach(() => {
  cleanup();
  delete process.env.SELF_SIGNUP_ENABLED;
});

describe('halaman /daftar', () => {
  it.each([undefined, 'false', 'TRUE', '1'])('memanggil notFound bila flag %s', (value) => {
    if (value !== undefined) process.env.SELF_SIGNUP_ENABLED = value;
    expect(() => DaftarPage()).toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
  });

  it('menampilkan tombol daftar Google dan formulir akun bila flag true', () => {
    process.env.SELF_SIGNUP_ENABLED = 'true';
    render(DaftarPage());
    const button = screen.getByTestId('google-button');
    expect(button.textContent).toContain('Daftar dengan Google');
    expect(button.getAttribute('href')).toBe('/api/v1/auth/google/start?mode=REGISTER');
    expect(screen.getByTestId('register-account-form')).toBeTruthy();
  });
});
