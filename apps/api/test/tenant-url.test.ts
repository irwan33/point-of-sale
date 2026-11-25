import { describe, expect, it } from 'vitest';

import { buildTenantHandoffUrl } from '../src/lib/tenant-url';

const base = {
  baseDomain: 'lokadigital.com',
  centralUrl: 'https://auth.lokadigital.com',
  code: 'code-123',
};

describe('URL handoff tenant', () => {
  it.each(['evil.com', 'tenant.evil.com', '//evil.com', 'user@evil.com', 'TENANT', 'tenant.', 'javascript:'])(
    'menolak tujuan %s',
    (slug) => {
      expect(() => buildTenantHandoffUrl({ ...base, slug })).toThrow();
    },
  );

  it('menerima slug tenant valid di bawah domain dasar', () => {
    const url = buildTenantHandoffUrl({ ...base, slug: 'kopisore' });
    expect(url.hostname).toBe('kopisore.lokadigital.com');
    expect(url.pathname).toBe('/api/v1/auth/google/handoff');
  });
});
