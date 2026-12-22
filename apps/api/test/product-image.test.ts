import { rm } from 'node:fs/promises';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { getStorageRoot } from '../src/lib/storage';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

// PNG 1x1 dan header JPEG minimal: server memeriksa isi berkas, bukan hanya Content-Type.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(8)]);

describe('upload gambar produk', () => {
  let app: TestApp;
  let tenantId = '';
  const jwt: Record<'OWNER' | 'KITCHEN', string> = { OWNER: '', KITCHEN: '' };

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug: 'kopisore' } });
    tenantId = tenant.id;
    for (const role of ['OWNER', 'KITCHEN'] as const) {
      const s = await prismaAdmin.staff.findFirstOrThrow({ where: { tenantId, role, isActive: true } });
      jwt[role] = app.jwt.sign({ sv: s.sessionVersion, sub: s.id, tenantId, storeId: s.storeId, name: s.name, role });
    }
  });

  afterAll(async () => {
    await rm(`${getStorageRoot()}/product-images/${tenantId}`, { recursive: true, force: true });
    await app.close();
  });

  function upload(body: Buffer, contentType: string, role: 'OWNER' | 'KITCHEN' = 'OWNER') {
    return app.inject({
      method: 'POST',
      url: '/api/v1/products/images',
      headers: { host: 'kopisore.localhost', authorization: `Bearer ${jwt[role]}`, 'content-type': contentType },
      payload: body,
    });
  }

  it('menyimpan gambar dan menyajikannya tanpa login dengan cache panjang', async () => {
    const response = await upload(PNG, 'image/png');
    expect(response.statusCode).toBe(200);
    const imageUrl: string = response.json().data.imageUrl;
    expect(imageUrl).toMatch(new RegExp(`^/api/v1/media/products/${tenantId}/[0-9a-f-]{36}\\.png$`));

    const served = await app.inject({ method: 'GET', url: imageUrl });
    expect(served.statusCode).toBe(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.headers['cache-control']).toContain('immutable');
    expect(served.rawPayload.equals(PNG)).toBe(true);

    const webp = await upload(WEBP, 'image/webp');
    expect(webp.json().data.imageUrl).toMatch(/\.webp$/);
  });

  it('menolak berkas bukan gambar, terlalu besar, peran tanpa izin, dan path aneh', async () => {
    expect((await upload(Buffer.from('%PDF-1.4 bukan gambar'), 'image/png')).statusCode).toBe(400);
    expect((await upload(Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]), 'image/png')).statusCode).toBe(400);
    expect((await upload(PNG, 'image/png', 'KITCHEN')).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: `/api/v1/media/products/${tenantId}/..%2F..%2Fx.png` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/v1/media/products/${tenantId}/00000000-0000-0000-0000-000000000000.png` })).statusCode).toBe(404);
  });
});
