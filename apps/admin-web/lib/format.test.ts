import { describe, expect, it } from 'vitest';

import { formatDate, tenantStatusTone } from './format';

describe('admin format helpers', () => {
  it('formats dates and handles empty values', () => {
    expect(formatDate(null)).toBe('-');
    expect(formatDate('2026-11-13T00:00:00.000Z')).toContain('2026');
  });

  it('maps tenant status to badge tones', () => {
    expect(tenantStatusTone('ACTIVE')).toBe('ok');
    expect(tenantStatusTone('OVERDUE')).toBe('low');
    expect(tenantStatusTone('SUSPENDED')).toBe('out');
  });
});
