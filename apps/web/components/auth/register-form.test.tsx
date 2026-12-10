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

const json = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

function renderForm(fakeCaptcha = true) {
  render(
    <RegisterForm
      email="pemilik@example.com"
      baseDomain="localhost"
      consentVersion="2026-11-30"
      fakeCaptcha={fakeCaptcha}
    />,
  );
}

/** Langkah 3: pilih paket lalu lanjut ke Langkah 4 (data usaha). */
async function choosePlan(plan: RegExp = /^Basic/) {
  await userEvent.click(screen.getByRole('radio', { name: plan }));
  await userEvent.click(screen.getByRole('button', { name: 'Lanjut ke data usaha' }));
}

async function fillValid(slug = 'usaha-baru') {
  fetchMock.mockImplementation((url: string) =>
    url.startsWith('/api/v1/public/register/slug')
      ? json(200, { data: { available: true } })
      : json(200, {}),
  );
  await userEvent.type(screen.getByLabelText('Nama usaha'), 'Usaha Baru');
  await userEvent.type(screen.getByLabelText('Alamat URL'), slug);
  await userEvent.type(screen.getByLabelText('PIN pemilik (4 digit)'), '7395');
  await userEvent.type(screen.getByLabelText('Konfirmasi PIN'), '7395');
  await userEvent.click(screen.getByLabelText(/Saya menyetujui/));
  await userEvent.click(screen.getByLabelText(/Saya bukan robot/));
}

