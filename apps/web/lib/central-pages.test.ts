// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { middleware } from '../middleware';

const request = (path: string, host: string) => new NextRequest(`http://placeholder.local${path}`, { headers: { host } });

describe('halaman domain pusat di middleware web', () => {
  const saved = { base: process.env.NEXT_PUBLIC_BASE_DOMAIN, central: process.env.AUTH_CENTRAL_URL };
  beforeAll(() => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = 'localhost';
    process.env.AUTH_CENTRAL_URL = 'http://localhost:3000';
  });
  afterAll(() => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = saved.base;
    process.env.AUTH_CENTRAL_URL = saved.central;
  });

  it.each([
    ['/daftar', 'same-origin'],
    ['/daftar/usaha', 'same-origin'],
    ['/pilih-tenant', 'same-origin'],
    ['/masuk', 'same-origin'],
    ['/lupa-password', 'same-origin'],
    ['/undangan/abc', 'no-referrer'],
    ['/atur-ulang-password/abc', 'no-referrer'],
    ['/verifikasi-email/abc', 'no-referrer'],
  ])('melayani %s di host pusat dengan Referrer-Policy %s', async (path, policy) => {
    const response = await middleware(request(path, 'localhost:3000'));
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get('referrer-policy')).toBe(policy);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it.each([
    ['/daftar', 'kopisore.localhost:3000'],
    ['/pilih-tenant', 'kopisore.localhost:3000'],
    ['/masuk', 'kopisore.localhost:3000'],
    ['/atur-ulang-password/abc', 'kopisore.localhost:3000'],
    ['/undangan/abc', 'admin.localhost:3000'],
    ['/daftar/usaha', 'localhost:3300'],
    ['/undangan/abc', 'localhost.:3000'],
  ])('menolak %s di host %s dengan 404', async (path, host) => {
    expect((await middleware(request(path, host))).status).toBe(404);
  });

  it.each(['/undangan/abc', '/atur-ulang-password/abc', '/verifikasi-email/abc'])('memasang CSP tanpa skrip pihak ketiga di halaman token %s', async (path) => {
    const csp = (await middleware(request(path, 'localhost:3000'))).headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).not.toMatch(/https?:/);
  });

  it('hanya /daftar/usaha yang mengizinkan Cloudflare Turnstile di CSP', async () => {
    const csp = (await middleware(request('/daftar/usaha', 'localhost:3000'))).headers.get('content-security-policy') ?? '';
    expect(csp).toMatch(/script-src [^;]*https:\/\/challenges\.cloudflare\.com/);
    expect(csp).toContain('frame-src https://challenges.cloudflare.com;');
    expect(csp).toContain("connect-src 'self'");
    for (const path of ['/daftar', '/masuk', '/pilih-tenant', '/undangan/abc']) {
      const other = (await middleware(request(path, 'localhost:3000'))).headers.get('content-security-policy') ?? '';
      expect(other).not.toContain('cloudflare');
    }
  });
});
