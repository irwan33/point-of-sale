import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ForgotPasswordForm, ResetPasswordForm, VerifyEmail } from './account-pages';

const fetchMock = vi.fn();
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('halaman akun', () => {
  it('lupa password menampilkan pesan umum setelah terkirim', async () => {
    fetchMock.mockReturnValue(json(200, { data: { sent: true } }));
    render(<ForgotPasswordForm />);
    await userEvent.type(document.querySelector('input[name="email"]')!, 'a@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Kirim tautan' }));
    await waitFor(() => expect(screen.getByTestId('forgot-sent').textContent).toContain('Jika email itu terdaftar'));
  });

  it('lupa password menampilkan galat bila email belum tersedia (503)', async () => {
    fetchMock.mockReturnValue(json(503, { error: { message: 'Pengiriman email belum tersedia. Hubungi admin LOKA.' } }));
    render(<ForgotPasswordForm />);
    await userEvent.type(document.querySelector('input[name="email"]')!, 'a@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Kirim tautan' }));
    await waitFor(() => expect(screen.getByText('Pengiriman email belum tersedia. Hubungi admin LOKA.')).toBeTruthy());
  });

  it('atur ulang password memvalidasi kebijakan dan konfirmasi sebelum mengirim', async () => {
    render(<ResetPasswordForm token={"t".repeat(43)} />);
    await userEvent.type(document.querySelector('input[name="password"]')!, 'pendek1');
    await userEvent.click(screen.getByRole('button', { name: 'Simpan password' }));
    expect(screen.getByText('Password minimal 10 karakter.')).toBeTruthy();
    await userEvent.clear(document.querySelector('input[name="password"]')!);
    await userEvent.type(document.querySelector('input[name="password"]')!, 'password-baru-2027');
    await userEvent.type(document.querySelector('input[name="confirm"]')!, 'password-lain-2027');
    await userEvent.click(screen.getByRole('button', { name: 'Simpan password' }));
    expect(screen.getByText('Konfirmasi password tidak sama.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('atur ulang password mengirim token dan password lalu menampilkan sukses', async () => {
    fetchMock.mockReturnValue(json(200, { data: { reset: true } }));
    render(<ResetPasswordForm token={'t'.repeat(43)} />);
    await userEvent.type(document.querySelector('input[name="password"]')!, 'password-baru-2027');
    await userEvent.type(document.querySelector('input[name="confirm"]')!, 'password-baru-2027');
    await userEvent.click(screen.getByRole('button', { name: 'Simpan password' }));
    await waitFor(() => expect(screen.getByTestId('reset-done')).toBeTruthy());
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ token: 't'.repeat(43), password: 'password-baru-2027' });
  });

  it('verifikasi email tidak memanggil server sebelum tombol ditekan', async () => {
    fetchMock.mockReturnValue(json(200, { data: { verified: true } }));
    render(<VerifyEmail token={'v'.repeat(43)} />);
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('verify-button'));
    await waitFor(() => expect(screen.getByTestId('verify-done')).toBeTruthy());
  });
});
