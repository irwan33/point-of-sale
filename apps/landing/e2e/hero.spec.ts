import { expect, test } from '@playwright/test';
import { FEATURE_CODES, PLAN_CATALOG_BY_CODE, signupPlanCards } from '@pos/shared';

import { pricingContent } from '../content/pricing';

const cards = signupPlanCards();
const plans = cards.map((card) => PLAN_CATALOG_BY_CODE[card.code]);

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
      ).toHaveAttribute('href', /\/masuk$/);
      await expect(
        page.getByRole('banner').getByRole('link', { name: 'Minta demo' }),
      ).toHaveAttribute('href', /wa\.me\/NOMOR_TELEPON$/);
    }
    await expect(page.getByRole('link', { name: /Minta demo/ }).first()).toBeVisible();
    await expect(
      page.getByRole('heading', {
        level: 2,
        name: 'Masalah yang sering terlewat.',
      }),
    ).toBeVisible();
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

    await expect(page.getByRole('table', { name: 'Perbandingan fitur' })).toBeVisible();
    for (const plan of plans) {
      for (const feature of FEATURE_CODES) {
        const cell = page.locator(`td[data-plan-code="${plan.code}"][data-feature-code="${feature}"]`);
        await expect(cell).toHaveText((plan.features as readonly string[]).includes(feature) ? '✓' : '—');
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

test('masalah: 3 artikel dan ukuran grid sesuai target', async ({ page }) => {
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 1100 });
    await page.goto('/');
    const section = page.locator('#masalah');
    await expect(section).toBeVisible();
    await expect(section.getByRole('heading', { level: 2 })).toHaveText('Masalah yang sering terlewat.');
    const articles = section.locator('article');
    await expect(articles).toHaveCount(3);
    await expect(articles.locator('h3')).toHaveText([
      'Stok menipis tanpa ketahuan',
      'Margin tak jelas',
      'Laporan serba manual',
    ]);

    const [large, small1, small2] = await Promise.all([
      articles.nth(0).boundingBox(),
      articles.nth(1).boundingBox(),
      articles.nth(2).boundingBox(),
    ]);
    if (!large || !small1 || !small2) throw new Error('Kartu masalah tidak lengkap.');
    const c = small1.x + small1.width - large.x;
    const stackHeight = small2.y + small2.height - small1.y;
    const gap = small1.x - (large.x + large.width);

    expect(large.width / c).toBeGreaterThanOrEqual(0.63);
    expect(large.width / c).toBeLessThanOrEqual(0.69);
    expect(large.height / large.width).toBeGreaterThanOrEqual(0.4);
    expect(large.height / large.width).toBeLessThanOrEqual(0.48);
    expect(small1.width / c).toBeGreaterThanOrEqual(0.3);
    expect(small1.width / c).toBeLessThanOrEqual(0.35);
    expect(small1.height / small1.width).toBeGreaterThanOrEqual(0.72);
    expect(small1.height / small1.width).toBeLessThanOrEqual(0.8);
    expect(Math.abs(large.y - small1.y)).toBeLessThanOrEqual(1);
    expect(large.height / stackHeight).toBeGreaterThanOrEqual(0.5);
    expect(large.height / stackHeight).toBeLessThanOrEqual(0.64);
    expect(gap / c).toBeGreaterThanOrEqual(0.012);
    expect(gap / c).toBeLessThanOrEqual(0.025);
    expect(small2.x).toBeGreaterThan(large.x);
    expect(Math.abs(small1.x - small2.x)).toBeLessThan(2);
    expect(small1.y).toBeLessThan(small2.y);

    await expect(section.locator('a[href="#fitur"]')).toHaveCount(0);
    await expect(page.locator('#fitur')).toHaveCount(0);

    for (const article of [articles.nth(0), articles.nth(1), articles.nth(2)]) {
      const overflow = await article.evaluate((element) => {
        const cardRect = element.getBoundingClientRect();
        const texts = [...element.querySelectorAll('h3, p')].map((node) => {
          const rect = node.getBoundingClientRect();
          return { bottom: rect.bottom, right: rect.right };
        });
        return {
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          cardBottom: cardRect.bottom,
          cardRight: cardRect.right,
          texts,
        };
      });
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
      for (const text of overflow.texts) {
        expect(text.bottom).toBeLessThanOrEqual(overflow.cardBottom + 1);
        expect(text.right).toBeLessThanOrEqual(overflow.cardRight + 1);
      }
    }

    console.log(`Ukuran kartu masalah ${width}px:`, { c, gap, stackHeight, large, small1, small2 });
  }

  for (const width of [360, 768]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/');
    const boxes = await Promise.all(
      [0, 1, 2].map((index) => page.locator('#masalah article').nth(index).boundingBox()),
    );
    if (boxes.some((box) => box === null)) throw new Error('Kartu masalah tidak lengkap.');
    if (width === 360) {
      expect(boxes[1]!.y).toBeGreaterThan(boxes[0]!.y);
      expect(boxes[2]!.y).toBeGreaterThan(boxes[1]!.y);
      expect(Math.abs(boxes[0]!.x - boxes[1]!.x)).toBeLessThan(2);
      expect(boxes[0]!.height).toBeGreaterThanOrEqual(380);
      expect(boxes[1]!.height).toBeGreaterThanOrEqual(240);
    }
    if (width === 768) {
      expect(Math.abs(boxes[1]!.y - boxes[2]!.y)).toBeLessThan(2);
      expect(boxes[1]!.x).toBeLessThan(boxes[2]!.x);
      expect(boxes[0]!.width).toBeGreaterThan(boxes[1]!.width * 1.5);
      expect(boxes[0]!.height).toBeGreaterThanOrEqual(360);
      expect(boxes[1]!.height).toBeGreaterThanOrEqual(280);
    }
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
  }
});

