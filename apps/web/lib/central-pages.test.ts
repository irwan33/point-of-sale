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

  it.each(['/daftar', '/daftar/usaha', '/pilih-tenant', '/undangan/abc'])('melayani %s di host pusat', async (path) => {
    const response = await middleware(request(path, 'localhost:3000'));
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it.each([
    ['/daftar', 'kopisore.localhost:3000'],
    ['/pilih-tenant', 'kopisore.localhost:3000'],
    ['/undangan/abc', 'admin.localhost:3000'],
    ['/daftar/usaha', 'localhost:3300'],
    ['/undangan/abc', 'localhost.:3000'],
  ])('menolak %s di host %s dengan 404', async (path, host) => {
    expect((await middleware(request(path, host))).status).toBe(404);
  });

  it('memasang CSP tanpa skrip pihak ketiga di halaman undangan', async () => {
    const csp = (await middleware(request('/undangan/abc', 'localhost:3000'))).headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).not.toMatch(/https?:/);
  });
});
