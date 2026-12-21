import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

describe('Add-on Meja & QR per tenant (admin)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let adminToken = '';
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/login',
      headers: { host: 'admin.localhost' },
      payload: { email: process.env.ADMIN_BOOTSTRAP_EMAIL, password: process.env.ADMIN_BOOTSTRAP_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    adminToken = login.json().data.accessToken as string;
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  const admin = (method: 'GET' | 'PATCH', url: string, payload?: object) =>
    app.inject({ method, url: `/api/v1${url}`, headers: { host: 'admin.localhost', authorization: `Bearer ${adminToken}` }, payload });

  it('Basic tanpa Meja & QR; admin mengaktifkan add-on lalu meja dan Dine-in terbuka; dimatikan lagi tertutup', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    expect((await shop.call('GET', '/tables')).status).toBe(402);

    const on = await admin('PATCH', `/admin/tenants/${shop.tenantId}/features`, { qr: true });
    expect(on.statusCode, on.body).toBe(200);
    const detail = (await admin('GET', `/admin/tenants/${shop.tenantId}`)).json().data;
    expect(detail.addons).toEqual({ qr: true });
    expect(detail.entitlements.features.qr).toBe(true);
    expect(detail.entitlements.features.inv).toBe(false);

    expect((await shop.call('GET', '/entitlements')).data.features.qr).toBe(true);
    const table = await shop.call('POST', '/tables', { name: 'Meja 1', area: 'INDOOR' });
    expect(table.status, JSON.stringify(table.error)).toBe(200);

    expect((await admin('PATCH', `/admin/tenants/${shop.tenantId}/features`, { qr: false })).statusCode).toBe(200);
    expect((await shop.call('GET', '/tables')).status).toBe(402);
  });

  it('body wajib boolean qr', async () => {
    const shop = await tenantOnPlan(app, 'BASIC', tenantIds);
    expect((await admin('PATCH', `/admin/tenants/${shop.tenantId}/features`, {})).statusCode).toBe(400);
  });
});
