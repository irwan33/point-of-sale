import { describe, expect, it } from 'vitest';

import { parseDomainConfig, resolveHost } from './domain';

const BASE = 'localhost';
const ADMIN = 'admin';

describe('resolveHost', () => {
  it.each([
    ['kopisore.localhost:3000', { kind: 'tenant', slug: 'kopisore' }],
    ['KOPISORE.LOCALHOST', { kind: 'tenant', slug: 'kopisore' }],
    ['kopisore.localhost.', { kind: 'tenant', slug: 'kopisore' }],
    ['admin.localhost:3000', { kind: 'admin' }],
    ['admin.localhost', { kind: 'admin' }],
    ['localhost', { kind: 'root' }],
    ['localhost:3000', { kind: 'root' }],
    ['a.b.localhost', { kind: 'invalid' }],
    ['www.localhost', { kind: 'invalid' }],
    ['api.localhost', { kind: 'invalid' }],
    ['app.localhost', { kind: 'invalid' }],
    ['static.localhost', { kind: 'invalid' }],
    ['ab.localhost', { kind: 'invalid' }],
    ['bad_slug.localhost', { kind: 'invalid' }],
    ['-bad.localhost', { kind: 'invalid' }],
    ['bad-.localhost', { kind: 'invalid' }],
    ['evil.example.com', { kind: 'invalid' }],
    ['', { kind: 'invalid' }],
  ])('resolves %s', (host, expected) => {
    expect(resolveHost(host, BASE, ADMIN)).toEqual(expected);
  });

  it('returns invalid when base domain is missing', () => {
    expect(resolveHost('kopisore.localhost', '')).toEqual({ kind: 'invalid' });
  });

  it('supports a custom base domain and admin subdomain', () => {
    expect(resolveHost('kasir.domainanda.com', 'domainanda.com', 'panel')).toEqual({
      kind: 'tenant',
      slug: 'kasir',
    });
    expect(resolveHost('panel.domainanda.com', 'domainanda.com', 'panel')).toEqual({
      kind: 'admin',
    });
    expect(resolveHost('admin.domainanda.com', 'domainanda.com', 'panel')).toEqual({
      kind: 'invalid',
    });
  });
});

describe('parseDomainConfig', () => {
  it('normalizes values and parses trust proxy', () => {
    expect(
      parseDomainConfig({
        BASE_DOMAIN: ' DomainAnda.COM ',
        ADMIN_SUBDOMAIN: ' Panel ',
        TRUST_PROXY: 'true',
      }),
    ).toEqual({
      baseDomain: 'domainanda.com',
      adminSubdomain: 'panel',
      trustProxy: true,
    });
  });

  it('defaults admin subdomain and trust proxy', () => {
    expect(parseDomainConfig({ BASE_DOMAIN: 'localhost' })).toEqual({
      baseDomain: 'localhost',
      adminSubdomain: 'admin',
      trustProxy: false,
    });
  });

  it('rejects a base domain with scheme or port', () => {
    expect(() => parseDomainConfig({ BASE_DOMAIN: 'https://localhost' })).toThrow();
    expect(() => parseDomainConfig({ BASE_DOMAIN: 'localhost:3000' })).toThrow();
  });
});
