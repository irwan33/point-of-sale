// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { middleware as adminMiddleware } from '../../admin-web/middleware';
import { middleware as landingMiddleware } from '../../landing/middleware';
import { middleware as webMiddleware } from '../middleware';

const HOST_VARIANTS = [
  'kopisore.localhost.',
  'kopisore.localhost.:3000',
  'admin.localhost.',
  'localhost.',
  'kopisore..localhost',
  'user@kopisore.localhost',
  '127.0.0.1:3000',
  '[::1]:3000',
];

const entries = [
  { name: 'web', run: webMiddleware, validHost: 'kopisore.localhost:3000' },
  { name: 'admin', run: adminMiddleware, validHost: 'admin.localhost:3001' },
  { name: 'landing', run: landingMiddleware, validHost: 'localhost:3300' },
] as const;

function request(host: string) {
  return new NextRequest('http://placeholder.local/login', { headers: { host } });
}

describe('Host di titik masuk web, admin, dan landing', () => {
  const saved = process.env.NEXT_PUBLIC_BASE_DOMAIN;
  beforeAll(() => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = 'localhost';
  });
  afterAll(() => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = saved;
  });

  for (const entry of entries) {
    it.each(HOST_VARIANTS)(`${entry.name} menolak Host %s dengan 404`, async (host) => {
      const response = await entry.run(request(host));
      expect(response.status).toBe(404);
    });

    it(`${entry.name} meneruskan Host valid sebagai kontrol positif`, async () => {
      const response = await entry.run(request(entry.validHost));
      expect(response.status).toBe(200);
      expect(response.headers.get('x-middleware-next')).toBe('1');
    });
  }
});
