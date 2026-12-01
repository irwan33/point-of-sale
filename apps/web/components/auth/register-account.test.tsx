import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RegisterAccount } from './register-account';

const fetchMock = vi.fn();
const assign = vi.fn();
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  fetchMock.mockReset();
  assign.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(window, 'location', { value: { assign }, writable: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function fill(values: { username?: string; email?: string; password?: string; confirm?: string }) {
  const input = (name: string) => document.querySelector(`input[name="${name}"]`) as HTMLInputElement;
  for (const [name, value] of Object.entries({ username: 'kopisore', email: 'pemilik@example.com', password: 'rahasia2026x', confirm: 'rahasia2026x', ...values })) {
    if (value) await userEvent.type(input(name), value);
  }
  await userEvent.click(screen.getByTestId('register-account-submit'));
}

describe('pendaftaran akun', () => {
  it('menampilkan Google lalu formulir username, email, password, konfirmasi, dan tautan masuk', () => {
    render(<RegisterAccount />);
    expect(screen.getByTestId('google-button').getAttribute('href')).toBe('/api/v1/auth/google/start?mode=REGISTER');
    const labels = [...document.querySelectorAll('label > span:first-child')].map((node) => node.textContent);
    expect(labels).toEqual(['Username', 'Email', 'Password', 'Konfirmasi password']);
    expect(screen.getByRole('link', { name: 'Masuk' }).getAttribute('href')).toBe('/masuk');
  });

  it('konfirmasi berbeda dan password lemah ditolak tanpa request', async () => {
    render(<RegisterAccount />);
    await fill({ password: 'pendek', confirm: 'lain' });
    expect(screen.getByText('Konfirmasi password tidak sama.')).toBeTruthy();
    expect(screen.getByText('Password minimal 10 karakter.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('berhasil: kirim akun tanpa konfirmasi lalu buka /daftar/usaha', async () => {
    fetchMock.mockReturnValue(json(200, { data: { redirectUrl: '/daftar/usaha' } }));
    render(<RegisterAccount />);
    await fill({});
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/daftar/usaha'));
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/public/register/password');
    expect(JSON.parse(init.body)).toEqual({ username: 'kopisore', email: 'pemilik@example.com', password: 'rahasia2026x' });
  });

  it('galat server per kolom tampil di kolom itu', async () => {
    fetchMock.mockReturnValue(json(409, { error: { message: 'Email sudah terdaftar.', details: { field: 'email' } } }));
    render(<RegisterAccount />);
    await fill({});
    expect(await screen.findByText('Email sudah terdaftar.')).toBeTruthy();
    expect(document.querySelector('input[name="email"]')!.getAttribute('aria-invalid')).toBe('true');
    expect(assign).not.toHaveBeenCalled();
  });
});
