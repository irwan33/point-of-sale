import { describe, expect, it } from 'vitest';

import { buildTableUrl } from '../src/lib/qr';
import { runWithTenantContext } from '../src/lib/tenant-context';

describe('buildTableUrl', () => {
  it('memakai subdomain tenant agar /m/<token> menemukan toko', () => {
    const url = runWithTenantContext({ tenantId: 't1', tenantSlug: 'kopisore', source: 'staff' }, () =>
      buildTableUrl('abc'),
    );
    expect(url).toBe('http://kopisore.localhost:3000/m/abc');
  });

  it('tanpa konteks tenant tetap memakai PUBLIC_APP_URL', () => {
    expect(buildTableUrl('abc')).toBe('http://localhost:3000/m/abc');
  });
});
