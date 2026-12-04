import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

import { CENTRAL, PORTS, tenantUrl } from './stack/ports';

/** Database E2E sama dengan yang direset stack/api.mts: DATABASE_URL root dengan nama pos_e2e_test. */
function rootEnv(name: string): string {
  const line = readFileSync(resolve(__dirname, '../../.env'), 'utf8')
    .split('\n')
    .find((entry) => entry.startsWith(`${name}=`));
  return (process.env[name] ?? line?.slice(name.length + 1) ?? '').replace(/^["']|["']$/g, '');
}

function e2eDatabaseUrl(): string {
  const url = new URL(rootEnv('DATABASE_URL'));
  url.pathname = '/pos_e2e_test';
  url.search = '';
  return url.toString();
}
const DB_URL = e2eDatabaseUrl();

test.describe.configure({ mode: 'serial' });

const PIN = '7395';
const STAFF_PIN = '8524';
const OWNER = { sub: `e2e-owner-${randomUUID()}`, email: `owner-${randomUUID().slice(0, 8)}@example.com` };
const SLUG_A = `usaha-${randomUUID().slice(0, 6)}`;
const SLUG_B = `cabang-${randomUUID().slice(0, 6)}`;
let ipCounter = 0;

function sql(query: string): string {
  return execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-tAc', query]).toString().trim();
}

async function control(input: Record<string, unknown>) {
  const response = await fetch(`http://127.0.0.1:${PORTS.oidcControl}/control`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  expect(response.status).toBe(204);
}

const useIdentity = (identity: { sub: string; email: string }, extra: Record<string, unknown> = {}) =>
  control({ claims: { sub: identity.sub, email: identity.email, emailVerified: true }, ...extra });

/** Konteks baru per langkah: cookie kosong dan IP berbeda agar batas laju per IP tidak saling memengaruhi. */
async function fresh(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    extraHTTPHeaders: { 'x-forwarded-for': `10.77.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}` },
  });
  return { context, page: await context.newPage() };
}

function expectCleanTenantUrl(page: Page, slug: string, secrets: string[] = []) {
  const url = new URL(page.url());
  expect(url.host).toBe(`${slug}.localhost:${PORTS.proxy}`);
  expect(url.pathname.startsWith('/app/')).toBe(true);
  expect(url.search).toBe('');
  for (const secret of [...secrets, 'code=', 'state=', 'token', OWNER.sub]) expect(page.url()).not.toContain(secret);
}

async function expectAuthError(page: Page, reason: string, title: string) {
  await page.waitForURL((url) => url.pathname === '/auth/error');
  const url = new URL(page.url());
  expect([...url.searchParams.keys()]).toEqual(['alasan']);
  expect(url.searchParams.get('alasan')).toBe(reason);
  await expect(page.getByTestId('auth-error-title')).toHaveText(title);
}

async function expectNoSession(context: BrowserContext) {
  const names = (await context.cookies()).map((cookie) => cookie.name);
  expect(names).not.toContain('tenant_session');
  expect(names).not.toContain('tenant_refresh');
}

async function waitForTenantHome(page: Page, slug: string) {
  await page.waitForURL((url) => url.host === `${slug}.localhost:${PORTS.proxy}` && url.pathname.startsWith('/app/'));
}

/** Wizard: Langkah 1 (akun) selesai, Langkah 2 data usaha, Langkah 3 pilih paket (tanpa pilihan bawaan). */
async function fillRegistration(page: Page, slug: string, name: string, plan: 'BASIC' | 'USAHA' = 'USAHA', email = OWNER.email) {
  const currentStep = page.getByTestId('wizard-steps').locator('[aria-current="step"]');
  await page.waitForURL(`${CENTRAL}/daftar/usaha`);
  await expect(page.getByTestId('register-email')).toHaveText(email);
  await expect(page.getByTestId('wizard-step-1')).toContainText('Langkah 1 dari 3');
  await expect(page.getByTestId('wizard-step-1')).toContainText('selesai');
  await expect(currentStep).toContainText('Langkah 2 dari 3');
  await page.getByLabel('Nama usaha').fill(name);
  await page.getByLabel('Alamat URL').fill(slug);
  await expect(page.getByTestId('slug-status')).toHaveAttribute('data-available', 'true');
  await page.getByLabel('PIN pemilik (4 digit)').fill(PIN);
  await page.getByLabel('Konfirmasi PIN').fill(PIN);
  await page.getByLabel(/Saya menyetujui/).check();
  await page.getByLabel(/Saya bukan robot/).check();
  await page.getByRole('button', { name: 'Lanjut ke pilih paket' }).click();
  await expect(currentStep).toContainText('Langkah 3 dari 3');
  await expect(page.getByRole('button', { name: 'Buat usaha' })).toBeDisabled();
  await expect(page.getByTestId('plan-selected')).toHaveCount(0);
  await page.getByTestId(`plan-card-${plan}`).click();
  await expect(page.getByTestId(`plan-card-${plan}`)).toContainText('Dipilih');
  expect(page.url()).not.toContain(PIN);
  await page.getByRole('button', { name: 'Buat usaha' }).click();
  await waitForTenantHome(page, slug);
}

/** Langkah PIN di pemilih usaha pusat (usaha dan peran sudah terpilih). */
async function enterPickerPin(page: Page, pin = PIN) {
  await page.waitForURL((url) => url.origin === CENTRAL && url.pathname === '/pilih-tenant');
  await expect(page.getByTestId('login-steps').locator('[aria-current="step"]')).toContainText('PIN');
  for (const digit of pin) await page.getByRole('button', { name: digit, exact: true }).click();
}

/** Tombol Google di halaman login tenant -> pemilih pusat (usaha terpilih dari ?usaha=) -> PIN -> dashboard. */
async function googleLoginToTenant(browser: Browser, slug: string, pin = PIN) {
  const session = await fresh(browser);
  await session.page.goto(tenantUrl(slug, '/login'));
  await session.page.getByTestId('google-button').click();
  await session.page.waitForURL(`${CENTRAL}/pilih-tenant?usaha=${slug}`);
  await enterPickerPin(session.page, pin);
  await waitForTenantHome(session.page, slug);
  return session;
}

test('daftar dengan Google -> tenant terbentuk -> handoff -> subdomain tenant -> PIN bekerja -> login lagi dengan Google', async ({ browser }) => {
  await useIdentity(OWNER);
  const { context, page } = await fresh(browser);
  await page.goto(`http://localhost:${PORTS.landing}/`);
  await page.getByTestId('signup-button').click();
  await page.waitForURL(`${CENTRAL}/daftar`);
  await page.getByTestId('google-button').click();

  await page.waitForURL(`${CENTRAL}/daftar/usaha`);
  const central = await context.cookies();
  const oauth = central.find((cookie) => cookie.name === 'google_oauth');
  expect(oauth).toMatchObject({ domain: 'localhost', path: '/api/v1/auth/google/callback', httpOnly: true, sameSite: 'Lax' });
  expect(central.find((cookie) => cookie.name === 'registration_draft')).toMatchObject({
    domain: 'localhost',
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
  });

  await fillRegistration(page, SLUG_A, 'Usaha E2E');
  expectCleanTenantUrl(page, SLUG_A);
  const session = (await context.cookies()).find((cookie) => cookie.name === 'tenant_session');
  expect(session).toMatchObject({ domain: `${SLUG_A}.localhost`, httpOnly: true, sameSite: 'Lax' });
  expect((await context.cookies()).filter((cookie) => cookie.domain.startsWith('.'))).toEqual([]);
  expect(sql(`SELECT status FROM tenants WHERE slug = '${SLUG_A}'`)).toBe('TRIAL');
  await context.close();

  const pin = await fresh(browser);
  await pin.page.goto(tenantUrl(SLUG_A, '/login'));
  await pin.page.getByText(OWNER.email, { exact: true }).click();
  for (const digit of PIN) await pin.page.getByRole('button', { name: digit, exact: true }).click();
  await waitForTenantHome(pin.page, SLUG_A);
  await pin.context.close();

  const again = await googleLoginToTenant(browser, SLUG_A);
  expectCleanTenantUrl(again.page, SLUG_A);
  await again.context.close();
});

test('dua tenant -> pemilih tenant', async ({ browser }) => {
  await useIdentity(OWNER);
  const register = await fresh(browser);
  await register.page.goto(`${CENTRAL}/daftar`);
  await register.page.getByTestId('google-button').click();
  await fillRegistration(register.page, SLUG_B, 'Cabang E2E');
  await register.context.close();

  const { context, page } = await fresh(browser);
  await page.goto(`${CENTRAL}/api/v1/auth/google/start?mode=LOGIN`);
  await page.waitForURL(`${CENTRAL}/pilih-tenant`);
  expect((await context.cookies(CENTRAL)).find((cookie) => cookie.name === 'tenant_picker')).toMatchObject({
    domain: 'localhost',
    httpOnly: true,
    sameSite: 'Lax',
  });
  await expect(page.getByTestId('tenant-list').getByRole('listitem')).toHaveCount(2);
  await expect(page.getByTestId(`tenant-${SLUG_A}`)).toContainText('Pemilik');
  await expect(page.getByTestId(`tenant-${SLUG_B}`)).toContainText('Pemilik');
  await page.getByTestId(`tenant-${SLUG_B}`).click();
  await enterPickerPin(page);
  await waitForTenantHome(page, SLUG_B);
  expectCleanTenantUrl(page, SLUG_B);
  await context.close();
});

test('landing -> Masuk -> Google -> pilih usaha -> PIN salah lalu benar -> dashboard -> ganti usaha -> PIN -> usaha lain', async ({ browser }) => {
  await useIdentity(OWNER);
  const { context, page } = await fresh(browser);
  await page.goto(tenantUrl(SLUG_A, '/app/home'));
  await page.waitForURL((url) => url.pathname === '/login');

  await page.goto(`http://localhost:${PORTS.landing}/`);
  await page.getByTestId('login-button').click();
  await page.waitForURL(`${CENTRAL}/masuk`);
  await expect(page.getByTestId('login-steps').locator('[aria-current="step"]')).toContainText('Akun');
  await page.getByTestId('google-button').click();
  await page.waitForURL(`${CENTRAL}/pilih-tenant`);
  await expect(page.getByTestId('picker-email')).toHaveText(OWNER.email);
  await expect(page.getByTestId(`tenant-${SLUG_A}`)).toContainText('Pemilik · 1 outlet');
  await page.getByTestId(`tenant-${SLUG_A}`).click();

  await enterPickerPin(page, '8406');
  await expect(page.getByTestId('pin-error')).toHaveText('PIN salah. Coba lagi.');
  await expectNoSession(context);
  for (const digit of PIN) await page.getByRole('button', { name: digit, exact: true }).click();
  await waitForTenantHome(page, SLUG_A);
  expectCleanTenantUrl(page, SLUG_A);
  // Masuk lagi ke /masuk setelah pemilih dipakai: cookie pemilih sudah dihapus, jadi kembali ke langkah Google.
  expect((await context.cookies(CENTRAL)).find((cookie) => cookie.name === 'tenant_picker')).toBeUndefined();

  await page.getByTestId('switch-tenant').click();
  await page.waitForURL(`${CENTRAL}/pilih-tenant?dari=${SLUG_A}`);
  await expect(page.getByTestId(`tenant-${SLUG_A}`)).toContainText('Saat ini');
  await page.getByTestId(`tenant-${SLUG_B}`).click();
  await enterPickerPin(page);
  await waitForTenantHome(page, SLUG_B);
  const me = await page.evaluate(async () => (await (await fetch('/api/v1/auth/me')).json()).data);
  expect(me.role).toBe('OWNER');
  await context.close();
});

test('password: atur di Akun saya -> keluar -> masuk dengan username -> usaha -> PIN -> lupa password -> atur ulang -> masuk dengan email', async ({ browser }) => {
  await useIdentity(OWNER);
  const username = `e2e-${randomUUID().slice(0, 8)}`;
  const password = 'rahasia-kuat-2026';
  const owner = await googleLoginToTenant(browser, SLUG_A);
  await owner.page.goto(tenantUrl(SLUG_A, '/app/settings'));
  await owner.page.getByRole('tab', { name: 'Akun saya' }).click();
  await expect(owner.page.getByTestId('account-password-status')).toHaveText('Belum diatur');
  const form = owner.page.getByTestId('account-password-form');
  await form.locator('input[name="username"]').fill(username);
  await form.locator('input[name="password"]').fill(password);
  await form.locator('input[name="confirm"]').fill(password);
  await owner.page.getByTestId('account-password-submit').click();
  await expect(owner.page.getByTestId('account-password-notice')).toHaveText('Password tersimpan.');
  await expect(owner.page.getByTestId('account-password-status')).toHaveText('Aktif');
  await owner.page.getByRole('button', { name: 'Keluar' }).click();
  await owner.page.waitForURL((url) => url.pathname === '/login');
  await owner.context.close();

  const { context, page } = await fresh(browser);
  await page.goto(`${CENTRAL}/masuk`);
  await page.locator('input[name="identifier"]').fill(username);
  await page.locator('input[name="password"]').fill('password-salah-1');
  await page.getByTestId('password-login-submit').click();
  await expect(page.getByTestId('login-error')).toHaveText('Username/email atau password salah.');
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: 'Tampilkan password' }).click();
  await expect(page.locator('input[name="password"]')).toHaveAttribute('type', 'text');
  await page.getByTestId('password-login-submit').click();
  await page.waitForURL(`${CENTRAL}/pilih-tenant`);
  await expect(page.getByTestId('tenant-list').getByRole('listitem')).toHaveCount(2);
  await page.getByTestId(`tenant-${SLUG_A}`).click();
  await enterPickerPin(page);
  await waitForTenantHome(page, SLUG_A);
  await context.close();

  const forgot = await fresh(browser);
  await forgot.page.goto(`${CENTRAL}/masuk`);
  await forgot.page.getByRole('link', { name: 'Lupa password?' }).click();
  await forgot.page.waitForURL(`${CENTRAL}/lupa-password`);
  await forgot.page.locator('input[name="email"]').fill(OWNER.email);
  await forgot.page.getByRole('button', { name: 'Kirim tautan' }).click();
  await expect(forgot.page.getByTestId('forgot-sent')).toBeVisible();
  const outbox = (await (await fetch(`${CENTRAL}/api/v1/dev/outbox`)).json()).data.messages as Array<{ to: string; text: string }>;
  const link = outbox.filter((message) => message.to === OWNER.email).at(-1)!.text.match(/http\S+atur-ulang-password\/\S+/)![0];
  const reset = await forgot.page.goto(link);
  expect(reset?.headers()['referrer-policy']).toBe('no-referrer');
  await forgot.page.locator('input[name="password"]').fill('password-baru-2027');
  await forgot.page.locator('input[name="confirm"]').fill('password-baru-2027');
  await forgot.page.getByRole('button', { name: 'Simpan password' }).click();
  await expect(forgot.page.getByTestId('reset-done')).toBeVisible();

  await forgot.page.goto(`${CENTRAL}/masuk`);
  await forgot.page.locator('input[name="identifier"]').fill(OWNER.email);
  await forgot.page.locator('input[name="password"]').fill('password-baru-2027');
  await forgot.page.getByTestId('password-login-submit').click();
  await forgot.page.waitForURL(`${CENTRAL}/pilih-tenant`);
  await forgot.context.close();
});

