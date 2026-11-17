import { describe, expect, it } from 'vitest';

import { computeOrderTotals, formatIDR, roundTo } from './money';

describe('computeOrderTotals', () => {
  it('keeps totals unchanged when no discount or tax is configured', () => {
    expect(
      computeOrderTotals({
        subtotal: 80_000,
        discountPercent: 0,
        serviceRate: 0,
        taxRate: 0,
        rounding: 0,
      }),
    ).toEqual({
      subtotal: 80_000,
      discountAmount: 0,
      serviceAmount: 0,
      taxAmount: 0,
      roundingAmount: 0,
      total: 80_000,
    });
  });

  it('applies discount, service, tax, and rounding in the documented order', () => {
    expect(
      computeOrderTotals({
        subtotal: 100_000,
        discountPercent: 10,
        serviceRate: 5,
        taxRate: 10,
        rounding: 500,
      }),
    ).toEqual({
      subtotal: 100_000,
      discountAmount: 10_000,
      serviceAmount: 4_500,
      taxAmount: 9_450,
      roundingAmount: 50,
      total: 104_000,
    });
  });
});

describe('roundTo', () => {
  it('rounds to the nearest configured step', () => {
    expect(roundTo(103_950, 500)).toBe(104_000);
    expect(roundTo(103_240, 500)).toBe(103_000);
    expect(roundTo(1_234, 0)).toBe(1_234);
  });
});

describe('formatIDR', () => {
  it('formats rupiah using Indonesian separators', () => {
    expect(formatIDR(22_000)).toBe('Rp22.000');
    expect(formatIDR(1_250_500)).toBe('Rp1.250.500');
  });
});
