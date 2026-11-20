import { expect, test } from '@playwright/test';

test('halaman root landing sudah dihapus', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(404);
});

test('halaman legal tetap tersedia', async ({ page }) => {
  const privacy = await page.goto('/legal/privacy');
  expect(privacy?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Kebijakan Privasi' })).toBeVisible();

  const terms = await page.goto('/legal/terms');
  expect(terms?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Syarat Layanan' })).toBeVisible();
});
