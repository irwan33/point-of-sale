import { expect, test } from '@playwright/test';
import { FEATURE_CODES, PLAN_CATALOG, type PlanCatalogEntry } from '@pos/shared';

const plans = PLAN_CATALOG as readonly PlanCatalogEntry[];

for (const width of [360, 1280]) {
  test(`hero, masalah, dan rate card tampil tanpa scroll horizontal pada ${width}px`, async ({ page }) => {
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
    await expect(
      page.getByRole('heading', { level: 2, name: 'Pilih paket sesuai tahap operasional kafe.' }),
    ).toBeVisible();
    await expect(page.locator('article[data-plan-code]')).toHaveCount(3);
    await expect(page.getByRole('table', { name: 'Perbandingan fitur' })).toBeVisible();
    await expect(page.getByText('Paling populer')).toBeVisible();

    for (const plan of plans) {
      for (const feature of FEATURE_CODES) {
        const cell = page.locator(
          `td[data-plan-code="${plan.code}"][data-feature-code="${feature}"]`,
        );
        const included = plan.features.includes(feature);
        await expect(cell).toHaveText(included ? '✓' : '—');
      }
    }

    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
  });
}
