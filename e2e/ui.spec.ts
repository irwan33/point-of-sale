import { expect, test } from '@playwright/test';

test('TC-001 Root domain menampilkan landing page', async ({ page }) => {
  const response = await page.goto('http://localhost:3000/');
  expect(response?.status()).toBe(200);
  await expect(page.getByText('Saya pelanggan')).toBeVisible();
});

test('TC-002 Subdomain tenant menampilkan POS tenant', async ({ page }) => {
  const response = await page.goto('http://kopisore.localhost:3000/');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Kopi Sore' })).toBeVisible();
  await expect(page.getByText('Saya staf')).toBeVisible();
});

test('TC-003 Subdomain admin mengarah ke dashboard admin', async ({ page }) => {
  await page.goto('http://admin.localhost:3000/');
  await page.waitForURL(/\/(dashboard|login)/);
  expect(page.url()).toMatch(/\/(dashboard|login)/);
  if (page.url().includes('/login')) {
    await expect(page.getByRole('heading', { name: 'Admin Tenant' })).toBeVisible();
  }
});

test('TC-034 Cookie admin dipakai di host tenant', async ({ page, context }) => {
  await page.goto('http://admin.localhost:3000/login');
  await page.locator('input[type="email"]').fill(process.env.ADMIN_BOOTSTRAP_EMAIL ?? '');
  await page.locator('input[type="password"]').fill(process.env.ADMIN_BOOTSTRAP_PASSWORD ?? '');
  await page.getByRole('button', { name: 'Masuk' }).click();
  await page.waitForURL(/\/dashboard/);

  const cookies = await context.cookies();
  const adminCookie = cookies.find((cookie) => cookie.name === 'admin_session');
  expect(adminCookie).toBeTruthy();
  expect(adminCookie?.domain).toBe('admin.localhost');
  expect(adminCookie?.httpOnly).toBe(true);
  expect(adminCookie?.sameSite).toBe('Lax');

  const response = await page.goto('http://kopisore.localhost:3000/api/v1/admin/auth/me');
  expect(response?.status()).toBe(401);
});