async function createInvitation(owner: Page, email: string, existingStaffId?: string) {
  // Panggilan dari halaman pemilik (same-origin, cookie sesi host-only), seperti dashboard.
  const result = await owner.evaluate(async ({ inviteEmail, staffId, staffPin }) => {
    const post = (url: string, body: unknown) =>
      fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    let id = staffId;
    let staffStatus = 200;
    if (!id) {
      const staff = await post('/api/v1/staff', { name: `Manajer ${Math.random().toString(36).slice(2, 6)}`, role: 'MANAGER', pin: staffPin });
      staffStatus = staff.status;
      id = (await staff.json()).data?.id;
    }
    const invitation = await post(`/api/v1/staff/${id}/google-invitations`, { email: inviteEmail });
    return { staff: staffStatus, staffId: id as string, invitation: invitation.status, body: await invitation.json() };
  }, { inviteEmail: email, staffId: existingStaffId, staffPin: STAFF_PIN });
  expect(result.staff).toBe(200);
  expect(result.invitation).toBe(200);
  const url = result.body.data.url as string;
  expect(url.startsWith(`${CENTRAL}/undangan/`)).toBe(true);
  return { url, staffId: result.staffId };
}

// Undangan memakai tenant hasil pendaftaran mandiri (Starter: OWNER + 1 staf); tanpa penautan lewat SQL.
test('daftar dengan password -> wizard -> Basic -> kasir tanpa respons 402 dan tanpa endpoint stok', async ({ browser }) => {
  const key = randomUUID().slice(0, 8);
  const slug = `basic-${key}`;
  const email = `basic-${key}@example.com`;
  const { context, page } = await fresh(browser);
  await page.goto(`${CENTRAL}/daftar`);
  await page.locator('input[name="username"]').fill(`basic${key}`);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill('rahasia-kuat-2026');
  await page.locator('input[name="confirm"]').fill('rahasia-kuat-2026');
  await page.getByTestId('register-account-submit').click();
  await fillRegistration(page, slug, 'Usaha Basic E2E', 'BASIC', email);
  expect(sql(`SELECT p.code FROM subscriptions s JOIN plans p ON p.id = s.plan_id JOIN tenants t ON t.id = s.tenant_id WHERE t.slug = '${slug}'`)).toBe('BASIC');
  expect(sql(`SELECT status FROM tenants WHERE slug = '${slug}'`)).toBe('TRIAL');

  const responses: Array<{ url: string; status: number }> = [];
  page.on('response', (response) => {
    if (response.url().includes('/api/v1/')) responses.push({ url: response.url(), status: response.status() });
  });
  await page.goto(tenantUrl(slug, '/app/pos'));
  await expect(page.getByText('Order detail')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const nav = page.getByRole('navigation');
  for (const label of ['Inventory', 'Meja & QR', 'Website']) await expect(nav.getByText(label, { exact: true })).toHaveCount(0);
  expect(responses.filter((item) => item.status === 402)).toEqual([]);
  expect(responses.filter((item) => /\/(ingredients|stock-movements|modifiers|tables)/.test(item.url))).toEqual([]);
  expect(responses.some((item) => item.url.includes('/api/v1/products'))).toBe(true);
  await context.close();
});

test.describe('undangan staf', () => {
  let ownerA: { context: BrowserContext; page: Page };
  let ownerB: { context: BrowserContext; page: Page };
  let spareStaffB = '';
  let spareEmailB = '';
  let usedUrl = '';

  test.beforeAll(async ({ browser }) => {
    await useIdentity(OWNER);
    ownerA = await googleLoginToTenant(browser, SLUG_A);
    ownerB = await googleLoginToTenant(browser, SLUG_B);
  });
  test.afterAll(async () => {
    await ownerA.context.close();
    await ownerB.context.close();
  });

  test('undangan: tenant baru -> tambah staf -> undangan -> terima dengan Google lain -> staf login dengan Google', async ({ browser }) => {
    const invitee = { sub: `e2e-invitee-${randomUUID()}`, email: `rina-${randomUUID().slice(0, 6)}@example.com` };
    usedUrl = (await createInvitation(ownerA.page, invitee.email)).url;
    await useIdentity(invitee);
    const { context, page } = await fresh(browser);
    const response = await page.goto(usedUrl);
    expect(response?.headers()['referrer-policy']).toBe('no-referrer');
    expect(response?.headers()['cache-control']).toContain('no-store');
    expect(response?.headers()['content-security-policy']).not.toMatch(/https?:/);
    expect(await page.locator('script[src]').evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLScriptElement).src).filter((src) => !src.startsWith(location.origin)),
    )).toEqual([]);
    await expect(page.getByTestId('invitation-tenant')).toHaveText('Usaha E2E');
    await expect(page.getByTestId('invitation-email')).toHaveText(invitee.email);
    await expect(page.getByTestId('invitation-staff')).toContainText('Manajer');
    await page.getByTestId('invitation-confirm').click();
    await waitForTenantHome(page, SLUG_A);
    expectCleanTenantUrl(page, SLUG_A, [invitee.sub]);
    await context.close();

    const login = await googleLoginToTenant(browser, SLUG_A, STAFF_PIN);
    expectCleanTenantUrl(login.page, SLUG_A, [invitee.sub]);
    const me = await login.page.evaluate(async () => (await (await fetch('/api/v1/auth/me')).json()).data);
    expect(me.role).toBe('MANAGER');
    await login.context.close();
  });

  test('undangan: email tidak cocok menampilkan galat', async ({ browser }) => {
    spareEmailB = `diundang-${randomUUID().slice(0, 6)}@example.com`;
    const created = await createInvitation(ownerB.page, spareEmailB);
    spareStaffB = created.staffId;
    const url = created.url;
    await useIdentity({ sub: `e2e-other-${randomUUID()}`, email: `lain-${randomUUID().slice(0, 6)}@example.com` });
    const { context, page } = await fresh(browser);
    await page.goto(url);
    await page.getByTestId('invitation-confirm').click();
    await expectAuthError(page, 'tautan_tidak_valid', 'Tautan tidak valid');
    await expectNoSession(context);
    await context.close();
  });

  test('undangan: kedaluwarsa menampilkan galat', async ({ browser }) => {
    // Staf cadangan B (batas Starter) diundang ulang dengan email yang sama; undangan baru membatalkan yang lama.
    const { url } = await createInvitation(ownerB.page, spareEmailB, spareStaffB);
    const token = new URL(url).pathname.split('/').pop() ?? '';
    const hash = createHash('sha256').update(token).digest('hex');
    expect(sql(`WITH updated AS (UPDATE staff_invitations SET expires_at = now() - interval '1 minute' WHERE token_hash = '${hash}' RETURNING 1) SELECT count(*) FROM updated`)).toBe('1');
    const { context, page } = await fresh(browser);
    await page.goto(url);
    await expect(page.getByTestId('invitation-invalid')).toContainText('Tautan tidak valid');
    await expect(page.getByTestId('invitation-confirm')).toHaveCount(0);
    await context.close();
  });

  test('undangan: dipakai dua kali menampilkan galat', async ({ browser }) => {
    expect(usedUrl).not.toBe('');
    const { context, page } = await fresh(browser);
    await page.goto(usedUrl);
    await expect(page.getByTestId('invitation-invalid')).toContainText('Tautan tidak valid');
    const token = new URL(usedUrl).pathname.split('/').pop() ?? '';
    await page.goto(`${CENTRAL}/api/v1/auth/google/start?mode=INVITE&invitation=${token}`);
    await expectAuthError(page, 'tautan_tidak_valid', 'Tautan tidak valid');
    await expectNoSession(context);
    await context.close();
  });
});

