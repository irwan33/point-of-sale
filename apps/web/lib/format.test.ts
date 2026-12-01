import { describe, expect, it } from 'vitest';

import { formatCountdown, initials, orderStatusTone, paymentStatusTone, trialDaysLeft } from './format';

describe('format helpers', () => {
  it('maps order status to badge tones', () => {
    expect(orderStatusTone('PENDING_CONFIRMATION')).toBe('low');
    expect(orderStatusTone('CONFIRMED')).toBe('dark');
    expect(orderStatusTone('COMPLETED')).toBe('ok');
    expect(orderStatusTone('CANCELLED')).toBe('out');
  });

  it('maps payment status to badge tones', () => {
    expect(paymentStatusTone('PAID')).toBe('ok');
    expect(paymentStatusTone('UNPAID')).toBe('low');
    expect(paymentStatusTone('REFUNDED')).toBe('out');
  });

  it('builds initials from a store name', () => {
    expect(initials('Kopi Sore')).toBe('KS');
    expect(initials('')).toBe('KS');
  });

  it('returns an empty string for a missing countdown target', () => {
    expect(formatCountdown(null)).toBe('');
  });

  it('sisa hari trial dibulatkan ke atas dan tidak negatif', () => {
    const now = new Date('2026-12-01T05:00:00.000Z');
    expect(trialDaysLeft('2026-12-15T05:00:00.000Z', now)).toBe(14);
    expect(trialDaysLeft('2026-12-01T06:00:00.000Z', now)).toBe(1);
    expect(trialDaysLeft('2026-11-30T05:00:00.000Z', now)).toBe(0);
  });
});
