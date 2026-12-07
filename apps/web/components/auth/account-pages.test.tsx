import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ForgotPasswordForm } from './account-pages';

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

describe('halaman atur password (kode 6 digit)', () => {
  async function requestCode() {
    fetchMock.mockReturnValueOnce(json(200, { data: { sent: true } }));
    render(<ForgotPasswordForm />);
    await userEvent.type(document.querySelector('input[name="email"]')!, 'a@example.com');
    await userEvent.click(screen.getByTestId('forgot-submit'));
    await screen.findByTestId('code-form');
  }

  it('email -> pesan umum "bila email itu bisa dipakai" dan langkah kode', async () => {
    await requestCode();
    expect(screen.getByTestId('code-sent').textContent).toContain('bila email itu bisa dipakai');
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ email: 'a@example.com' });
  });

  it('memvalidasi panjang dan konfirmasi password sebelum mengirim kode', async () => {
    await requestCode();
    await userEvent.type(document.querySelector('input[name="code"]')!, '123456');
    await userEvent.type(document.querySelector('input[name="password"]')!, 'pendek1');
    await userEvent.click(screen.getByTestId('code-submit'));
    expect(screen.getByText('Password minimal 10 karakter.')).toBeTruthy();
    await userEvent.clear(document.querySelector('input[name="password"]')!);
    await userEvent.type(document.querySelector('input[name="password"]')!, 'password-baru-2027');
    await userEvent.type(document.querySelector('input[name="confirm"]')!, 'password-lain-2027');
    await userEvent.click(screen.getByTestId('code-submit'));
    expect(screen.getByText('Konfirmasi password tidak sama.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('mengirim email, kode, dan password lalu menampilkan sukses', async () => {
    await requestCode();
    fetchMock.mockReturnValueOnce(json(200, { data: { reset: true } }));
    await userEvent.type(document.querySelector('input[name="code"]')!, '123456');
    await userEvent.type(document.querySelector('input[name="password"]')!, 'password-baru-2027');
    await userEvent.type(document.querySelector('input[name="confirm"]')!, 'password-baru-2027');
    await userEvent.click(screen.getByTestId('code-submit'));
    await waitFor(() => expect(screen.getByTestId('reset-done')).toBeTruthy());
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({ email: 'a@example.com', code: '123456', password: 'password-baru-2027' });
  });
});