test('masalah: judul kapital dan tidak meluber di semua lebar', async ({ page }) => {
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/');
    const headings = page.locator('#masalah h2, #masalah h3');
    const count = await headings.count();
    expect(count).toBe(4);
    for (let index = 0; index < count; index += 1) {
      const heading = headings.nth(index);
      await expect(heading).toHaveCSS('text-transform', 'uppercase');
      const overflow = await heading.evaluate((element) => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
    }
  }
});

test('masalah: hover hanya pada pointer halus, reduced-motion mematikan transisi', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/');
  const cards = page.locator('#masalah article');
  for (let index = 0; index < 3; index += 1) {
    const card = cards.nth(index);
    await card.scrollIntoViewIfNeeded();
    await card.hover();
    await page.waitForTimeout(220);
    const style = await card.evaluate((element) => {
      const computed = getComputedStyle(element);
      return { transform: computed.transform, boxShadow: computed.boxShadow };
    });
    expect(style.transform).toBe('matrix(1, 0, 0, 1, 4, 4)');
    expect(style.boxShadow).toBe('none');
  }

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = cards.first();
  await card.hover();
  const reduced = await card.evaluate((element) => ({
    transitionDuration: getComputedStyle(element).transitionDuration,
    animations: element.getAnimations().length,
  }));
  expect(reduced.transitionDuration).toBe('0s');
  expect(reduced.animations).toBe(0);

  const touch = await page.context().browser()!.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
    reducedMotion: 'no-preference',
  });
  const touchPage = await touch.newPage();
  await touchPage.goto('/');
  const touchCard = touchPage.locator('#masalah article').first();
  await touchCard.scrollIntoViewIfNeeded();
  await touchPage.mouse.move(30, 300);
  const hoverMedia = await touchPage.evaluate(() => matchMedia('(hover: none)').matches);
  expect(hoverMedia).toBe(true);
  const touchStyle = await touchCard.evaluate((element) => getComputedStyle(element).transform);
  expect(touchStyle).toBe('none');
  await touch.close();
});

