import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountLogin } from './account-login';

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

describe('halaman masuk pemilik/manajer', () => {
  it('menampilkan Google, pemisah, username/email, password, lupa password, dan tombol Masuk berurutan', () => {
    render(<AccountLogin baseDomain="localhost" />);
    const google = screen.getByTestId('google-button');
    expect(google.textContent).toBe('Lanjutkan dengan Google');
    expect(google.getAttribute('href')).toBe('/api/v1/auth/google/start?mode=LOGIN');
    expect(screen.getByTestId('google-logo')).toBeTruthy();
    expect(screen.getByRole('separator').textContent).toBe('Atau lanjutkan dengan username/email');
    const labels = [...document.querySelectorAll('label > span:first-child')].map((node) => node.textContent);
    expect(labels).toEqual(['Username atau alamat email', 'Password']);
    expect(screen.getByRole('link', { name: 'Lupa password?' }).getAttribute('href')).toBe('/lupa-password');
    expect(screen.getByTestId('password-login-submit').textContent).toBe('Masuk');
  });

  it('tombol mata menampilkan dan menyembunyikan password', async () => {
    render(<AccountLogin baseDomain="localhost" />);
    const input = document.querySelector('input[name="password"]') as HTMLInputElement;
    expect(input.type).toBe('password');
    await userEvent.click(screen.getByRole('button', { name: 'Tampilkan password' }));
    expect(input.type).toBe('text');
    await userEvent.click(screen.getByRole('button', { name: 'Sembunyikan password' }));
    expect(input.type).toBe('password');
  });

  it('memvalidasi isian kosong tanpa memanggil server', async () => {
    render(<AccountLogin baseDomain="localhost" />);
    await userEvent.click(screen.getByTestId('password-login-submit'));
    expect(screen.getByText('Isi username atau email.')).toBeTruthy();
    expect(screen.getByText('Isi password.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('login berhasil menuju pemilih usaha; selama memeriksa tombol nonaktif', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise((done) => (resolve = done)));
    render(<AccountLogin baseDomain="localhost" />);
    await userEvent.type(document.querySelector('input[name="identifier"]')!, 'pemilik');
    await userEvent.type(document.querySelector('input[name="password"]')!, 'rahasia-kuat-2026');
    await userEvent.click(screen.getByTestId('password-login-submit'));
    expect(screen.getByTestId('password-login-submit').textContent).toBe('Memeriksa…');
    expect((screen.getByTestId('password-login-submit') as HTMLButtonElement).disabled).toBe(true);
    resolve(await json(200, { data: { redirectUrl: '/pilih-tenant' } }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/pilih-tenant'));
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ identifier: 'pemilik', password: 'rahasia-kuat-2026' });
  });

  it('login gagal menampilkan pesan server dan mengosongkan password', async () => {
    fetchMock.mockReturnValue(json(401, { error: { message: 'Username/email atau password salah.' } }));
    render(<AccountLogin baseDomain="localhost" />);
    await userEvent.type(document.querySelector('input[name="identifier"]')!, 'pemilik');
    await userEvent.type(document.querySelector('input[name="password"]')!, 'salah-sekali-1');
    await userEvent.click(screen.getByTestId('password-login-submit'));
    await waitFor(() => expect(screen.getByTestId('login-error').textContent).toBe('Username/email atau password salah.'));
    expect((document.querySelector('input[name="password"]') as HTMLInputElement).value).toBe('');
    expect(assign).not.toHaveBeenCalled();
  });
});
