import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

import { CENTRAL, PORTS, tenantUrl } from './stack/ports';

/**
 * E2E alur email + password + kode 6 digit di browser. Kode dibaca dari kotak keluar palsu API (rute dev);
 * semua pemeriksaan lewat elemen halaman. Satu akun dipakai berurutan; jeda/batas kode di-reset lewat SQL antar-tes.
 */
// Database E2E = DATABASE_URL di .env dengan nama pos_e2e_test (sama dengan e2e/auth/stack/api.mts).
const DB_URL = (() => {
  const source = process.env.DATABASE_URL ?? readFileSync('.env', 'utf8').match(/^DATABASE_URL=(.+)$/m)?.[1]?.trim() ?? '';
  const url = new URL(source.replace(/^["']|["']$/g, ''));
  url.pathname = '/pos_e2e_test';
  url.search = '';
  return url.toString();
})();

const stamp = Date.now().toString(36);
const EMAIL = `e2e-${stamp}@example.com`;
const PASSWORD = 'rahasia-e2e-2026';
const NEW_PASSWORD = 'rahasia-baru-e2e-2027';
const PIN = '7395';
const SLUG_A = `e2e-a-${stamp}`;
const SLUG_B = `e2e-b-${stamp}`;
let password = PASSWORD;

function resetCodeLimits(email: string) {
  execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atc', `UPDATE verification_codes SET created_at = created_at - interval '2 hours' WHERE email = '${email}'`]);
}

async function latestCode(request: APIRequestContext, email: string, after = 0): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const response = await request.get(`${CENTRAL}/api/v1/dev/outbox`);
    const messages = ((await response.json()).data?.messages ?? []) as Array<{ to: string; text: string }>;
    const mine = messages.filter((message) => message.to === email);
    const match = mine.length > after ? mine.at(-1)!.text.match(/Kode verifikasi Anda: (\d{6})/) : null;
    if (match) return match[1]!;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`kode untuk ${email} tidak ditemukan`);
}

async function outboxCount(request: APIRequestContext, email: string): Promise<number> {
  const response = await request.get(`${CENTRAL}/api/v1/dev/outbox`);
  return (((await response.json()).data?.messages ?? []) as Array<{ to: string }>).filter((message) => message.to === email).length;
}

async function enterPin(page: Page, pin = PIN) {
  for (const digit of pin) await page.getByRole('button', { name: digit, exact: true }).click();
}

/** Langkah 3-4 wizard: pilih Basic, isi data usaha, Buat usaha -> dashboard subdomain. */
async function finishBusiness(page: Page, slug: string) {
  await expect(page.locator('[aria-current="step"]')).toContainText('Langkah 3 dari 4');
  await expect(page.getByRole('button', { name: 'Lanjut ke data usaha' })).toBeDisabled();
  await page.getByTestId('plan-card-BASIC').click();
  await expect(page.getByTestId('plan-card-BASIC')).toContainText('Dipilih');
  await page.getByRole('button', { name: 'Lanjut ke data usaha' }).click();
  await expect(page.locator('[aria-current="step"]')).toContainText('Langkah 4 dari 4');
  await page.getByLabel('Nama usaha').fill(`Usaha ${slug}`);
  await page.getByLabel('Alamat URL').fill(slug);
  await page.getByLabel('PIN pemilik (4 digit)').fill(PIN);
  await page.getByLabel('Konfirmasi PIN').fill(PIN);
  await page.getByLabel(/Saya menyetujui/).check();
  await page.getByLabel(/Saya bukan robot/).check();
  await page.getByRole('button', { name: 'Buat usaha' }).click();
  await page.waitForURL(new RegExp(`^${tenantUrl(slug, '/app').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
}

/** Masuk: email + password -> kode dari kotak keluar -> pemilih usaha. */
async function loginToPicker(browser: Browser, request: APIRequestContext) {
  resetCodeLimits(EMAIL);
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${CENTRAL}/masuk`);
  const before = await outboxCount(request, EMAIL);
  await page.locator('input[name="identifier"]').fill(EMAIL);
  await page.locator('input[name="password"]').fill(password);
  await page.getByTestId('password-login-submit').click();
  await expect(page.getByTestId('code-form')).toBeVisible();
  await page.locator('input[name="code"]').fill(await latestCode(request, EMAIL, before));
  await page.getByTestId('code-submit').click();
  await page.waitForURL(`${CENTRAL}/pilih-tenant`);
  return { context, page };
}

test.describe.serial('login dan registrasi email + kode', () => {
  test('daftar 4 langkah sampai dashboard', async ({ page, request }) => {
    await page.goto(`${CENTRAL}/daftar`);
    await expect(page.getByTestId('register-step')).toHaveText('Langkah 1 dari 4 · Email dan password');
    await page.locator('input[name="email"]').fill(EMAIL);
    await page.locator('input[name="password"]').fill(PASSWORD);
    await page.locator('input[name="confirm"]').fill(PASSWORD);
    await page.getByTestId('register-account-submit').click();
    await expect(page.getByTestId('register-step')).toHaveText('Langkah 2 dari 4 · Kode verifikasi');
    await page.locator('input[name="code"]').fill(await latestCode(request, EMAIL));
    await page.getByTestId('code-submit').click();
    await page.waitForURL(`${CENTRAL}/daftar/usaha`);
    await expect(page.getByTestId('register-email')).toHaveText(EMAIL);
    await finishBusiness(page, SLUG_A);
    expect(page.url()).not.toContain('code=');
  });

  test('login dengan kode -> pemilih usaha -> PIN -> dashboard', async ({ browser, request }) => {
    const { context, page } = await loginToPicker(browser, request);
    await enterPin(page);
    await page.waitForURL(new RegExp(`${SLUG_A}\\.localhost:${PORTS.proxy}/app`));
    await context.close();
  });

  test('kode salah menampilkan galat dan tetap di langkah kode', async ({ page, request }) => {
    resetCodeLimits(EMAIL);
    await page.goto(`${CENTRAL}/masuk`);
    const before = await outboxCount(request, EMAIL);
    await page.locator('input[name="identifier"]').fill(EMAIL);
    await page.locator('input[name="password"]').fill(password);
    await page.getByTestId('password-login-submit').click();
    const code = await latestCode(request, EMAIL, before);
    await page.locator('input[name="code"]').fill(code === '000000' ? '111111' : '000000');
    await page.getByTestId('code-submit').click();
    await expect(page.getByText('Kode salah, kedaluwarsa, atau sudah dipakai.')).toBeVisible();
    await expect(page).toHaveURL(`${CENTRAL}/masuk`);
  });

  test('kirim ulang: tombol aktif setelah 60 detik, kode lama tidak berlaku, kode baru masuk', async ({ page, request }) => {
    test.setTimeout(150_000);
    resetCodeLimits(EMAIL);
    await page.goto(`${CENTRAL}/masuk`);
    const before = await outboxCount(request, EMAIL);
    await page.locator('input[name="identifier"]').fill(EMAIL);
    await page.locator('input[name="password"]').fill(password);
    await page.getByTestId('password-login-submit').click();
    const oldCode = await latestCode(request, EMAIL, before);
    await expect(page.getByTestId('code-resend')).toBeDisabled();
    await expect(page.getByTestId('code-resend')).toBeEnabled({ timeout: 75_000 });
    const afterFirst = await outboxCount(request, EMAIL);
    await page.getByTestId('code-resend').click();
    await expect(page.getByTestId('code-notice')).toContainText('Kode baru dikirim');
    const newCode = await latestCode(request, EMAIL, afterFirst);
    if (oldCode !== newCode) {
      await page.locator('input[name="code"]').fill(oldCode);
      await page.getByTestId('code-submit').click();
      await expect(page.getByText('Kode salah, kedaluwarsa, atau sudah dipakai.')).toBeVisible();
      await page.locator('input[name="code"]').fill('');
    }
    await page.locator('input[name="code"]').fill(newCode);
    await page.getByTestId('code-submit').click();
    await page.waitForURL(`${CENTRAL}/pilih-tenant`);
  });

  test('lupa password: kode + password baru, password lama ditolak, password baru masuk', async ({ page, request }) => {
    resetCodeLimits(EMAIL);
    await page.goto(`${CENTRAL}/lupa-password`);
    const before = await outboxCount(request, EMAIL);
    await page.locator('input[name="email"]').fill(EMAIL);
    await page.getByTestId('forgot-submit').click();
    await expect(page.getByTestId('code-form')).toBeVisible();
    await page.locator('input[name="code"]').fill(await latestCode(request, EMAIL, before));
    await page.locator('input[name="password"]').fill(NEW_PASSWORD);
    await page.locator('input[name="confirm"]').fill(NEW_PASSWORD);
    await page.getByTestId('code-submit').click();
    await expect(page.getByTestId('reset-done')).toBeVisible();

    await page.goto(`${CENTRAL}/masuk`);
    await page.locator('input[name="identifier"]').fill(EMAIL);
    await page.locator('input[name="password"]').fill(PASSWORD);
    await page.getByTestId('password-login-submit').click();
    await expect(page.getByTestId('login-error')).toHaveText('Email atau password salah.');
    password = NEW_PASSWORD;
    await page.locator('input[name="password"]').fill(password);
    await page.getByTestId('password-login-submit').click();
    await expect(page.getByTestId('code-form')).toBeVisible();
  });

  test('dua tenant: Tambah usaha dari pemilih, lalu pemilih menampilkan dua usaha', async ({ browser, request }) => {
    const first = await loginToPicker(browser, request);
    await first.page.getByTestId('add-tenant').click();
    await first.page.waitForURL(`${CENTRAL}/daftar/usaha`);
    await finishBusiness(first.page, SLUG_B);
    await first.context.close();

    const second = await loginToPicker(browser, request);
    await expect(second.page.getByTestId(`tenant-${SLUG_A}`)).toBeVisible();
    await expect(second.page.getByTestId(`tenant-${SLUG_B}`)).toBeVisible();
    await second.page.getByTestId(`tenant-${SLUG_B}`).click();
    await enterPin(second.page);
    await second.page.waitForURL(new RegExp(`${SLUG_B}\\.localhost:${PORTS.proxy}/app`));
    await second.context.close();
  });

  test('flag SELF_SIGNUP_ENABLED mati: /daftar 404', async ({ page }) => {
    const response = await page.goto(`http://localhost:${PORTS.webSignupOff}/daftar`);
    expect(response?.status()).toBe(404);
  });
});
