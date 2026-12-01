import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RegisterForm } from './register-form';

const fetchMock = vi.fn();
const assign = vi.fn();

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

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: async () => body });

function renderForm(fakeCaptcha = true) {
  render(<RegisterForm email="pemilik@example.com" baseDomain="localhost" consentVersion="2026-11-30" fakeCaptcha={fakeCaptcha} />);
}

async function fillValid(slug = 'usaha-baru') {
  fetchMock.mockImplementation((url: string) =>
    url.startsWith('/api/v1/public/register/slug') ? json(200, { data: { available: true } }) : json(200, {}),
  );
  await userEvent.type(screen.getByLabelText('Nama usaha'), 'Usaha Baru');
  await userEvent.type(screen.getByLabelText('Alamat usaha (slug)'), slug);
  await userEvent.type(screen.getByLabelText('PIN pemilik (4 digit)'), '7395');
  await userEvent.type(screen.getByLabelText('Konfirmasi PIN'), '7395');
  await userEvent.click(screen.getByLabelText(/Saya menyetujui/));
  await userEvent.click(screen.getByLabelText(/Saya bukan robot/));
}

describe('formulir data usaha', () => {
  it('menampilkan galat per kolom saat dikirim kosong tanpa memanggil API registrasi', async () => {
    renderForm();
    await userEvent.click(screen.getByRole('button', { name: 'Buat usaha' }));
    for (const field of ['name', 'slug', 'pin', 'consent', 'captchaToken']) {
      expect(screen.getByTestId(`error-${field}`)).toBeTruthy();
    }
    expect(fetchMock).not.toHaveBeenCalledWith('/api/v1/public/register/google', expect.anything());
  });

  it('menolak PIN lemah dan konfirmasi PIN yang berbeda', async () => {
    renderForm();
    await userEvent.type(screen.getByLabelText('PIN pemilik (4 digit)'), '1234');
    await userEvent.type(screen.getByLabelText('Konfirmasi PIN'), '1235');
    await userEvent.click(screen.getByRole('button', { name: 'Buat usaha' }));
    expect(screen.getByTestId('error-pin').textContent).toContain('lemah');
    expect(screen.getByTestId('error-pinConfirm').textContent).toBe('Konfirmasi PIN tidak sama.');
  });

  it.each([
    ['taken', 'sudah dipakai'],
    ['reserved', 'dicadangkan'],
  ])('menampilkan status slug %s dari API', async (reason, text) => {
    fetchMock.mockImplementation(() => json(200, { data: { available: false, reason } }));
    renderForm();
    await userEvent.type(screen.getByLabelText('Alamat usaha (slug)'), 'kopisore');
    await waitFor(() => expect(screen.getByTestId('slug-status').textContent).toContain(text));
    expect(screen.getByTestId('slug-status').getAttribute('data-available')).toBe('false');
  });

  it('menandai slug dengan huruf besar tidak valid tanpa memanggil API', async () => {
    renderForm();
    await userEvent.type(screen.getByLabelText('Alamat usaha (slug)'), 'Kopi');
    expect(screen.getByTestId('slug-status').textContent).toContain('huruf kecil');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('mengirim data dengan versi dokumen lalu membuka URL handoff', async () => {
    renderForm();
    await fillValid();
    await waitFor(() => expect(screen.getByTestId('slug-status').textContent).toBe('Alamat tersedia: usaha-baru.localhost'));
    fetchMock.mockImplementation(() => json(200, { data: { redirectUrl: 'http://usaha-baru.localhost:3000/api/v1/auth/google/handoff?code=x' } }));
    await userEvent.click(screen.getByRole('button', { name: 'Buat usaha' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('http://usaha-baru.localhost:3000/api/v1/auth/google/handoff?code=x'));
    const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
    expect(url).toBe('/api/v1/public/register/google');
    expect(JSON.parse(String(init.body))).toEqual({
      name: 'Usaha Baru',
      slug: 'usaha-baru',
      pin: '7395',
      consent: true,
      consentVersion: '2026-11-30',
      captchaToken: 'captcha-test',
    });
  });

  it.each([
    [409, { field: 'slug' }, 'Slug tenant sudah digunakan.', 'error-slug'],
    [400, { field: 'captchaToken' }, 'CAPTCHA tidak valid.', 'error-captchaToken'],
    [400, { field: 'session' }, 'Sesi pendaftaran kedaluwarsa.', 'error-form'],
  ])('memetakan galat server %s ke kolom yang tepat', async (status, details, message, testId) => {
    renderForm();
    await fillValid();
    fetchMock.mockImplementation(() => json(status, { error: { message, details } }));
    await userEvent.click(screen.getByRole('button', { name: 'Buat usaha' }));
    await waitFor(() => expect(screen.getByTestId(testId).textContent).toBe(message));
    expect(assign).not.toHaveBeenCalled();
  });

  it('tidak bisa dikirim tanpa CAPTCHA palsu bila penyedia belum dikonfigurasi', () => {
    renderForm(false);
    expect((screen.getByRole('button', { name: 'Buat usaha' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Turnstile: memuat skrip Cloudflare, merender widget dengan action register, dan token mengisi CAPTCHA', async () => {
    const renderWidget = vi.fn((_element: HTMLElement, options: { callback: (token: string) => void }) => {
      options.callback('XXXX.DUMMY.TOKEN.XXXX');
      return 'w1';
    });
    vi.stubGlobal('turnstile', { render: renderWidget, reset: vi.fn(), remove: vi.fn() });
    render(
      <RegisterForm email="pemilik@example.com" baseDomain="localhost" consentVersion="2026-11-30" fakeCaptcha={false} turnstileSiteKey="1x00000000000000000000AA" />,
    );
    expect(document.querySelector('script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]')).not.toBeNull();
    expect(renderWidget.mock.calls[0]?.[1]).toMatchObject({ sitekey: '1x00000000000000000000AA', action: 'register' });
    expect((screen.getByRole('button', { name: 'Buat usaha' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
