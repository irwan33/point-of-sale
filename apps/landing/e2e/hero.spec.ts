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
    if (width === 1280) {
      await expect(
        page.getByRole('banner').getByRole('link', { name: 'Masuk' }),
      ).toHaveAttribute('href', /\/login$/);
      await expect(
        page.getByRole('banner').getByRole('link', { name: 'Minta demo' }),
      ).toHaveAttribute('href', /wa\.me\/NOMOR_TELEPON$/);
    }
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

test('hamburger membuka dan menutup menu dengan Escape di 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');

  const toggle = page.locator('button[aria-controls="mobile-navigation"]');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-label', 'Buka menu');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#mobile-navigation')).toBeVisible();
  await expect(page.locator('#mobile-navigation a').first()).toBeFocused();
  await expect(
    page.locator('#mobile-navigation').getByRole('link', { name: 'Masuk' }),
  ).toHaveAttribute('href', /\/login$/);
  await expect(
    page.locator('#mobile-navigation').getByRole('link', { name: 'Minta demo' }),
  ).toHaveAttribute('href', /wa\.me\/NOMOR_TELEPON$/);

  await toggle.click();
  await expect(page.locator('#mobile-navigation')).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-label', 'Buka menu');
  await expect(toggle).toBeFocused();

  await toggle.click();
  await expect(page.locator('#mobile-navigation')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#mobile-navigation')).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-label', 'Buka menu');
  await expect(toggle).toBeFocused();
});

test('reduced-motion mematikan animasi berjalan', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');

  const runningAnimations = await page.evaluate(() =>
    Array.from(document.querySelectorAll('*')).filter((element) => {
      const style = getComputedStyle(element);
      return (
        style.animationName !== 'none' &&
        style.animationPlayState === 'running' &&
        Number.parseFloat(style.animationDuration) > 0
      );
    }).length,
  );

  expect(runningAnimations).toBe(0);
});
