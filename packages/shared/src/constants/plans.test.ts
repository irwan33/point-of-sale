import { describe, expect, it } from 'vitest';

import { PLAN_CATALOG, PLAN_PRICE_BASIC, PLAN_PRICE_USAHA, TRIAL_DAYS, signupPlanCards } from './plans';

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
});
