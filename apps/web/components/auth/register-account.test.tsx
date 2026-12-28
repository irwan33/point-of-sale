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

async function fill(values: { email?: string; password?: string; confirm?: string }) {
  const input = (name: string) => document.querySelector(`input[name="${name}"]`) as HTMLInputElement;
  for (const [name, value] of Object.entries({ email: 'pemilik@example.com', password: 'rahasia2026x', confirm: 'rahasia2026x', ...values })) {
    if (value) await userEvent.type(input(name), value);
  }
  await userEvent.click(screen.getByTestId('register-account-submit'));
}

describe('pendaftaran akun (Langkah 1-2 dari 4)', () => {
  it('Langkah 1: email, password, konfirmasi, dan tautan masuk tanpa Google', () => {
    render(<RegisterAccount />);
    expect(screen.queryByTestId('google-button')).toBeNull();
    expect(screen.getByTestId('register-step').textContent).toBe('Langkah 1 dari 4 · Email dan password');
    const labels = [...document.querySelectorAll('label > span:first-child')].map((node) => node.textContent);
    expect(labels).toEqual(['Email', 'Password', 'Konfirmasi password']);
    expect(screen.getByRole('link', { name: 'Masuk' }).getAttribute('href')).toBe('/masuk');
  });

  it('email kosong dan terkunci dari isi otomatis browser saat dibuka', async () => {
    render(<RegisterAccount />);
    const email = document.querySelector('input[name="email"]') as HTMLInputElement;
    expect(email.value).toBe('');
    expect(email.readOnly).toBe(true);
    await userEvent.type(email, 'a@b.co');
    expect(email.value).toBe('a@b.co');
  });

  it('konfirmasi berbeda dan password pendek ditolak tanpa request', async () => {
    render(<RegisterAccount />);
    await fill({ password: 'pendek', confirm: 'lain' });
    expect(screen.getByText('Konfirmasi password tidak sama.')).toBeTruthy();
    expect(screen.getByText('Password minimal 10 karakter.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('kirim email + password, lalu Langkah 2 kode 6 digit membuka /daftar/usaha', async () => {
    fetchMock.mockReturnValueOnce(json(200, { data: { sent: true } }));
    render(<RegisterAccount />);
    await fill({});
    expect(await screen.findByTestId('code-form')).toBeTruthy();
    expect(screen.getByTestId('register-step').textContent).toBe('Langkah 2 dari 4 · Kode verifikasi');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/public/register/start');
    expect(JSON.parse(init.body)).toEqual({ email: 'pemilik@example.com', password: 'rahasia2026x' });
    expect((screen.getByTestId('code-resend') as HTMLButtonElement).disabled).toBe(true);
    fetchMock.mockReturnValueOnce(json(200, { data: { redirectUrl: '/daftar/usaha' } }));
    await userEvent.type(document.querySelector('input[name="code"]')!, '123456');
    await userEvent.click(screen.getByTestId('code-submit'));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/daftar/usaha'));
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({ email: 'pemilik@example.com', code: '123456' });
  });

  it('kode salah menampilkan galat tanpa pindah halaman', async () => {
    fetchMock.mockReturnValueOnce(json(200, { data: { sent: true } }));
    render(<RegisterAccount />);
    await fill({});
    await screen.findByTestId('code-form');
    fetchMock.mockReturnValueOnce(json(400, { error: { message: 'Kode salah, kedaluwarsa, atau sudah dipakai.' } }));
    await userEvent.type(document.querySelector('input[name="code"]')!, '000000');
    await userEvent.click(screen.getByTestId('code-submit'));
    expect(await screen.findByText('Kode salah, kedaluwarsa, atau sudah dipakai.')).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });

  it('galat server per kolom tampil di kolom itu', async () => {
    fetchMock.mockReturnValue(json(400, { error: { message: 'Password ini terlalu umum.', details: { field: 'password' } } }));
    render(<RegisterAccount />);
    await fill({});
    expect(await screen.findByText('Password ini terlalu umum.')).toBeTruthy();
    expect(document.querySelector('input[name="password"]')!.getAttribute('aria-invalid')).toBe('true');
  });
});
