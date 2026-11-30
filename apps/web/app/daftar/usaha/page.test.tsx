import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const centralApi = vi.fn();
vi.mock('@/lib/central-api', () => ({ centralApi: (path: string) => centralApi(path) }));

import DaftarUsahaPage from './page';

afterEach(() => {
  cleanup();
  delete process.env.SELF_SIGNUP_ENABLED;
  delete process.env.FAKE_CAPTCHA;
});

describe('halaman /daftar/usaha', () => {
  it('404 bila pendaftaran mandiri mati tanpa memanggil API', async () => {
    centralApi.mockReset();
    await expect(DaftarUsahaPage()).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
    expect(centralApi).not.toHaveBeenCalled();
  });

  it('menampilkan sesi kedaluwarsa bila draf tidak ada', async () => {
    process.env.SELF_SIGNUP_ENABLED = 'true';
    centralApi.mockResolvedValue({ status: 404, data: null });
    render(await DaftarUsahaPage());
    expect(screen.getByTestId('draft-missing').textContent).toContain('kedaluwarsa');
  });

  it('menampilkan formulir dengan email Google, versi dokumen, dan CAPTCHA palsu', async () => {
    process.env.SELF_SIGNUP_ENABLED = 'true';
    process.env.FAKE_CAPTCHA = 'true';
    centralApi.mockResolvedValue({ status: 200, data: { email: 'pemilik@example.com' } });
    render(await DaftarUsahaPage());
    expect(centralApi).toHaveBeenCalledWith('/public/register/draft');
    expect(screen.getByTestId('register-email').textContent).toBe('pemilik@example.com');
    expect(screen.getByTestId('consent-version').textContent).toBe('2026-11-30');
    expect(screen.getByLabelText(/Saya bukan robot/)).toBeTruthy();
  });
});
