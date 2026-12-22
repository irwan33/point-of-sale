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

describe('computeOrderTotals with online service fee', () => {
  it('replaces store service with a percent fee from the discounted subtotal and leaves it untaxed', () => {
    expect(
      computeOrderTotals({
        subtotal: 100_000,
        discountPercent: 0,
        serviceRate: 5,
        taxRate: 11,
        rounding: 0,
        serviceFee: { type: 'PERCENT', value: 10 },
      }),
    ).toEqual({
      subtotal: 100_000,
      discountAmount: 0,
      serviceAmount: 10_000,
      taxAmount: 11_000,
      roundingAmount: 0,
      total: 121_000,
    });
  });

  it('adds a fixed Rp fee after discount and tax, then rounds', () => {
    expect(
      computeOrderTotals({
        subtotal: 100_000,
        discountPercent: 10,
        serviceRate: 5,
        taxRate: 11,
        rounding: 500,
        serviceFee: { type: 'AMOUNT', value: 5_000 },
      }),
    ).toEqual({
      subtotal: 100_000,
      discountAmount: 10_000,
      serviceAmount: 5_000,
      taxAmount: 9_900,
      roundingAmount: 100,
      total: 105_000,
    });
  });

  it('treats a zero fee as no service at all', () => {
    expect(
      computeOrderTotals({
        subtotal: 50_000,
        discountPercent: 0,
        serviceRate: 5,
        taxRate: 0,
        rounding: 0,
        serviceFee: { type: 'AMOUNT', value: 0 },
      }).total,
    ).toBe(50_000);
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
