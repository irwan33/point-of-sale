import { describe, expect, it } from 'vitest';

import { PLAN_CATALOG, PLAN_CATALOG_BY_CODE, PLAN_PRICE_BASIC, PLAN_PRICE_USAHA, TRIAL_DAYS, signupPlanCards } from './plans';
import { FEATURE_LABELS } from './saas';

describe('kartu paket pendaftaran dari konfigurasi paket', () => {
  it('Basic dan Expert berurutan, harga dari konstanta terpisah', () => {
    const cards = signupPlanCards();
    expect(cards.map((card) => [card.code, card.name, card.price])).toEqual([
      ['BASIC', 'Basic', PLAN_PRICE_BASIC],
      ['USAHA', 'Expert', PLAN_PRICE_USAHA],
    ]);
    expect(cards.every((card) => card.trialDays === TRIAL_DAYS && card.highlights.length > 0)).toBe(true);
  });

  it('mengubah harga paket di konfigurasi mengubah teks kartu (sumber tunggal)', () => {
    const changed = PLAN_CATALOG.map((plan) => (plan.code === 'BASIC' ? { ...plan, price: 77_000 } : plan));
    const [basic, expert] = signupPlanCards(changed);
    expect(basic!.priceText).toMatch(/77\.000/);
    expect(expert!.priceText).toBe(signupPlanCards()[1]!.priceText);
  });

  it('setiap fitur paket tertulis di kartunya; Expert cukup menyebut fitur di luar Basic', () => {
    const basic = PLAN_CATALOG_BY_CODE.BASIC.features as readonly string[];
    for (const card of signupPlanCards()) {
      const text = card.highlights.join(' ').toLowerCase();
      const features = PLAN_CATALOG_BY_CODE[card.code].features.filter((code) => card.code === 'BASIC' || !basic.includes(code));
      const missing = features.filter((code) => !text.includes(FEATURE_LABELS[code].toLowerCase()));
      expect(missing, `${card.name} belum menyebut: ${missing.map((code) => FEATURE_LABELS[code]).join(', ')}`).toEqual([]);
    }
  });
});