test('akun: OWNER seed login PIN -> tautkan Google lewat tombol -> keluar -> login dengan Google', async ({ browser }) => {
  const seedOwner = { sub: `e2e-seed-owner-${randomUUID()}`, email: `pemilik-${randomUUID().slice(0, 6)}@example.com` };
  await useIdentity(seedOwner);
  const { context, page } = await fresh(browser);
  await page.goto(tenantUrl('kopisore', '/login'));
  await page.locator('b', { hasText: /^Pemilik$/ }).click();
  for (const digit of rootEnv('SEED_OWNER_PIN')) await page.getByRole('button', { name: digit, exact: true }).click();
  await waitForTenantHome(page, 'kopisore');

  await page.goto(tenantUrl('kopisore', '/app/settings'));
  await page.getByRole('tab', { name: 'Akun saya' }).click();
  await expect(page.getByTestId('google-link-status')).toHaveText('Belum tertaut');
  await page.getByTestId('google-link-input').fill(seedOwner.email);
  await page.getByTestId('google-link-button').click();
  await page.waitForURL((url) => url.origin === CENTRAL && url.pathname.startsWith('/undangan/'));
  await expect(page.getByTestId('invitation-email')).toHaveText(seedOwner.email);
  await page.getByTestId('invitation-confirm').click();
  await waitForTenantHome(page, 'kopisore');

  await page.goto(tenantUrl('kopisore', '/app/settings'));
  await page.getByRole('tab', { name: 'Akun saya' }).click();
  await expect(page.getByTestId('google-link-status')).toHaveText('Tertaut');
  await expect(page.getByTestId('google-link-email')).toHaveText(seedOwner.email);
  await page.getByRole('button', { name: 'Keluar' }).click();
  await page.waitForURL((url) => url.pathname === '/login');
  await context.close();

  const google = await googleLoginToTenant(browser, 'kopisore', rootEnv('SEED_OWNER_PIN'));
  expectCleanTenantUrl(google.page, 'kopisore', [seedOwner.sub]);
  const me = await google.page.evaluate(async () => (await (await fetch('/api/v1/auth/me')).json()).data);
  expect(me.role).toBe('OWNER');
  expect(me.name).toBe('Pemilik');
  await google.context.close();
});

