import { expect, test } from '@playwright/test';

for (const width of [360, 1280]) {
  test(`hero dan masalah tampil tanpa scroll horizontal pada ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');

    await expect(
      page.getByRole('heading', {
        level: 1,
        name: /Kasir yang rapi\. Stok yang jelas\. Untung yang terbaca\./,
      }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: /Coba trial/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Minta demo/ }).first()).toBeVisible();
    await expect(
      page.getByRole('heading', {
        level: 2,
        name: 'Kalau catatan tercecer, keputusan ikut tertunda.',
      }),
    ).toBeVisible();

    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
  });
}
