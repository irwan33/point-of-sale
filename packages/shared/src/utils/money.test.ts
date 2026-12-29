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

describe('computeOrderTotals discount edge cases', () => {
  const base = { serviceRate: 0, taxRate: 0, rounding: 0 };

  it('rounds a fractional discount (12.5% of 33.333) to the nearest rupiah', () => {
    expect(computeOrderTotals({ ...base, subtotal: 33_333, discountPercent: 12.5 })).toEqual({
      subtotal: 33_333,
      discountAmount: 4_167,
      serviceAmount: 0,
      taxAmount: 0,
      roundingAmount: 0,
      total: 29_166,
    });
  });

  it('zeroes service, tax, and rounding when the discount is 100%', () => {
    expect(
      computeOrderTotals({ subtotal: 50_000, discountPercent: 100, serviceRate: 5, taxRate: 10, rounding: 500 }),
    ).toEqual({
      subtotal: 50_000,
      discountAmount: 50_000,
      serviceAmount: 0,
      taxAmount: 0,
      roundingAmount: 0,
      total: 0,
    });
  });

  it('keeps a fixed Rp fee untouched by the discount and untaxed', () => {
    expect(
      computeOrderTotals({
        subtotal: 50_000, discountPercent: 20, serviceRate: 5, taxRate: 10, rounding: 0,
        serviceFee: { type: 'AMOUNT', value: 2_500 },
      }),
    ).toEqual({
      subtotal: 50_000,
      discountAmount: 10_000,
      serviceAmount: 2_500,
      taxAmount: 4_000,
      roundingAmount: 0,
      total: 46_500,
    });
    // Diskon penuh tetap menyisakan fee Rp (komplimen di server menggugurkan fee sendiri).
    expect(
      computeOrderTotals({
        subtotal: 50_000, discountPercent: 100, serviceRate: 5, taxRate: 10, rounding: 0,
        serviceFee: { type: 'AMOUNT', value: 2_500 },
      }).total,
    ).toBe(2_500);
  });

  it('computes a percent fee from the discounted subtotal', () => {
    expect(
      computeOrderTotals({
        subtotal: 33_333, discountPercent: 12.5, serviceRate: 5, taxRate: 11, rounding: 0,
        serviceFee: { type: 'PERCENT', value: 10 },
      }),
    ).toEqual({
      subtotal: 33_333,
      discountAmount: 4_167,
      serviceAmount: 2_917,
      taxAmount: 3_208,
      roundingAmount: 0,
      total: 35_291,
    });
  });

  it('applies cash rounding after discount, service, and tax', () => {
    const input = { subtotal: 33_333, discountPercent: 12.5, serviceRate: 5, taxRate: 10 };
    expect(computeOrderTotals({ ...input, rounding: 500 })).toEqual({
      subtotal: 33_333,
      discountAmount: 4_167,
      serviceAmount: 1_458,
      taxAmount: 3_062,
      roundingAmount: -186,
      total: 33_500,
    });
    expect(computeOrderTotals({ ...input, rounding: 100 })).toMatchObject({ roundingAmount: 14, total: 33_700 });
  });
});

describe('computeOrderTotals with shipping (P-011a kriteria 2)', () => {
  it('(a) adds shipping after the discount, untouched by it', () => {
    expect(
      computeOrderTotals({
        subtotal: 100_000, discountPercent: 10, serviceRate: 0, taxRate: 0, rounding: 0, shippingAmount: 12_000,
      }),
    ).toEqual({
      subtotal: 100_000,
      discountAmount: 10_000,
      serviceAmount: 0,
      taxAmount: 0,
      roundingAmount: 0,
      total: 102_000,
    });
  });

  it('(b) keeps shipping out of service and tax, then rounds the whole total', () => {
    expect(
      computeOrderTotals({
        subtotal: 100_000, discountPercent: 10, serviceRate: 5, taxRate: 10, rounding: 500, shippingAmount: 12_000,
      }),
    ).toEqual({
      subtotal: 100_000,
      discountAmount: 10_000,
      serviceAmount: 4_500,
      taxAmount: 9_450,
      roundingAmount: 50,
      total: 116_000,
    });
  });

  it('(c) adds shipping to a plain subtotal', () => {
    expect(
      computeOrderTotals({
        subtotal: 50_000, discountPercent: 0, serviceRate: 0, taxRate: 0, rounding: 0, shippingAmount: 12_500,
      }).total,
    ).toBe(62_500);
  });

  it('(d) zero or missing shipping leaves the result identical', () => {
    const input = { subtotal: 100_000, discountPercent: 10, serviceRate: 5, taxRate: 10, rounding: 500 };
    expect(computeOrderTotals({ ...input, shippingAmount: 0 })).toEqual(computeOrderTotals(input));
    expect(computeOrderTotals({ ...input, shippingAmount: undefined })).toEqual(computeOrderTotals(input));
  });

  it('a 100% discount leaves only the shipping', () => {
    expect(
      computeOrderTotals({
        subtotal: 50_000, discountPercent: 100, serviceRate: 5, taxRate: 10, rounding: 0, shippingAmount: 12_000,
      }).total,
    ).toBe(12_000);
  });
});
