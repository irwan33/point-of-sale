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

const newsletterEnabled = process.env.NEWSLETTER_ENABLED === 'true';

test('footer tiga kolom di 1280px dan bertumpuk di 360px', async ({ page }) => {
  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const footer = page.getByRole('contentinfo');
    await expect(footer).toBeVisible();
    const boxes = await Promise.all(
      ['Produk', 'Info', 'Kontak'].map(async (name) => {
        const heading = footer.getByRole('heading', { name });
        return heading.boundingBox();
      }),
    );
    if (boxes.some((box) => box === null)) throw new Error('Kolom footer tidak lengkap.');
    if (width >= 1024) {
      expect(boxes[0]!.y).toBeCloseTo(boxes[1]!.y, 0);
      expect(boxes[1]!.y).toBeCloseTo(boxes[2]!.y, 0);
      expect(boxes[0]!.x).toBeLessThan(boxes[1]!.x);
    } else {
      expect(boxes[0]!.y).toBeLessThan(boxes[1]!.y);
      expect(boxes[1]!.y).toBeLessThan(boxes[2]!.y);
    }
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
  }
});

test('tautan footer mengarah ke tujuan yang benar', async ({ page }) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('link', { name: 'Fitur' })).toHaveAttribute('href', '#fitur');
  await expect(footer.getByRole('link', { name: 'Harga' })).toHaveAttribute('href', '#harga');
  await expect(footer.getByRole('link', { name: 'FAQ' })).toHaveAttribute('href', '#faq');
  await expect(footer.getByRole('link', { name: 'Kebijakan privasi' }).first()).toHaveAttribute(
    'href',
    '/legal/privacy',
  );
  await expect(footer.getByRole('link', { name: 'Syarat layanan' })).toHaveAttribute(
    'href',
    '/legal/terms',
  );
  await expect(footer.getByRole('link', { name: 'Minta demo' })).toHaveAttribute(
    'href',
    'https://wa.me/NOMOR_TELEPON',
  );
  await expect(footer.getByRole('link', { name: 'EMAIL_ANDA' })).toHaveAttribute(
    'href',
    'mailto:EMAIL_ANDA',
  );
  await expect(footer.getByRole('link', { name: 'WhatsApp' }).first()).toHaveAttribute(
    'href',
    'https://wa.me/NOMOR_TELEPON',
  );
  await expect(footer.getByRole('link', { name: 'Masuk' })).toHaveAttribute(
    'href',
    'https://app.lokadigital.com/login',
  );
});

test('flag newsletter mati: form tidak ada dan WhatsApp tampil', async ({ page }) => {
  test.skip(newsletterEnabled, 'Dijalankan pada build dengan flag mati.');
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await expect(footer.locator('form')).toHaveCount(0);
  await expect(footer.getByRole('link', { name: 'WhatsApp' })).toBeVisible();
});

test('flag newsletter aktif: validasi, persetujuan, honeypot, dan rate limit', async ({ page }) => {
  test.skip(!newsletterEnabled, 'Dijalankan pada build dengan flag aktif.');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  const form = footer.locator('form');
  await expect(form).toBeVisible();
  const email = form.getByLabel('Email Anda');
  const consent = form.locator('input[type="checkbox"]');
  const submit = form.getByRole('button', { name: 'Berlangganan' });
  const status = form.locator('[role="status"][aria-live="polite"]');

  await email.fill('bukan-email');
  await consent.check();
  await submit.click();
  await expect(status).toHaveText(/valid/);

  await email.fill(`e2e-${Date.now()}@example.com`);
  await consent.uncheck();
  await expect(submit).toBeDisabled();

  await consent.check();
  await submit.focus();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText(/Terima kasih/);
  const successMessage = await status.innerText();

  const duplicateEmail = `e2e-dup-${Date.now()}@example.com`;
  for (let index = 0; index < 2; index += 1) {
    await email.fill(duplicateEmail);
    await consent.check();
    await submit.click();
    await expect(status).toHaveText(successMessage);
  }

  const honeypotEmail = `e2e-honeypot-${Date.now()}@example.com`;
  await email.fill(honeypotEmail);
  await form.locator('input[name="website"]').fill('https://bot.example');
  await consent.check();
  await submit.click();
  await expect(status).toHaveText(/Belum dapat/);

  let rateLimited = false;
  for (let index = 0; index < 8 && !rateLimited; index += 1) {
    await form.locator('input[name="website"]').fill('');
    await email.fill(`e2e-rate-${index}-${Date.now()}@example.com`);
    await consent.check();
    await submit.click();
    await page.waitForTimeout(120);
    rateLimited = (await status.innerText()).includes('Belum dapat');
  }
  expect(rateLimited).toBe(true);
});
