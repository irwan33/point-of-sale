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

  it('menampilkan formulir akun tanpa tombol Google bila flag true', () => {
    process.env.SELF_SIGNUP_ENABLED = 'true';
    render(DaftarPage());
    expect(screen.queryByTestId('google-button')).toBeNull();
    expect(screen.getByTestId('register-account-form')).toBeTruthy();
  });
});