test('masalah: kontras latar teks kartu besar minimal 4,5:1', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/');
  const card = page.locator('#masalah article').first();
  await card.scrollIntoViewIfNeeded();
  await card.locator('img').evaluate(async (image) => {
    if (image instanceof HTMLImageElement) await image.decode();
  });
  const boxes = await card.evaluate((element) => {
    const cardRect = element.getBoundingClientRect();
    return [...element.querySelectorAll('h3, p')].map((node) => {
      const rect = node.getBoundingClientRect();
      return {
        x: rect.left - cardRect.left,
        y: rect.top - cardRect.top,
        width: rect.width,
        height: rect.height,
      };
    });
  });
  await card.evaluate((element) => {
    element.querySelectorAll('h3, p').forEach((node) => {
      (node as HTMLElement).style.color = 'transparent';
    });
  });
  await page.waitForTimeout(100);
  const shot = await card.screenshot({ animations: 'disabled' });
  const cardSize = await card.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
  const ratios = await page.evaluate(
    async ({ source, rects, size }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${source}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas tidak tersedia.');
      context.drawImage(image, 0, 0);
      const scaleX = image.naturalWidth / size.width;
      const scaleY = image.naturalHeight / size.height;
      const luminance = (r: number, g: number, b: number) => {
        const channels = [r, g, b].map((channel) => {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
      };
      const textLum = luminance(248, 244, 232);
      const results: Array<{ ratio: number; rgb: string }> = [];
      for (const rect of rects) {
        for (let row = 0; row < 5; row += 1) {
          for (let column = 0; column < 5; column += 1) {
            const x = Math.min(
              image.naturalWidth - 1,
              Math.max(0, Math.round((rect.x + ((column + 0.5) / 5) * rect.width) * scaleX)),
            );
            const y = Math.min(
              image.naturalHeight - 1,
              Math.max(0, Math.round((rect.y + ((row + 0.5) / 5) * rect.height) * scaleY)),
            );
            const pixel = context.getImageData(x, y, 1, 1).data;
            const backgroundLum = luminance(pixel[0]!, pixel[1]!, pixel[2]!);
            const [light, dark] = [textLum, backgroundLum].sort((a, b) => b - a) as [number, number];
            results.push({
              ratio: (light + 0.05) / (dark + 0.05),
              rgb: `rgb(${pixel[0]}, ${pixel[1]}, ${pixel[2]})`,
            });
          }
        }
      }
      results.sort((a, b) => a.ratio - b.ratio);
      return results.slice(0, 3);
    },
    { source: shot.toString('base64'), rects: boxes, size: cardSize },
  );
  console.log('Kontras terburuk kartu besar:', ratios);
  expect(ratios[0]!.ratio).toBeGreaterThanOrEqual(4.5);
});

test('masalah: zoom 200% dan font +2px tidak meluber', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 1000 });
  await page.goto('/');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '18px';
  });
  const cards = page.locator('#masalah article');
  for (let index = 0; index < 3; index += 1) {
    const card = cards.nth(index);
    const result = await card.evaluate((element) => {
      const cardRect = element.getBoundingClientRect();
      const texts = [...element.querySelectorAll('h3, p')].map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
        };
      });
      return {
        card: { left: cardRect.left, right: cardRect.right, top: cardRect.top, bottom: cardRect.bottom },
        texts,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
      };
    });
    for (const text of result.texts) {
      expect(text.left).toBeGreaterThanOrEqual(result.card.left - 1);
      expect(text.right).toBeLessThanOrEqual(result.card.right + 1);
      expect(text.top).toBeGreaterThanOrEqual(result.card.top - 1);
      expect(text.bottom).toBeLessThanOrEqual(result.card.bottom + 1);
    }
    expect(result.scrollWidth).toBeLessThanOrEqual(result.clientWidth + 1);
    expect(result.scrollHeight).toBeLessThanOrEqual(result.clientHeight + 1);
  }
});

test('masalah: tekstur kartu besar terlihat di kuadran kanan atas', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/');
  const card = page.locator('#masalah article').first();
  await card.scrollIntoViewIfNeeded();
  await card.locator('img').evaluate(async (image) => {
    if (image instanceof HTMLImageElement) await image.decode();
  });
  const shot = await card.screenshot({ animations: 'disabled' });
  const stats = await page.evaluate(async (source) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas tidak tersedia.');
    context.drawImage(image, 0, 0);
    const startX = Math.floor(image.naturalWidth / 2);
    const endY = Math.floor(image.naturalHeight / 2);
    const luminances: number[] = [];
    let maxChannel = 0;
    for (let y = 0; y < endY; y += 1) {
      for (let x = startX; x < image.naturalWidth; x += 1) {
        const pixel = context.getImageData(x, y, 1, 1).data;
        const channels = [pixel[0]!, pixel[1]!, pixel[2]!];
        const linear = channels.map((channel) => {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        luminances.push(
          (0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!) * 255,
        );
        maxChannel = Math.max(maxChannel, ...channels);
      }
    }
    const mean = luminances.reduce((sum, value) => sum + value, 0) / luminances.length;
    const variance =
      luminances.reduce((sum, value) => sum + (value - mean) ** 2, 0) / luminances.length;
    return {
      standardDeviation: Math.sqrt(variance),
      maxChannel,
      sampleCount: luminances.length,
    };
  }, shot.toString('base64'));
  console.log('Tekstur kartu besar:', stats);
  expect(stats.standardDeviation).toBeGreaterThanOrEqual(3);
  expect(stats.maxChannel).toBeGreaterThan(0x1a);
});
