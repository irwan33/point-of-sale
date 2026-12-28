import { expect, test } from '@playwright/test';
import { signupPlanCards } from '@pos/shared';

import { pricingContent } from '../content/pricing';
import { faqContent, featuresContent, stepsContent, testimonialsContent } from '../content/sections';

const cards = signupPlanCards();

for (const width of [360, 1280]) {
  test(`hero, fitur, cara kerja, testimoni, dan harga tampil tanpa scroll horizontal pada ${width}px`, async ({ page }) => {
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
      ).toHaveAttribute('href', /\/masuk$/);
      await expect(
        page.getByRole('banner').getByRole('link', { name: 'Minta demo' }),
      ).toHaveAttribute('href', /wa\.me\/NOMOR_TELEPON$/);
    }
    await expect(page.getByRole('link', { name: /Minta demo/ }).first()).toBeVisible();
    for (const title of [featuresContent.title, stepsContent.title, ...(testimonialsContent.show ? [testimonialsContent.title] : [])]) {
      await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
    }
    await expect(page.locator('article[data-feature]')).toHaveCount(6);
    await expect(page.getByRole('heading', { level: 2, name: pricingContent.title })).toBeVisible();
    // Dua kartu setara, Basic lalu Expert, dari konfigurasi paket; Starter/Growth/Pro tidak dijual di landing.
    await expect(page.locator('article[data-plan-code]')).toHaveCount(2);
    await expect(page.locator('article[data-plan-code="STARTER"], article[data-plan-code="GROWTH"], article[data-plan-code="PRO"]')).toHaveCount(0);
    for (const card of cards) {
      const article = page.locator(`article[data-plan-code="${card.code}"]`);
      await expect(article.getByRole('heading', { level: 3 })).toHaveText(card.name);
      await expect(page.getByTestId(`plan-price-${card.code}`)).toContainText(card.priceText);
      await expect(article.getByText(pricingContent.trialLabel(card.trialDays), { exact: true })).toBeVisible();
      for (const item of card.highlights) await expect(article.getByText(item, { exact: true })).toBeVisible();
    }

    await expect(page.getByRole('table')).toHaveCount(0);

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
  ).toHaveAttribute('href', /\/masuk$/);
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
  await expect(footer.getByRole('link', { name: 'Masuk' })).toHaveAttribute('href', /\/masuk$/);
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

test('fitur: enam kartu dengan judul dari konten', async ({ page }) => {
  await page.goto('/');
  const section = page.locator('#fitur');
  await expect(section.getByRole('heading', { level: 2, name: featuresContent.title })).toBeVisible();
  const cards = section.locator('article[data-feature]');
  await expect(cards).toHaveCount(6);
  for (const card of Object.values(featuresContent.cards)) {
    await expect(section.getByRole('heading', { level: 3, name: card.title })).toBeVisible();
  }
});

test('cara kerja: tiga langkah bernomor dan tiga layar ponsel', async ({ page }) => {
  await page.goto('/');
  const section = page.locator('#cara-kerja');
  await expect(section.locator('ol > li')).toHaveCount(stepsContent.items.length);
  for (const step of stepsContent.items) {
    await expect(section.getByRole('heading', { level: 3, name: step.title })).toBeVisible();
  }
});

test('testimoni: tiga kartu dari konten, atau tidak tampil selama disembunyikan', async ({ page }) => {
  await page.goto('/');
  const section = page.locator('#testimoni');
  if (!testimonialsContent.show) {
    await expect(section).toHaveCount(0);
    await expect(page.getByText(testimonialsContent.label)).toHaveCount(0);
    return;
  }
  await expect(section.locator('figure')).toHaveCount(testimonialsContent.items.length);
  await expect(section.getByText(testimonialsContent.items[0].quote)).toBeVisible();
});

test('Expert menampilkan harga coret dan label hemat', async ({ page }) => {
  await page.goto('/');
  const expert = page.locator('article[data-plan-code="USAHA"]');
  await expect(expert.locator('s')).toContainText('Rp75.000');
  await expect(expert.getByText('Hemat 33%')).toBeVisible();
  await expect(page.locator('article[data-plan-code="BASIC"] s')).toHaveCount(0);
});

test('FAQ: jawaban tersembunyi sampai pertanyaan dibuka', async ({ page }) => {
  await page.goto('/');
  const first = faqContent.items[0];
  const answer = page.locator('#faq').getByText(first.a);
  await expect(answer).toBeHidden();
  await page.locator('#faq').getByText(first.q).click();
  await expect(answer).toBeVisible();
});

test('navigasi Kontak mengarah ke footer', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('footer#kontak')).toHaveCount(1);
});