test.describe('negatif', () => {
  test.afterEach(async () => control({}));

  for (const [name, input, reason, title] of [
    ['state salah', { authorize: { state: 'state-palsu' } }, 'sesi_kedaluwarsa', 'Sesi kedaluwarsa'],
    ['nonce salah', { tokenOverrides: { nonce: 'nonce-palsu' } }, 'login_gagal', 'Login gagal'],
    ['email_verified false', { tokenOverrides: { emailVerified: false } }, 'email_belum_terverifikasi', 'Email belum terverifikasi'],
    ['login dibatalkan di Google', { authorize: { error: 'access_denied' } }, 'login_dibatalkan', 'Login dibatalkan'],
  ] as const) {
    test(`negatif: ${name}`, async ({ browser }) => {
      await useIdentity(OWNER, input);
      const { context, page } = await fresh(browser);
      await page.goto(`${CENTRAL}/api/v1/auth/google/start?mode=LOGIN`);
      await expectAuthError(page, reason, title);
      expect(page.url()).not.toContain(OWNER.sub);
      await expectNoSession(context);
      await context.close();
    });
  }

  test('negatif: kode handoff dipakai dua kali', async ({ browser }) => {
    await useIdentity(OWNER);
    const first = await fresh(browser);
    let handoff = '';
    first.page.on('request', (request) => {
      if (request.url().includes('/api/v1/auth/google/handoff?code=')) handoff = request.url();
    });
    await first.page.goto(tenantUrl(SLUG_A, '/login'));
    await first.page.getByTestId('google-button').click();
    await enterPickerPin(first.page);
    await waitForTenantHome(first.page, SLUG_A);
    expect(handoff).not.toBe('');
    await first.context.close();

    const replay = await fresh(browser);
    await replay.page.goto(handoff);
    await expectAuthError(replay.page, 'tautan_tidak_valid', 'Tautan tidak valid');
    expect(new URL(replay.page.url()).host).toBe(`${SLUG_A}.localhost:${PORTS.proxy}`);
    await expectNoSession(replay.context);
    await replay.context.close();
  });

  test('negatif: tujuan redirect asing', async ({ browser }) => {
    // URL callback dimanipulasi dengan tujuan asing (return_url dan redirect_uri).
    await useIdentity(OWNER, { authorize: { extraParams: { return_url: 'https://evil.example/', redirect_uri: 'https://evil.example/cb' } } });
    const { context, page } = await fresh(browser);
    await page.goto(`${CENTRAL}/api/v1/auth/google/start?mode=LOGIN`);
    await expectAuthError(page, 'login_gagal', 'Login gagal');
    expect(new URL(page.url()).host).toBe(`localhost:${PORTS.proxy}`);
    await expectNoSession(context);
    await context.close();
  });
});

test('flag dimatikan: /daftar 404 dan tombol tidak ada di landing', async ({ browser }) => {
  const { context, page } = await fresh(browser);
  for (const path of ['/daftar', '/daftar/usaha']) {
    const response = await page.goto(`http://localhost:${PORTS.webSignupOff}${path}`);
    expect(response?.status()).toBe(404);
    await expect(page.getByTestId('google-button')).toHaveCount(0);
  }
  await page.goto(`http://localhost:${PORTS.landingSignupOff}/`);
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.getByTestId('signup-button')).toHaveCount(0);
  await expect(page.getByTestId('navbar-signup')).toHaveCount(0);

  const on = await page.goto(`${CENTRAL}/daftar`);
  expect(on?.status()).toBe(200);
  await expect(page.getByTestId('google-button')).toHaveText('Daftar dengan Google');
  await page.goto(`http://localhost:${PORTS.landing}/`);
  await expect(page.getByTestId('signup-button')).toHaveAttribute('href', `${CENTRAL}/daftar`);
  await expect(page.getByTestId('navbar-signup')).toHaveAttribute('href', `${CENTRAL}/daftar`);
  await context.close();
});
