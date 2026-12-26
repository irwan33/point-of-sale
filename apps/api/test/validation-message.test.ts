import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

describe('pesan validasi menyebut kolom yang salah', () => {
  let app: TestApp;
  const tenantIds: string[] = [];
  let shop: Awaited<ReturnType<typeof tenantOnPlan>>;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    shop = await tenantOnPlan(app, 'USAHA', tenantIds);
  });

  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  const profile = (extra: object) => ({
    name: 'Toko Uji', tagline: '', address: '', city: '', phone: '', email: '', slug: shop.slug, timezone: 'WIB', ...extra,
  });

  it('PATCH /store: pesan memuat aturan yang dilanggar, dalam bahasa Indonesia', async () => {
    const phone = await shop.call('PATCH', '/store', profile({ phone: '0812' }));
    expect(phone.status).toBe(400);
    expect(phone.error.message).toBe('Validasi input gagal: Nomor telepon tidak valid');

    const name = await shop.call('PATCH', '/store', profile({ name: 'N'.repeat(41) }));
    expect(name.error.message).toBe('Validasi input gagal: Nama toko maksimal 40 karakter');

    const tagline = await shop.call('PATCH', '/store', profile({ tagline: 'T'.repeat(81) }));
    expect(tagline.error.message).toBe('Validasi input gagal: Tagline maksimal 80 karakter');

    const ok = await shop.call('PATCH', '/store', profile({ phone: '0812 3456 789' }));
    expect(ok.status).toBe(200);
  });
});