describe('formulir data usaha (Langkah 4)', () => {
  it('kolom data usaha kosong dan tidak diisi otomatis browser dengan email atau password tersimpan', async () => {
    renderForm();
    await choosePlan();
    const expected: Record<string, string> = {
      'Nama usaha': 'organization',
      'Alamat URL': 'off',
      'PIN pemilik (4 digit)': 'new-password',
      'Konfirmasi PIN': 'new-password',
    };
    for (const [label, autoComplete] of Object.entries(expected)) {
      const input = screen.getByLabelText(label) as HTMLInputElement;
      expect(input.value).toBe('');
      expect(input.getAttribute('autocomplete')).toBe(autoComplete);
    }
  });

  it('menampilkan galat per kolom saat dikirim kosong tanpa memanggil API registrasi', async () => {
    renderForm();
    await choosePlan();
    await userEvent.click(screen.getByRole('button', { name: 'Buat usaha' }));
    for (const field of ['name', 'pin', 'consent', 'captchaToken']) {
      expect(screen.getByTestId(`error-${field}`)).toBeTruthy();
    }
    // Alamat URL kosong sah: server membuatnya dari nama usaha.
    expect(screen.queryByTestId('error-slug')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/v1/public/register', expect.anything());
  });

  it('menolak alamat URL yang tidak valid (lebih pendek dari 3 karakter)', async () => {
    renderForm();
    await choosePlan();
    await userEvent.type(screen.getByLabelText('Alamat URL'), 'ab');
    await userEvent.click(screen.getByRole('button', { name: 'Buat usaha' }));
    expect(screen.getByTestId('error-slug').textContent).toContain('3–30');
  });

  it('menolak PIN lemah dan konfirmasi PIN yang berbeda', async () => {
    renderForm();
    await choosePlan();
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
    await choosePlan();
    await userEvent.type(screen.getByLabelText('Alamat URL'), 'kopisore');
    await waitFor(() => expect(screen.getByTestId('slug-status').textContent).toContain(text));
    expect(screen.getByTestId('slug-status').getAttribute('data-available')).toBe('false');
  });

  it('menandai slug dengan huruf besar tidak valid tanpa memanggil API', async () => {
    renderForm();
    await choosePlan();
    await userEvent.type(screen.getByLabelText('Alamat URL'), 'Kopi');
    expect(screen.getByTestId('slug-status').textContent).toContain('huruf kecil');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('mengirim data dengan versi dokumen dan paket lalu membuka URL handoff', async () => {
    renderForm();
    await choosePlan();
    await fillValid();
    await waitFor(() =>
      expect(screen.getByTestId('slug-status').textContent).toBe(
        'Alamat tersedia: usaha-baru.localhost',
      ),
    );
    fetchMock.mockImplementation(() =>
      json(200, {
        data: { redirectUrl: 'http://usaha-baru.localhost:3000/api/v1/auth/handoff?code=x' },
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Buat usaha' }));
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        'http://usaha-baru.localhost:3000/api/v1/auth/handoff?code=x',
      ),
    );
    const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
    expect(url).toBe('/api/v1/public/register');
    expect(JSON.parse(String(init.body))).toEqual({
      name: 'Usaha Baru',
      slug: 'usaha-baru',
      pin: '7395',
      consent: true,
      consentVersion: '2026-11-30',
      captchaToken: 'captcha-test',
      plan: 'BASIC',
    });
  });

  it.each([
    [409, { field: 'slug' }, 'Slug tenant sudah digunakan.', 'error-slug'],
    [400, { field: 'captchaToken' }, 'CAPTCHA tidak valid.', 'error-captchaToken'],
    [400, { field: 'session' }, 'Sesi pendaftaran kedaluwarsa.', 'error-form'],
  ])('memetakan galat server %s ke kolom yang tepat', async (status, details, message, testId) => {
    renderForm();
    await choosePlan(/^Expert/);
    await fillValid();
    fetchMock.mockImplementation(() => json(status, { error: { message, details } }));
    await userEvent.click(screen.getByRole('button', { name: 'Buat usaha' }));
    await waitFor(() => expect(screen.getByTestId(testId).textContent).toBe(message));
    expect(assign).not.toHaveBeenCalled();
  });

  it('tidak bisa dikirim tanpa CAPTCHA palsu bila penyedia belum dikonfigurasi', async () => {
    renderForm(false);
    await choosePlan();
    expect((screen.getByRole('button', { name: 'Buat usaha' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('Turnstile: memuat skrip Cloudflare, merender widget dengan action register, dan token mengisi CAPTCHA', async () => {
    const renderWidget = vi.fn(
      (_element: HTMLElement, options: { callback: (token: string) => void }) => {
        options.callback('XXXX.DUMMY.TOKEN.XXXX');
        return 'w1';
      },
    );
    vi.stubGlobal('turnstile', { render: renderWidget, reset: vi.fn(), remove: vi.fn() });
    render(
      <RegisterForm
        email="pemilik@example.com"
        baseDomain="localhost"
        consentVersion="2026-11-30"
        fakeCaptcha={false}
        turnstileSiteKey="1x00000000000000000000AA"
      />,
    );
    expect(
      document.querySelector(
        'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]',
      ),
    ).not.toBeNull();
    expect(renderWidget.mock.calls[0]?.[1]).toMatchObject({
      sitekey: '1x00000000000000000000AA',
      action: 'register',
    });
    await choosePlan();
    expect((screen.getByRole('button', { name: 'Buat usaha' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });
});

describe('wizard empat langkah', () => {
  const current = () =>
    document.querySelector('[data-testid="wizard-steps"] [aria-current="step"]')?.textContent ?? '';

  it('indikator Langkah 1-4 berurutan; Langkah 1-2 selesai dengan email akun; mulai di Langkah 3', async () => {
    renderForm();
    expect(screen.getByTestId('wizard-step-1').textContent).toContain('Langkah 1 dari 4');
    expect(screen.getByTestId('wizard-step-1').textContent).toContain('pemilik@example.com');
    expect(screen.getByTestId('wizard-step-1').textContent).toContain('selesai');
    expect(screen.getByTestId('wizard-step-2').textContent).toContain('selesai');
    expect(current()).toContain('Langkah 3 dari 4');
    await choosePlan();
    expect(current()).toContain('Langkah 4 dari 4');
  });

  it('tanpa pilihan bawaan: Lanjut nonaktif sampai satu kartu dipilih; centang dan teks Dipilih', async () => {
    renderForm();
    expect(screen.queryByTestId('plan-selected')).toBeNull();
    for (const radio of screen.getAllByRole('radio'))
      expect((radio as HTMLInputElement).checked).toBe(false);
    expect(
      (screen.getByRole('button', { name: 'Lanjut ke data usaha' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: /^Basic/ }));
    expect(screen.getByTestId('plan-card-BASIC').textContent).toContain('✓ Dipilih');
    expect(
      (screen.getByRole('button', { name: 'Lanjut ke data usaha' }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(
      screen.getByText('Tanpa kartu kredit. Bisa diganti kapan saja di Tagihan.'),
    ).toBeTruthy();
  });

  it('keyboard: Spasi memilih kartu, panah memindahkan pilihan, teks Dipilih mengikuti', async () => {
    renderForm();
    screen.getByRole('radio', { name: /^Basic/ }).focus();
    await userEvent.keyboard(' ');
    expect(screen.getByTestId('plan-card-BASIC').getAttribute('data-selected')).toBe('true');
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByTestId('plan-card-USAHA').getAttribute('data-selected')).toBe('true');
    expect(screen.getByTestId('plan-card-USAHA').textContent).toContain('Dipilih');
    expect(screen.getByTestId('plan-card-BASIC').textContent).not.toContain('Dipilih');
  });

  it('Kembali ke Langkah 3 mempertahankan paket, nama, dan slug; PIN tidak ada di URL atau storage', async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    renderForm();
    await choosePlan();
    await fillValid();
    await userEvent.click(screen.getByRole('button', { name: 'Kembali' }));
    expect(current()).toContain('Langkah 3 dari 4');
    expect(screen.getByTestId('plan-card-BASIC').getAttribute('data-selected')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Lanjut ke data usaha' }));
    expect((screen.getByLabelText('Nama usaha') as HTMLInputElement).value).toBe('Usaha Baru');
    expect((document.querySelector('input[name="slug"]') as HTMLInputElement).value).toBe(
      'usaha-baru',
    );
    const stored =
      JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage });
    expect(stored).not.toContain('7395');
    expect(document.location.href ?? '').not.toContain('7395');
    expect(fetchMock.mock.calls.map(([url]) => String(url)).join(' ')).not.toContain('7395');
  });
});
