import { describe, expect, it } from 'vitest';

import {
  canCancelOrderStatus,
  canTransitionOrderStatus,
  formatOrderNumber,
  isActiveOrderStatus,
  isPaymentPending,
  isTerminalOrderStatus,
  nextOrderStatus,
} from './order';

describe('order status helpers', () => {
  it('allows only valid transitions', () => {
    expect(canTransitionOrderStatus('PENDING_CONFIRMATION', 'CONFIRMED')).toBe(true);
    expect(canTransitionOrderStatus('CONFIRMED', 'READY')).toBe(false);
    expect(canTransitionOrderStatus('CANCELLED', 'CONFIRMED')).toBe(false);
  });

  it('maps the next status in the preparation flow', () => {
    expect(nextOrderStatus('PENDING_CONFIRMATION')).toBe('CONFIRMED');
    expect(nextOrderStatus('CONFIRMED')).toBe('PREPARING');
    expect(nextOrderStatus('PREPARING')).toBe('READY');
    expect(nextOrderStatus('READY')).toBe('COMPLETED');
    expect(nextOrderStatus('COMPLETED')).toBeNull();
  });

  it('detects terminal and active states', () => {
    expect(isTerminalOrderStatus('COMPLETED')).toBe(true);
    expect(isTerminalOrderStatus('READY')).toBe(false);
    expect(isActiveOrderStatus('PREPARING')).toBe(true);
    expect(isActiveOrderStatus('CANCELLED')).toBe(false);
    expect(canCancelOrderStatus('READY')).toBe(true);
    expect(canCancelOrderStatus('COMPLETED')).toBe(false);
  });

  it('detects pending payments', () => {
    expect(isPaymentPending('UNPAID')).toBe(true);
    expect(isPaymentPending('PENDING')).toBe(true);
    expect(isPaymentPending('PAID')).toBe(false);
  });

  it('formats order numbers per channel', () => {
    expect(formatOrderNumber('POS', 1024)).toBe('POS-1024');
    expect(formatOrderNumber('TABLE_QR', 2001)).toBe('QR-2001');
    expect(formatOrderNumber('WEBSITE', 3001)).toBe('WEB-3001');
  });
});
