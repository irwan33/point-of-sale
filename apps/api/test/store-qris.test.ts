import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

type TestApp = Awaited<ReturnType<typeof buildApp>>;
type Tenant = Awaited<ReturnType<typeof tenantOnPlan>>;

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('foto QRIS toko', () => {
  let app: TestApp;
  const tenantIds: string[] = [];
  let shop: Tenant;
  let other: Tenant;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    other = await tenantOnPlan(app, 'BASIC', tenantIds);
  });

  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  let cashierCall: Awaited<ReturnType<typeof makeCashier>> | undefined;
  async function cashier() {
    cashierCall ??= await makeCashier();
    return cashierCall;
  }

  async function makeCashier() {
    const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: shop.ownerId } });
    const s = await prismaAdmin.staff.create({
      data: { tenantId: shop.tenantId, storeId: shop.storeId, name: 'Kasir uji', role: 'CASHIER', pinHash: owner.pinHash, isActive: true, pinUpdatedAt: new Date() },
    });
    const token = app.jwt.sign({ sv: s.sessionVersion, sub: s.id, tenantId: shop.tenantId, storeId: shop.storeId, name: s.name, role: 'CASHIER' });
    return async (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
      const res = await app.inject({ method, url: `/api/v1${url}`, headers: { host: `${shop.slug}.localhost`, authorization: `Bearer ${token}` }, payload });
      const body = res.body ? res.json() : {};
      return { status: res.statusCode, data: body.data, error: body.error };
    };
  }

  it('awalnya kosong; pemilik menyimpan, kasir bisa membaca, tenant lain tidak melihatnya', async () => {
    expect((await shop.call('GET', '/store/qris')).data).toEqual({ imageUrl: null });

    const saved = await shop.call('POST', '/store/qris', { dataUrl: PNG });
    expect(saved.status, JSON.stringify(saved.error)).toBe(200);
    expect(saved.data).toEqual({ imageUrl: PNG });

    const asCashier = await cashier();
    expect((await asCashier('GET', '/store/qris')).data).toEqual({ imageUrl: PNG });
    expect((await other.call('GET', '/store/qris')).data).toEqual({ imageUrl: null });
  });

  it('kasir tidak boleh mengubah atau menghapus; hapus oleh pemilik mengosongkan lagi', async () => {
    const asCashier = await cashier();
    expect((await asCashier('POST', '/store/qris', { dataUrl: PNG })).status).toBe(403);
    expect((await asCashier('DELETE', '/store/qris')).status).toBe(403);
    expect((await shop.call('GET', '/store/qris')).data).toEqual({ imageUrl: PNG });

    expect((await shop.call('DELETE', '/store/qris')).status).toBe(200);
    expect((await shop.call('GET', '/store/qris')).data).toEqual({ imageUrl: null });
  });

  it('hanya PNG/JPG/WebP berbentuk data URL dan tidak terlalu besar', async () => {
    for (const dataUrl of ['data:image/svg+xml;base64,PHN2Zy8+', 'https://contoh.test/qris.png', 'data:text/html;base64,PGI+', `data:image/png;base64,${'A'.repeat(700_001)}`]) {
      expect((await shop.call('POST', '/store/qris', { dataUrl })).status).toBe(400);
    }
    expect((await shop.call('GET', '/store/qris')).data).toEqual({ imageUrl: null });
  });
});
