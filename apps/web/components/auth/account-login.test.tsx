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
  it('menampilkan username/email, password, lupa password, dan tombol Masuk berurutan tanpa Google', () => {
    render(<AccountLogin baseDomain="localhost" />);
    expect(screen.queryByTestId('google-button')).toBeNull();
    const labels = [...document.querySelectorAll('label > span:first-child')].map((node) => node.textContent);
    expect(labels).toEqual(['Email', 'Password']);
    expect(screen.getByRole('link', { name: 'Lupa password?' }).getAttribute('href')).toBe('/lupa-password');
    expect(screen.getByTestId('password-login-submit').textContent).toBe('Lanjut');
  });

  it('kolom kosong dan terkunci dari isi otomatis browser saat dibuka, bisa diketik setelah disentuh', async () => {
    render(<AccountLogin baseDomain="localhost" />);
    const email = document.querySelector('input[name="identifier"]') as HTMLInputElement;
    const password = document.querySelector('input[name="password"]') as HTMLInputElement;
    expect([email.value, password.value]).toEqual(['', '']);
    expect([email.readOnly, password.readOnly]).toEqual([true, true]);
    await userEvent.type(email, 'a@b.co');
    expect(email.value).toBe('a@b.co');
    await userEvent.tab();
    expect(document.activeElement).toBe(password);
    expect(password.readOnly).toBe(false);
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

  it('email + password -> langkah kode -> kode benar menuju pemilih usaha', async () => {
    fetchMock.mockReturnValueOnce(json(200, { data: { sent: true } }));
    render(<AccountLogin baseDomain="localhost" />);
    await userEvent.type(document.querySelector('input[name="identifier"]')!, 'Pemilik@Example.com');
    await userEvent.type(document.querySelector('input[name="password"]')!, 'rahasia-kuat-2026');
    await userEvent.click(screen.getByTestId('password-login-submit'));
    await screen.findByTestId('code-form');
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/v1/auth/login');
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ email: 'pemilik@example.com', password: 'rahasia-kuat-2026' });
    fetchMock.mockReturnValueOnce(json(200, { data: { redirectUrl: '/pilih-tenant' } }));
    await userEvent.type(document.querySelector('input[name="code"]')!, '123456');
    await userEvent.click(screen.getByTestId('code-submit'));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/pilih-tenant'));
    expect(fetchMock.mock.calls[1]![0]).toBe('/api/v1/auth/login/verify');
  });

  it('username akun lama memakai jalur lama tanpa kode; selama memeriksa tombol nonaktif', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise((done) => (resolve = done)));
    render(<AccountLogin baseDomain="localhost" />);
    await userEvent.type(document.querySelector('input[name="identifier"]')!, 'pemilik');
    await userEvent.type(document.querySelector('input[name="password"]')!, 'rahasia-kuat-2026');
    await userEvent.click(screen.getByTestId('password-login-submit'));
    expect((screen.getByTestId('password-login-submit') as HTMLButtonElement).disabled).toBe(true);
    resolve(await json(200, { data: { redirectUrl: '/pilih-tenant' } }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/pilih-tenant'));
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/v1/auth/password/login');
  });

  it('login gagal menampilkan pesan server dan mengosongkan password', async () => {
    fetchMock.mockReturnValue(json(401, { error: { message: 'Email atau password salah.' } }));
    render(<AccountLogin baseDomain="localhost" />);
    await userEvent.type(document.querySelector('input[name="identifier"]')!, 'pemilik@example.com');
    await userEvent.type(document.querySelector('input[name="password"]')!, 'salah-sekali-1');
    await userEvent.click(screen.getByTestId('password-login-submit'));
    await waitFor(() => expect(screen.getByTestId('login-error').textContent).toBe('Email atau password salah.'));
    expect((document.querySelector('input[name="password"]') as HTMLInputElement).value).toBe('');
    expect(screen.queryByTestId('code-form')).toBeNull();
  });
});
