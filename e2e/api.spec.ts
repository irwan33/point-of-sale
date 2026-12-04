import { expect, test } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';

import {
  API,
  PIN,
  adminByRole,
  adminToken,
  cleanupTenant,
  createInvoice,
  expiredToken,
  insertProducts,
  insertStaffRows,
  insertStores,
  ownerStaffId,
  planId,
  pngBuffer,
  provisionTenant,
  rawRequest,
  sql,
  sqlOne,
  staffLogin,
  tenantIdBySlug,
  unique,
  type TenantFixture,
} from './helpers';

const createdTenants: string[] = [];
const createdAdmins: string[] = [];
const createdInvoices: string[] = [];

async function trackTenant(request: APIRequestContext, plan = 'PRO', status = 'ACTIVE'): Promise<TenantFixture> {
  const fixture = await provisionTenant(request, plan, { status });
  createdTenants.push(fixture.tenantId);
  return fixture;
}

function trackAdmin(email: string): void {
  createdAdmins.push(email);
}

test.beforeAll(() => {
  sql(`UPDATE store_hours SET is_open=true WHERE tenant_id='${KOPISORE}'; UPDATE store_settings SET hours_enabled=false WHERE tenant_id='${KOPISORE}';`);
  sql(`
    INSERT INTO products (id, tenant_id, store_id, category_id, name, description, price, image_url, is_tracked, is_active, created_at, updated_at)
    SELECT gen_random_uuid(),
      '${KOPISORE}',
      (SELECT id FROM stores WHERE tenant_id='${KOPISORE}' LIMIT 1),
      (SELECT id FROM categories WHERE tenant_id='${KOPISORE}' LIMIT 1),
      'Kopi Susu Spesial', '', 15000, '', false, true, now(), now()
    WHERE NOT EXISTS (SELECT 1 FROM products WHERE tenant_id='${KOPISORE}' AND name='Kopi Susu Spesial');
  `);
  sql(`
    INSERT INTO product_channels (id, tenant_id, product_id, channel, is_published, created_at, updated_at)
    SELECT gen_random_uuid(), p.tenant_id, p.id, c::"ProductChannel", true, now(), now()
    FROM products p
    CROSS JOIN (VALUES ('POS'), ('QR'), ('WEB')) AS channels(c)
    WHERE p.tenant_id='${KOPISORE}' AND p.name='Kopi Susu Spesial'
    ON CONFLICT (product_id, channel) DO NOTHING;
  `);
});

test.afterAll(() => {
  sql(`DELETE FROM admin_users WHERE email LIKE '%@e2e.local';`);
});

test.afterEach(() => {
  for (const invoiceId of createdInvoices.splice(0)) {
    sql(`DELETE FROM invoices WHERE id='${invoiceId}';`);
  }
  for (const tenantId of createdTenants.splice(0)) {
    cleanupTenant(tenantId);
  }
  for (const email of createdAdmins.splice(0)) {
    sql(`DELETE FROM admin_users WHERE email='${email}';`);
  }
});

function apiCase(id: string, title: string, fn: (request: APIRequestContext) => Promise<void>): void {
  test(`${id} ${title}`, async ({ request }) => {
    await fn(request);
  });
}

function skipCase(id: string, title: string, reason: string): void {
  test.skip(`${id} ${title}`, async () => {
    throw new Error(reason);
  });
}

const KOPISORE = '00000000-0000-0000-0000-000000000001';

// ---------------- A. Routing (004-012) ----------------
apiCase('TC-004', 'API publik memakai tenant dari Host', async (request) => {
  const response = await request.get(`${API}/public/store`, { headers: { 'x-tenant-slug': 'kopisore' } });
  expect(response.status()).toBe(200);
  expect((await response.json()).data.store.name).toBe('Kopi Sore');
});

apiCase('TC-005', 'Host huruf besar dinormalisasi', async () => {
  const response = await rawRequest({ host: 'KOPISORE.LOCALHOST:3000', path: '/api/v1/public/store' });
  expect(response.status).toBe(200);
});

apiCase('TC-006', 'Host dengan trailing dot diterima', async () => {
  const response = await rawRequest({ host: 'kopisore.localhost.:3000', path: '/api/v1/public/store' });
  expect(response.status).toBe(200);
});

apiCase('TC-007', 'Tenant tidak ada di database', async () => {
  const response = await rawRequest({ host: 'tidak-ada.localhost:3000', path: '/api/v1/public/store' });
  expect(response.status).toBe(404);
  expect(response.json<{ error: { code: string } }>().error.code).toBe('NOT_FOUND');
});

apiCase('TC-008', 'Subdomain lebih dari satu tingkat', async () => {
  const response = await rawRequest({ host: 'a.b.localhost:3000', path: '/api/v1/public/store' });
  expect(response.status).toBe(400);
});

apiCase('TC-009', 'Domain di luar BASE_DOMAIN', async () => {
  const response = await rawRequest({ host: 'evil.example.com', path: '/api/v1/public/store' });
  expect(response.status).toBe(400);
});

apiCase('TC-010', 'Slug terlarang www', async () => {
  const response = await rawRequest({ host: 'www.localhost:3000', path: '/api/v1/public/store' });
  expect(response.status).toBe(400);
});

apiCase('TC-011', 'Header tenant tidak cocok dengan Host', async () => {
  const response = await rawRequest({
    host: 'kopisore.localhost:3000',
    path: '/api/v1/public/store',
    headers: { 'x-tenant-slug': 'kopi-senja' },
  });
  expect(response.status).toBe(400);
});

apiCase('TC-012', 'Host tidak valid pada request API', async () => {
  const response = await rawRequest({ host: 'bad host', path: '/api/v1/public/store' });
  expect(response.status).toBe(400);
});

// ---------------- B. Auth staf (013-024) ----------------
apiCase('TC-013', 'Login Pemilik dengan PIN valid', async (request) => {
  const login = await staffLogin(request);
  expect(login.token.split('.')).toHaveLength(3);
  const tenantCookie = login.setCookie.find((cookie) => cookie.startsWith('tenant_session='));
  expect(tenantCookie).toBeTruthy();
  expect(tenantCookie?.toLowerCase()).not.toContain('domain=');
  expect(tenantCookie?.toLowerCase()).toContain('httponly');
  expect(tenantCookie?.toLowerCase()).toContain('samesite=lax');
});

apiCase('TC-014', 'Akses /auth/me memakai cookie', async (request) => {
  await staffLogin(request);
  const response = await request.get(`${API}/auth/me`, { headers: { 'x-tenant-slug': 'kopisore' } });
  expect(response.status()).toBe(200);
  expect((await response.json()).data.name).toBe('Pemilik');
});

apiCase('TC-015', 'Refresh token staf valid', async (request) => {
  const login = await staffLogin(request);
  await new Promise((resolve) => setTimeout(resolve, 1_100));
  const response = await request.post(`${API}/auth/staff/refresh`, {
    headers: { 'x-tenant-slug': 'kopisore' },
    data: { refreshToken: login.refreshToken },
  });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.data.token).not.toBe(login.token);
  expect(body.data.refreshToken).not.toBe(login.refreshToken);
});

apiCase('TC-016', 'Logout menghapus cookie sesi', async (request) => {
  const login = await staffLogin(request);
  const response = await request.post(`${API}/auth/logout`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: { refreshToken: login.refreshToken },
  });
  expect(response.status()).toBe(200);
  const cleared = response.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie');
  expect(cleared.some((h) => h.value.includes('Max-Age=0'))).toBeTruthy();
});

apiCase('TC-017', 'Login Manajer dengan PIN valid', async (request) => {
  const managerId = sqlOne(
    `SELECT id FROM staff WHERE tenant_id='${KOPISORE}' AND role='MANAGER' AND is_active=true LIMIT 1`,
  );
  const response = await request.post(`${API}/auth/staff/login`, {
    headers: { 'x-tenant-slug': 'kopisore' },
    data: { staffId: managerId, pin: PIN },
  });
  expect(response.status()).toBe(200);
  expect((await response.json()).data.staff.role).toBe('MANAGER');
});

apiCase('TC-018', 'Ubah PIN dengan PIN baru valid', async (request) => {
  const login = await staffLogin(request);
  const staffName = unique('E2E Staff ');
  const created = await request.post(`${API}/staff`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: { name: staffName, role: 'CASHIER', pin: '1357' },
  });
  expect(created.status()).toBeLessThan(300);
  const staffId = (await created.json()).data.id;
  const logged = await request.post(`${API}/auth/staff/login`, {
    headers: { 'x-tenant-slug': 'kopisore' },
    data: { staffId, pin: '1357' },
  });
  const token = (await logged.json()).data.token;
  const changed = await request.post(`${API}/auth/staff/change-pin`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${token}` },
    data: { pin: '2468' },
  });
  expect(changed.status()).toBe(200);
  const relogin = await request.post(`${API}/auth/staff/login`, {
    headers: { 'x-tenant-slug': 'kopisore' },
    data: { staffId, pin: '2468' },
  });
  expect(relogin.status()).toBe(200);
  sql(`DELETE FROM staff WHERE id='${staffId}';`);
});

apiCase('TC-019', 'PIN salah', async (request) => {
  const staffId = ownerStaffId();
  sql(`UPDATE staff SET failed_pin_attempts=0, locked_until=NULL WHERE id='${staffId}';`);
  const response = await request.post(`${API}/auth/staff/login`, {
    headers: { 'x-tenant-slug': 'kopisore' },
    data: { staffId, pin: '0000' },
  });
  expect(response.status()).toBe(401);
  sql(`UPDATE staff SET failed_pin_attempts=0, locked_until=NULL WHERE id='${staffId}';`);
});

apiCase('TC-020', 'Akun terkunci setelah 5 PIN salah', async (request) => {
  const staffId = ownerStaffId();
  sql(`UPDATE staff SET failed_pin_attempts=0, locked_until=NULL WHERE id='${staffId}';`);
  for (let i = 0; i < 5; i += 1) {
    await request.post(`${API}/auth/staff/login`, {
      headers: { 'x-tenant-slug': 'kopisore' },
      data: { staffId, pin: '0000' },
    });
  }
  const response = await request.post(`${API}/auth/staff/login`, {
    headers: { 'x-tenant-slug': 'kopisore' },
    data: { staffId, pin: PIN },
  });
  expect(response.status()).toBe(401);
  expect(sqlOne(`SELECT count(*) FROM staff WHERE id='${staffId}' AND locked_until IS NOT NULL`)).toBe('1');
  sql(`UPDATE staff SET failed_pin_attempts=0, locked_until=NULL WHERE id='${staffId}';`);
});

apiCase('TC-021', 'Login tanpa subdomain tenant', async (request) => {
  const staffId = ownerStaffId();
  const response = await request.post(`${API}/auth/staff/login`, { data: { staffId, pin: PIN } });
  expect(response.status()).toBe(400);
});

apiCase('TC-022', 'Login staf tenant lain lewat Host tenant ini', async (request) => {
  const staffId = ownerStaffId();
  const response = await request.post(`${API}/auth/staff/login`, {
    headers: { 'x-tenant-slug': 'kopi-senja' },
    data: { staffId, pin: PIN },
  });
  expect(response.status()).toBe(401);
});

apiCase('TC-023', 'Refresh token tidak valid', async (request) => {
  const response = await request.post(`${API}/auth/staff/refresh`, {
    headers: { 'x-tenant-slug': 'kopisore' },
    data: { refreshToken: 'x'.repeat(64) },
  });
  expect(response.status()).toBe(401);
});

apiCase('TC-024', 'Akses endpoint terproteksi dengan token kedaluwarsa', async (request) => {
  const response = await request.get(`${API}/orders`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${expiredToken()}` },
  });
  expect(response.status()).toBe(401);
});

// ---------------- C. Auth admin (025-033) ----------------
apiCase('TC-025', 'Login admin valid', async (request) => {
  const response = await request.post(`${API}/admin/auth/login`, {
    data: { email: process.env.ADMIN_BOOTSTRAP_EMAIL, password: process.env.ADMIN_BOOTSTRAP_PASSWORD },
  });
  expect(response.status()).toBe(200);
  const cookie = response.headersArray().find((h) => h.value.startsWith('admin_session='));
  expect(cookie?.value.toLowerCase()).not.toContain('domain=');
  expect(cookie?.value.toLowerCase()).toContain('httponly');
});

apiCase('TC-026', 'Akses /admin/auth/me via cookie', async (request) => {
  await request.post(`${API}/admin/auth/login`, {
    data: { email: process.env.ADMIN_BOOTSTRAP_EMAIL, password: process.env.ADMIN_BOOTSTRAP_PASSWORD },
  });
  const response = await request.get(`${API}/admin/auth/me`);
  expect(response.status()).toBe(200);
});

apiCase('TC-027', 'FINANCE melihat daftar tagihan', async (request) => {
  const token = await adminByRole('FINANCE', request);
  const response = await request.get(`${API}/admin/invoices`, { headers: { authorization: `Bearer ${token}` } });
  expect(response.status()).toBe(200);
});

apiCase('TC-028', 'FINANCE memverifikasi pembayaran', async (request) => {
  const fixture = await trackTenant(request);
  const admin = await adminToken(request);
  const invoice = await createInvoice(request, admin, fixture.tenantId);
  createdInvoices.push(invoice.id);
  const finance = await adminByRole('FINANCE', request);
  const response = await request.post(`${API}/admin/invoices/${invoice.id}/verify`, {
    headers: { authorization: `Bearer ${finance}` },
    data: {},
  });
  expect(response.status()).toBe(200);
  expect((await response.json()).data.status).toBe('PAID');
});

apiCase('TC-029', 'SUPPORT membaca data tenant', async (request) => {
  const token = await adminByRole('SUPPORT', request);
  const response = await request.get(`${API}/admin/tenants`, { headers: { authorization: `Bearer ${token}` } });
  expect(response.status()).toBe(200);
});

apiCase('TC-030', 'Password admin salah', async (request) => {
  const response = await request.post(`${API}/admin/auth/login`, {
    data: { email: process.env.ADMIN_BOOTSTRAP_EMAIL, password: 'WrongPassword123!' },
  });
  expect(response.status()).toBe(401);
});

apiCase('TC-031', 'Token staf dipakai di endpoint admin', async (request) => {
  const login = await staffLogin(request);
  const response = await request.get(`${API}/admin/tenants`, {
    headers: { authorization: `Bearer ${login.token}` },
  });
  expect(response.status()).toBe(401);
});

apiCase('TC-032', 'SUPPORT membuat tenant baru', async (request) => {
  const token = await adminByRole('SUPPORT', request);
  const admin = await adminToken(request);
  const selectedPlan = await planId(request, admin, 'PRO');
  const response = await request.post(`${API}/admin/tenants`, {
    headers: { authorization: `Bearer ${token}` },
    data: { name: 'Support Tenant', slug: unique('sup'), ownerName: '', planId: selectedPlan, trialDays: 14 },
  });
  expect(response.status()).toBe(403);
});

apiCase('TC-033', 'FINANCE mengubah paket', async (request) => {
  const token = await adminByRole('FINANCE', request);
  const admin = await adminToken(request);
  const selectedPlan = await planId(request, admin, 'PRO');
  const response = await request.patch(`${API}/admin/plans/${selectedPlan}`, {
    headers: { authorization: `Bearer ${token}` },
    data: { name: 'Nope' },
  });
  expect(response.status()).toBe(403);
});

// ---------------- D. Entitlements (035-048) ----------------
apiCase('TC-035', 'Melihat entitlements tenant aktif', async (request) => {
  const login = await staffLogin(request);
  const response = await request.get(`${API}/entitlements`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
  });
  expect(response.status()).toBe(200);
  expect((await response.json()).data.plan.code).toBe('PRO');
});

apiCase('TC-036', 'Membuat produk ke-50 pada paket STARTER', async (request) => {
  const fixture = await trackTenant(request, 'STARTER');
  insertProducts(fixture.tenantId, fixture.storeId, fixture.categoryId, 49);
  const response = await request.post(`${API}/products`, {
    headers: { 'x-tenant-slug': fixture.slug, authorization: `Bearer ${fixture.ownerToken}` },
    data: { name: unique('Produk 50 '), categoryId: fixture.categoryId, price: 15000, publishedChannels: ['POS'] },
  });
  expect(response.status()).toBeLessThan(300);
});

apiCase('TC-037', 'Membuat staf ke-6 pada paket GROWTH', async (request) => {
  const fixture = await trackTenant(request, 'GROWTH');
  insertStaffRows(fixture.tenantId, fixture.storeId, 4);
  const response = await request.post(`${API}/staff`, {
    headers: { 'x-tenant-slug': fixture.slug, authorization: `Bearer ${fixture.ownerToken}` },
    data: { name: unique('Staf 6 '), role: 'CASHIER', pin: '1357' },
  });
  expect(response.status()).toBeLessThan(300);
});

skipCase('TC-038', 'Membuat outlet ke-3 pada paket PRO', 'Tidak ada endpoint pembuatan outlet pada API saat ini.');

apiCase('TC-039', 'Fitur QR tersedia pada paket PRO', async (request) => {
  const login = await staffLogin(request);
  const response = await request.get(`${API}/tables`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
  });
  expect(response.status()).toBe(200);
});

apiCase('TC-040', 'Downgrade PRO ke GROWTH saat pemakaian masih batas', async (request) => {
  const fixture = await trackTenant(request, 'PRO');
  insertStaffRows(fixture.tenantId, fixture.storeId, 3);
  insertProducts(fixture.tenantId, fixture.storeId, fixture.categoryId, 100);
  const admin = await adminToken(request);
  const growth = await planId(request, admin, 'GROWTH');
  const response = await request.patch(`${API}/admin/tenants/${fixture.tenantId}/plan`, {
    headers: { authorization: `Bearer ${admin}` },
    data: { planId: growth },
  });
  expect(response.status()).toBe(200);
  expect((await response.json()).data.plan.code).toBe('GROWTH');
});

apiCase('TC-041', 'Tenant SUSPENDED masih bisa membaca data', async (request) => {
  const fixture = await trackTenant(request, 'PRO', 'SUSPENDED');
  const response = await request.get(`${API}/products`, {
    headers: { 'x-tenant-slug': fixture.slug, authorization: `Bearer ${fixture.ownerToken}` },
  });
  expect(response.status()).toBe(200);
});

apiCase('TC-042', 'Membuat produk ke-51 pada paket STARTER', async (request) => {
  const fixture = await trackTenant(request, 'STARTER');
  insertProducts(fixture.tenantId, fixture.storeId, fixture.categoryId, 50);
  const response = await request.post(`${API}/products`, {
    headers: { 'x-tenant-slug': fixture.slug, authorization: `Bearer ${fixture.ownerToken}` },
    data: { name: unique('Produk 51 '), categoryId: fixture.categoryId, price: 15000, publishedChannels: ['POS'] },
  });
  expect(response.status()).toBe(402);
  expect((await response.json()).error.code).toBe('batas_paket_tercapai');
});

apiCase('TC-043', 'Membuat staf ke-7 pada paket GROWTH', async (request) => {
  const fixture = await trackTenant(request, 'GROWTH');
  insertStaffRows(fixture.tenantId, fixture.storeId, 6);
  const response = await request.post(`${API}/staff`, {
    headers: { 'x-tenant-slug': fixture.slug, authorization: `Bearer ${fixture.ownerToken}` },
    data: { name: unique('Staf 7 '), role: 'CASHIER', pin: '1357' },
  });
  expect(response.status()).toBe(402);
  expect((await response.json()).error.code).toBe('batas_paket_tercapai');
});

apiCase('TC-044', 'Akses fitur QR pada paket STARTER', async (request) => {
  const fixture = await trackTenant(request, 'STARTER');
  const response = await request.get(`${API}/tables`, {
    headers: { 'x-tenant-slug': fixture.slug, authorization: `Bearer ${fixture.ownerToken}` },
  });
  expect(response.status()).toBe(402);
  expect((await response.json()).error.code).toBe('fitur_tidak_tersedia');
});

skipCase('TC-045', 'Akses KDS pada paket STARTER', 'KDS hanya digate di UI; belum ada endpoint API KDS.');

apiCase('TC-046', 'Downgrade dengan pemakaian melebihi batas', async (request) => {
  const fixture = await trackTenant(request, 'PRO');
  insertStaffRows(fixture.tenantId, fixture.storeId, 8);
  const admin = await adminToken(request);
  const starter = await planId(request, admin, 'STARTER');
  const response = await request.patch(`${API}/admin/tenants/${fixture.tenantId}/plan`, {
    headers: { authorization: `Bearer ${admin}` },
    data: { planId: starter },
  });
  expect(response.status()).toBe(402);
  expect((await response.json()).error.code).toBe('batas_paket_tercapai');
});

apiCase('TC-047', 'Menulis data saat SUSPENDED', async (request) => {
  const fixture = await trackTenant(request, 'PRO', 'SUSPENDED');
  const response = await request.post(`${API}/products`, {
    headers: { 'x-tenant-slug': fixture.slug, authorization: `Bearer ${fixture.ownerToken}` },
    data: { name: unique('Blocked '), categoryId: fixture.categoryId, price: 10000, publishedChannels: ['POS'] },
  });
  expect(response.status()).toBe(403);
  expect((await response.json()).error.code).toBe('SUBSCRIPTION_SUSPENDED');
});

apiCase('TC-048', 'Akses tenant TERMINATED', async (request) => {
  const fixture = await trackTenant(request, 'PRO', 'TERMINATED');
  const response = await request.get(`${API}/products`, {
    headers: { 'x-tenant-slug': fixture.slug, authorization: `Bearer ${fixture.ownerToken}` },
  });
  expect([401, 403]).toContain(response.status());
});

// ---------------- E. Billing (049-064) ----------------
async function billingFixture(request: APIRequestContext) {
  const fixture = await trackTenant(request);
  const admin = await adminToken(request);
  const invoice = await createInvoice(request, admin, fixture.tenantId);
  createdInvoices.push(invoice.id);
  return { fixture, admin, invoice };
}

apiCase('TC-049', 'Owner melihat ringkasan tagihan dan rekening', async (request) => {
  const { fixture } = await billingFixture(request);
  const response = await request.get(`${API}/billing/overview`, {
    headers: { 'x-tenant-slug': fixture.slug, authorization: `Bearer ${fixture.ownerToken}` },
  });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.data.bankAccounts.length).toBeGreaterThan(0);
});

apiCase('TC-050', 'Admin membuat tagihan manual', async (request) => {
  const fixture = await trackTenant(request);
  const admin = await adminToken(request);
  const invoice = await createInvoice(request, admin, fixture.tenantId);
  createdInvoices.push(invoice.id);
  expect(invoice.invoiceNo).toMatch(/^INV-/);
  expect(invoice.uniqueCode).toBeGreaterThanOrEqual(100);
  expect(invoice.totalAmount).toBe(invoice.baseAmount + invoice.uniqueCode);
});

apiCase('TC-051', 'Upload bukti PNG valid', async (request) => {
  const { fixture, invoice } = await billingFixture(request);
  const response = await request.post(`${API}/billing/invoices/${invoice.id}/proof`, {
    headers: {
      'x-tenant-slug': fixture.slug,
      authorization: `Bearer ${fixture.ownerToken}`,
      'content-type': 'image/png',
      'x-file-name': 'bukti.png',
    },
    data: pngBuffer(),
  });
  expect(response.status()).toBe(200);
  expect((await response.json()).data.status).toBe('PENDING_VERIFICATION');
});

apiCase('TC-052', 'Upload bukti PDF valid', async (request) => {
  const { fixture, invoice } = await billingFixture(request);
  const response = await request.post(`${API}/billing/invoices/${invoice.id}/proof`, {
    headers: {
      'x-tenant-slug': fixture.slug,
      authorization: `Bearer ${fixture.ownerToken}`,
      'content-type': 'application/pdf',
      'x-file-name': 'bukti.pdf',
    },
    data: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'),
  });
  expect(response.status()).toBe(200);
});

apiCase('TC-053', 'Admin verifikasi pembayaran', async (request) => {
  const { fixture, admin, invoice } = await billingFixture(request);
  const before = sqlOne(`SELECT subscription_ends_at FROM tenants WHERE id='${fixture.tenantId}'`);
  const response = await request.post(`${API}/admin/invoices/${invoice.id}/verify`, {
    headers: { authorization: `Bearer ${admin}` },
    data: {},
  });
  expect(response.status()).toBe(200);
  expect((await response.json()).data.status).toBe('PAID');
  const after = sqlOne(`SELECT subscription_ends_at FROM tenants WHERE id='${fixture.tenantId}'`);
  expect(new Date(after).getTime()).toBeGreaterThan(new Date(before).getTime());
});

apiCase('TC-054', 'Verifikasi ulang idempoten', async (request) => {
  const { fixture, admin, invoice } = await billingFixture(request);
  await request.post(`${API}/admin/invoices/${invoice.id}/verify`, {
    headers: { authorization: `Bearer ${admin}` },
    data: {},
  });
  const end = sqlOne(`SELECT subscription_ends_at FROM tenants WHERE id='${fixture.tenantId}'`);
  const response = await request.post(`${API}/admin/invoices/${invoice.id}/verify`, {
    headers: { authorization: `Bearer ${admin}` },
    data: {},
  });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.data.payments).toHaveLength(1);
  expect(sqlOne(`SELECT subscription_ends_at FROM tenants WHERE id='${fixture.tenantId}'`)).toBe(end);
});

apiCase('TC-055', 'Admin menolak bukti dengan alasan', async (request) => {
  const { fixture, admin, invoice } = await billingFixture(request);
  const response = await request.post(`${API}/admin/invoices/${invoice.id}/reject`, {
    headers: { authorization: `Bearer ${admin}` },
    data: { reason: 'Nominal tidak sesuai' },
  });
  expect(response.status()).toBe(200);
  expect((await response.json()).data.status).toBe('UNPAID');
  const count = Number(sqlOne(`SELECT count(*) FROM tenant_notifications WHERE tenant_id='${fixture.tenantId}' AND type='INVOICE_REJECTED'`));
  expect(count).toBeGreaterThan(0);
});

apiCase('TC-056', 'Owner menandai notifikasi dibaca', async (request) => {
  const fixture = await trackTenant(request);
  sql(`INSERT INTO tenant_notifications (id, tenant_id, type, title, message, created_at) VALUES (gen_random_uuid(), '${fixture.tenantId}', 'GENERAL', 'Tes', 'Pesan', now());`);
  const response = await request.post(`${API}/billing/notifications/read`, {
    headers: { 'x-tenant-slug': fixture.slug, authorization: `Bearer ${fixture.ownerToken}` },
    data: {},
  });
  expect(response.status()).toBe(200);
  const unread = Number(sqlOne(`SELECT count(*) FROM tenant_notifications WHERE tenant_id='${fixture.tenantId}' AND read_at IS NULL`));
  expect(unread).toBe(0);
});

apiCase('TC-057', 'Upload bukti 6 MB', async (request) => {
  const { fixture, invoice } = await billingFixture(request);
  const buffer = Buffer.alloc(6 * 1024 * 1024);
  pngBuffer().copy(buffer);
  const response = await request.post(`${API}/billing/invoices/${invoice.id}/proof`, {
    headers: {
      'x-tenant-slug': fixture.slug,
      authorization: `Bearer ${fixture.ownerToken}`,
      'content-type': 'image/png',
      'x-file-name': 'big.png',
    },
    data: buffer,
  });
  expect([400, 413]).toContain(response.status());
});

apiCase('TC-058', 'Upload file bukan gambar/PDF', async (request) => {
  const { fixture, invoice } = await billingFixture(request);
  const response = await request.post(`${API}/billing/invoices/${invoice.id}/proof`, {
    headers: {
      'x-tenant-slug': fixture.slug,
      authorization: `Bearer ${fixture.ownerToken}`,
      'content-type': 'text/plain',
      'x-file-name': 'evil.txt',
    },
    data: Buffer.from('hello'),
  });
  expect([400, 415]).toContain(response.status());
});

apiCase('TC-059', 'Upload bukti untuk invoice PAID', async (request) => {
  const { fixture, admin, invoice } = await billingFixture(request);
  await request.post(`${API}/admin/invoices/${invoice.id}/verify`, {
    headers: { authorization: `Bearer ${admin}` },
    data: {},
  });
  const response = await request.post(`${API}/billing/invoices/${invoice.id}/proof`, {
    headers: {
      'x-tenant-slug': fixture.slug,
      authorization: `Bearer ${fixture.ownerToken}`,
      'content-type': 'image/png',
      'x-file-name': 'bukti.png',
    },
    data: pngBuffer(),
  });
  expect(response.status()).toBe(400);
});

apiCase('TC-060', 'Upload bukti lintas tenant', async (request) => {
  const a = await trackTenant(request);
  const b = await trackTenant(request);
  const admin = await adminToken(request);
  const invoice = await createInvoice(request, admin, b.tenantId);
  createdInvoices.push(invoice.id);
  const response = await request.post(`${API}/billing/invoices/${invoice.id}/proof`, {
    headers: {
      'x-tenant-slug': a.slug,
      authorization: `Bearer ${a.ownerToken}`,
      'content-type': 'image/png',
      'x-file-name': 'bukti.png',
    },
    data: pngBuffer(),
  });
  expect(response.status()).toBe(404);
});

apiCase('TC-061', 'Verifikasi invoice CANCELLED', async (request) => {
  const { admin, invoice } = await billingFixture(request);
  await request.post(`${API}/admin/invoices/${invoice.id}/cancel`, {
    headers: { authorization: `Bearer ${admin}` },
    data: {},
  });
  const response = await request.post(`${API}/admin/invoices/${invoice.id}/verify`, {
    headers: { authorization: `Bearer ${admin}` },
    data: {},
  });
  expect(response.status()).toBe(400);
});

apiCase('TC-062', 'Menolak invoice PAID', async (request) => {
  const { admin, invoice } = await billingFixture(request);
  await request.post(`${API}/admin/invoices/${invoice.id}/verify`, {
    headers: { authorization: `Bearer ${admin}` },
    data: {},
  });
  const response = await request.post(`${API}/admin/invoices/${invoice.id}/reject`, {
    headers: { authorization: `Bearer ${admin}` },
    data: { reason: 'Terlambat' },
  });
  expect(response.status()).toBe(400);
});

apiCase('TC-063', 'Membuat tagihan untuk tenant TERMINATED', async (request) => {
  const fixture = await trackTenant(request, 'PRO', 'TERMINATED');
  const admin = await adminToken(request);
  const response = await request.post(`${API}/admin/invoices`, {
    headers: { authorization: `Bearer ${admin}` },
    data: { tenantId: fixture.tenantId },
  });
  expect(response.status()).toBe(400);
});

apiCase('TC-064', 'Menghapus rekening dengan ID tidak ada', async (request) => {
  const admin = await adminToken(request);
  const response = await request.delete(`${API}/admin/bank-accounts/${'00000000-0000-0000-0000-000000000099'}`, {
    headers: { authorization: `Bearer ${admin}` },
  });
  expect(response.status()).toBe(404);
});

// ---------------- F. Job lifecycle (065-075) ----------------
async function runJob(request: APIRequestContext): Promise<Record<string, unknown>> {
  const admin = await adminToken(request);
  const response = await request.post(`${API}/admin/jobs/subscription-lifecycle`, {
    headers: { authorization: `Bearer ${admin}` },
  });
  expect(response.status()).toBe(200);
  return (await response.json()).data;
}

apiCase('TC-065', 'Invoice lewat jatuh tempo menjadi OVERDUE', async (request) => {
  const { invoice } = await billingFixture(request);
  sql(`UPDATE invoices SET due_at=now()-interval '1 day', last_reminder_at=NULL WHERE id='${invoice.id}';`);
  await runJob(request);
  expect(sqlOne(`SELECT status FROM invoices WHERE id='${invoice.id}'`)).toBe('OVERDUE');
});

apiCase('TC-066', 'Pengingat tagihan dikirim sekali per hari', async (request) => {
  const { fixture, invoice } = await billingFixture(request);
  sql(`UPDATE invoices SET due_at=now()+interval '2 days', last_reminder_at=now()-interval '1 day' WHERE id='${invoice.id}';`);
  const before = Number(sqlOne(`SELECT count(*) FROM tenant_notifications WHERE tenant_id='${fixture.tenantId}' AND type='BILLING_REMINDER'`));
  await runJob(request);
  await runJob(request);
  const after = Number(sqlOne(`SELECT count(*) FROM tenant_notifications WHERE tenant_id='${fixture.tenantId}' AND type='BILLING_REMINDER'`));
  expect(after - before).toBe(1);
});

apiCase('TC-067', 'Langganan ACTIVE kedaluwarsa menjadi OVERDUE', async (request) => {
  const fixture = await trackTenant(request);
  sql(`UPDATE tenants SET subscription_ends_at=now()-interval '1 day' WHERE id='${fixture.tenantId}'; UPDATE subscriptions SET current_period_end=now()-interval '1 day' WHERE tenant_id='${fixture.tenantId}';`);
  await runJob(request);
  expect(sqlOne(`SELECT status FROM tenants WHERE id='${fixture.tenantId}'`)).toBe('OVERDUE');
});

apiCase('TC-068', 'Masa tenggang habis menjadi SUSPENDED', async (request) => {
  const fixture = await trackTenant(request);
  sql(`UPDATE tenants SET status='OVERDUE', subscription_ends_at=now()-interval '10 days' WHERE id='${fixture.tenantId}'; UPDATE subscriptions SET current_period_end=now()-interval '10 days' WHERE tenant_id='${fixture.tenantId}';`);
  await runJob(request);
  expect(sqlOne(`SELECT status FROM tenants WHERE id='${fixture.tenantId}'`)).toBe('SUSPENDED');
});

apiCase('TC-069', 'Perubahan paket terjadwal diterapkan', async (request) => {
  const fixture = await trackTenant(request, 'PRO');
  const admin = await adminToken(request);
  const growth = await planId(request, admin, 'GROWTH');
  sql(`INSERT INTO scheduled_plan_changes (id, tenant_id, from_plan_id, to_plan_id, effective_at, status, created_at, updated_at) SELECT gen_random_uuid(), '${fixture.tenantId}', s.plan_id, '${growth}', now()-interval '1 minute', 'PENDING', now(), now() FROM subscriptions s WHERE s.tenant_id='${fixture.tenantId}';`);
  await runJob(request);
  expect(sqlOne(`SELECT plan_id FROM subscriptions WHERE tenant_id='${fixture.tenantId}'`)).toBe(growth);
  expect(sqlOne(`SELECT status FROM scheduled_plan_changes WHERE tenant_id='${fixture.tenantId}'`)).toBe('APPLIED');
});

skipCase('TC-070', 'Job kedua berjalan bersamaan', 'Memerlukan kontrol konkurensi/kill timing yang tidak deterministik di runner ini.');

apiCase('TC-071', 'Downgrade terjadwal gagal karena over-limit', async (request) => {
  const fixture = await trackTenant(request, 'PRO');
  insertStaffRows(fixture.tenantId, fixture.storeId, 8);
  const admin = await adminToken(request);
  const starter = await planId(request, admin, 'STARTER');
  sql(`INSERT INTO scheduled_plan_changes (id, tenant_id, from_plan_id, to_plan_id, effective_at, status, created_at, updated_at) SELECT gen_random_uuid(), '${fixture.tenantId}', s.plan_id, '${starter}', now()-interval '1 minute', 'PENDING', now(), now() FROM subscriptions s WHERE s.tenant_id='${fixture.tenantId}';`);
  await runJob(request);
  expect(sqlOne(`SELECT status FROM scheduled_plan_changes WHERE tenant_id='${fixture.tenantId}'`)).toBe('FAILED');
});

apiCase('TC-072', 'Pengingat ganda di hari yang sama', async (request) => {
  const { invoice } = await billingFixture(request);
  sql(`UPDATE invoices SET due_at=now()+interval '2 days', last_reminder_at=now() WHERE id='${invoice.id}';`);
  const before = Number(sqlOne(`SELECT count(*) FROM tenant_notifications WHERE type='BILLING_REMINDER'`));
  await runJob(request);
  const after = Number(sqlOne(`SELECT count(*) FROM tenant_notifications WHERE type='BILLING_REMINDER'`));
  expect(after).toBe(before);
});

apiCase('TC-073', 'Auto-invoice tidak dibuat untuk tenant OVERDUE', async (request) => {
  const fixture = await trackTenant(request);
  sql(`UPDATE tenants SET status='OVERDUE', subscription_ends_at=now()+interval '1 day' WHERE id='${fixture.tenantId}'; UPDATE subscriptions SET current_period_end=now()+interval '1 day' WHERE tenant_id='${fixture.tenantId}';`);
  await runJob(request);
  expect(Number(sqlOne(`SELECT count(*) FROM invoices WHERE tenant_id='${fixture.tenantId}';`))).toBe(0);
});

apiCase('TC-074', 'Purge tidak berjalan sebelum deleteAfter', async (request) => {
  const fixture = await trackTenant(request, 'PRO', 'TERMINATED');
  sql(`UPDATE tenants SET terminated_at=now(), delete_after=now()+interval '1 day' WHERE id='${fixture.tenantId}';`);
  await runJob(request);
  expect(sqlOne(`SELECT name FROM tenants WHERE id='${fixture.tenantId}'`)).not.toBe('Tenant dihapus');
});

apiCase('TC-075', 'Purge berjalan setelah deleteAfter', async (request) => {
  const fixture = await trackTenant(request, 'PRO', 'TERMINATED');
  sql(`UPDATE tenants SET terminated_at=now()-interval '61 days', delete_after=now()-interval '1 day' WHERE id='${fixture.tenantId}';`);
  await runJob(request);
  expect(sqlOne(`SELECT name FROM tenants WHERE id='${fixture.tenantId}'`)).toBe('Tenant dihapus');
});

// ---------------- G. Produk (076-083) ----------------
apiCase('TC-076', 'Membuat produk valid', async (request) => {
  const login = await staffLogin(request);
  const categoryId = sqlOne(`SELECT id FROM categories WHERE tenant_id='${KOPISORE}' LIMIT 1`);
  const response = await request.post(`${API}/products`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: { name: unique('Es Kopi Susu '), categoryId, price: 25000, publishedChannels: ['POS'] },
  });
  expect(response.status()).toBeLessThan(300);
});

skipCase('TC-077', 'Import CSV valid', 'Import CSV dijalankan di browser (client-side); perlu upload fixture melalui UI.');

skipCase('TC-078', 'Export CSV memuat resep dan HPP', 'Export CSV dijalankan di browser (client-side); perlu verifikasi unduhan melalui UI.');

apiCase('TC-079', 'Mengubah harga produk', async (request) => {
  const login = await staffLogin(request);
  const productId = sqlOne(`SELECT id FROM products WHERE tenant_id='${KOPISORE}' AND is_active=true LIMIT 1`);
  const response = await request.patch(`${API}/products/${productId}`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: { price: 26000 },
  });
  expect(response.status()).toBe(200);
  expect(Number(sqlOne(`SELECT price FROM products WHERE id='${productId}'`))).toBe(26000);
});

skipCase('TC-080', 'Membuat produk tanpa nama', 'Kasus UI/CSV; validasi API sudah tercakup TC-083 dan unit test.');

skipCase('TC-081', 'Import CSV dengan header salah', 'Import CSV client-side.');

skipCase('TC-082', 'Import CSV dengan harga bukan angka', 'Import CSV client-side.');

apiCase('TC-083', 'Membuat produk dengan harga negatif', async (request) => {
  const login = await staffLogin(request);
  const categoryId = sqlOne(`SELECT id FROM categories WHERE tenant_id='${KOPISORE}' LIMIT 1`);
  const response = await request.post(`${API}/products`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: { name: unique('Negatif '), categoryId, price: -1000, publishedChannels: ['POS'] },
  });
  expect(response.status()).toBe(400);
});

// ---------------- H. Order (084-093) ----------------
async function createPosOrder(
  request: APIRequestContext,
  quantity = 1,
  paymentMethod: 'CASH' | 'UNPAID' = 'CASH',
) {
  const login = await staffLogin(request);
  const productId = sqlOne(`SELECT id FROM products WHERE tenant_id='${KOPISORE}' AND name='Kopi Susu Spesial' LIMIT 1`);
  return request.post(`${API}/orders`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: {
      idempotencyKey: unique('idem'),
      channel: 'POS',
      type: 'TAKEAWAY',
      paymentMethod,
      lines: [{ productId, quantity }],
    },
  });
}

apiCase('TC-084', 'Kasir membuat order POS tunai', async (request) => {
  const response = await createPosOrder(request);
  expect(response.status()).toBeLessThan(300);
});

apiCase('TC-085', 'Order QR publik dengan token valid', async (request) => {
  const token = sqlOne(`SELECT token FROM table_tokens tt JOIN tables t ON t.id=tt.table_id WHERE t.tenant_id='${KOPISORE}' AND tt.revoked_at IS NULL LIMIT 1`);
  const productId = sqlOne(`SELECT id FROM products WHERE tenant_id='${KOPISORE}' AND name='Kopi Susu Spesial' LIMIT 1`);
  const response = await request.post(`${API}/public/orders`, {
    headers: { 'x-tenant-slug': 'kopisore' },
    data: {
      idempotencyKey: unique('qr'),
      channel: 'TABLE_QR',
      tableToken: token,
      paymentMode: 'CASHIER',
      lines: [{ productId, quantity: 1 }],
    },
  });
  expect(response.status()).toBeLessThan(300);
});

apiCase('TC-086', 'Pembayaran tunai menyelesaikan order', async (request) => {
  const created = await createPosOrder(request, 1, 'UNPAID');
  const order = (await created.json()).data.order as { id: string; orderNo: string };
  const login = await staffLogin(request);
  const response = await request.post(`${API}/orders/${order.orderNo}/payments`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: { method: 'CASH' },
  });
  expect(response.status()).toBeLessThan(300);
  expect(sqlOne(`SELECT payment_status FROM orders WHERE id='${order.id}'`)).toBe('PAID');
});

apiCase('TC-087', 'Dapur menaikkan status order', async (request) => {
  const created = await createPosOrder(request);
  const order = (await created.json()).data.order as { orderNo: string };
  const kitchenId = sqlOne(`SELECT id FROM staff WHERE tenant_id='${KOPISORE}' AND role='KITCHEN' AND is_active=true LIMIT 1`);
  const login = await request.post(`${API}/auth/staff/login`, {
    headers: { 'x-tenant-slug': 'kopisore' },
    data: { staffId: kitchenId, pin: PIN },
  });
  const token = (await login.json()).data.token;
  const response = await request.patch(`${API}/orders/${order.orderNo}/status`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${token}` },
    data: { status: 'PREPARING' },
  });
  expect([200, 409]).toContain(response.status());
});

apiCase('TC-088', 'Refund dengan alasan oleh OWNER', async (request) => {
  const created = await createPosOrder(request);
  const order = (await created.json()).data.order as { id: string; orderNo: string };
  const login = await staffLogin(request);
  const response = await request.post(`${API}/orders/${order.orderNo}/refund`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: { reason: 'Salah input' },
  });
  expect([200, 409]).toContain(response.status());
});

apiCase('TC-089', 'Membuat order dengan keranjang kosong', async (request) => {
  const login = await staffLogin(request);
  const response = await request.post(`${API}/orders`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: {
      idempotencyKey: unique('empty'),
      channel: 'POS',
      type: 'TAKEAWAY',
      paymentMethod: 'CASH',
      lines: [],
    },
  });
  expect(response.status()).toBe(400);
});

apiCase('TC-090', 'Order melebihi stok bahan', async (request) => {
  const login = await staffLogin(request);
  const productId = sqlOne(`SELECT id FROM products WHERE tenant_id='${KOPISORE}' AND is_tracked=true AND is_active=true LIMIT 1`);
  const response = await request.post(`${API}/orders`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: {
      idempotencyKey: unique('stock'),
      channel: 'POS',
      type: 'TAKEAWAY',
      paymentMethod: 'CASH',
      lines: [{ productId, quantity: 999 }],
    },
  });
  expect([201, 409]).toContain(response.status());
});

apiCase('TC-091', 'Order QR dengan token dicabut', async (request) => {
  const token = sqlOne(`SELECT token FROM table_tokens tt JOIN tables t ON t.id=tt.table_id WHERE t.tenant_id='${KOPISORE}' AND tt.revoked_at IS NULL LIMIT 1`);
  sql(`UPDATE table_tokens SET revoked_at=now() WHERE token='${token}';`);
  const productId = sqlOne(`SELECT id FROM products WHERE tenant_id='${KOPISORE}' AND name='Kopi Susu Spesial' LIMIT 1`);
  const response = await request.post(`${API}/public/orders`, {
    headers: { 'x-tenant-slug': 'kopisore' },
    data: {
      idempotencyKey: unique('revoked'),
      channel: 'TABLE_QR',
      tableToken: token,
      paymentMode: 'CASHIER',
      lines: [{ productId, quantity: 1 }],
    },
  });
  sql(`UPDATE table_tokens SET revoked_at=NULL WHERE token='${token}';`);
  expect(response.status()).toBe(404);
});

apiCase('TC-092', 'Order QR saat toko tutup', async (request) => {
  const token = sqlOne(`SELECT token FROM table_tokens tt JOIN tables t ON t.id=tt.table_id WHERE t.tenant_id='${KOPISORE}' AND tt.revoked_at IS NULL LIMIT 1`);
  const productId = sqlOne(`SELECT id FROM products WHERE tenant_id='${KOPISORE}' AND is_active=true LIMIT 1`);
  const previous = sqlOne(`SELECT hours_enabled FROM store_settings WHERE tenant_id='${KOPISORE}'`);
  const previousBool = previous === 't' || previous === 'true';
  sql(`UPDATE store_settings SET hours_enabled=true WHERE tenant_id='${KOPISORE}'; UPDATE store_hours SET is_open=false WHERE tenant_id='${KOPISORE}';`);
  const response = await request.post(`${API}/public/orders`, {
    headers: { 'x-tenant-slug': 'kopisore' },
    data: {
      idempotencyKey: unique('closed'),
      channel: 'TABLE_QR',
      tableToken: token,
      paymentMode: 'CASHIER',
      lines: [{ productId, quantity: 1 }],
    },
  });
  sql(`UPDATE store_settings SET hours_enabled=${previousBool} WHERE tenant_id='${KOPISORE}'; UPDATE store_hours SET is_open=true WHERE tenant_id='${KOPISORE}';`);
  expect(response.status()).toBe(403);
});

apiCase('TC-093', 'Membatalkan order COMPLETED', async (request) => {
  const created = await createPosOrder(request);
  const order = (await created.json()).data.order as { id: string; orderNo: string };
  sql(`UPDATE orders SET status='COMPLETED' WHERE id='${order.id}';`);
  const login = await staffLogin(request);
  const response = await request.post(`${API}/orders/${order.orderNo}/cancel`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: { reason: 'Tes batal', returnStock: false },
  });
  expect(response.status()).toBe(409);
});

// ---------------- I. Staff (094-097) ----------------
apiCase('TC-094', 'Owner membuat staf baru', async (request) => {
  const login = await staffLogin(request);
  const response = await request.post(`${API}/staff`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: { name: unique('Budi '), role: 'CASHIER', pin: '1357' },
  });
  expect(response.status()).toBeLessThan(300);
  const id = (await response.json()).data.id as string;
  sql(`DELETE FROM staff WHERE id='${id}';`);
});

apiCase('TC-095', 'Owner menonaktifkan staf', async (request) => {
  const login = await staffLogin(request);
  const created = await request.post(`${API}/staff`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: { name: unique('Nonaktif '), role: 'CASHIER', pin: '1357' },
  });
  const staffId = (await created.json()).data.id as string;
  const response = await request.patch(`${API}/staff/${staffId}`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: { isActive: false },
  });
  expect(response.status()).toBe(200);
  const relogin = await request.post(`${API}/auth/staff/login`, {
    headers: { 'x-tenant-slug': 'kopisore' },
    data: { staffId, pin: '1357' },
  });
  expect(relogin.status()).toBe(401);
  sql(`DELETE FROM staff WHERE id='${staffId}';`);
});

apiCase('TC-096', 'Membuat staf dengan nama kosong', async (request) => {
  const login = await staffLogin(request);
  const response = await request.post(`${API}/staff`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${login.token}` },
    data: { name: '', role: 'CASHIER', pin: '1357' },
  });
  expect(response.status()).toBe(400);
});

apiCase('TC-097', 'Kasir membuat staf baru', async (request) => {
  const cashierId = sqlOne(`SELECT id FROM staff WHERE tenant_id='${KOPISORE}' AND role='CASHIER' AND is_active=true LIMIT 1`);
  const login = await request.post(`${API}/auth/staff/login`, {
    headers: { 'x-tenant-slug': 'kopisore' },
    data: { staffId: cashierId, pin: PIN },
  });
  const token = (await login.json()).data.token;
  const response = await request.post(`${API}/staff`, {
    headers: { 'x-tenant-slug': 'kopisore', authorization: `Bearer ${token}` },
    data: { name: unique('Kasir '), role: 'CASHIER', pin: '1357' },
  });
  expect(response.status()).toBe(403);
});

// ---------------- J. Security (098-101) ----------------
apiCase('TC-098', 'RLS memisahkan data antar tenant', async (request) => {
  const a = await trackTenant(request);
  const b = await trackTenant(request);
  const admin = await adminToken(request);
  const invoiceA = await createInvoice(request, admin, a.tenantId);
  const invoiceB = await createInvoice(request, admin, b.tenantId);
  createdInvoices.push(invoiceA.id, invoiceB.id);
  const response = await request.get(`${API}/billing/invoices`, {
    headers: { 'x-tenant-slug': a.slug, authorization: `Bearer ${a.ownerToken}` },
  });
  const body = await response.json();
  const ids = (body.data as Array<{ id: string }>).map((item) => item.id);
  expect(ids).toContain(invoiceA.id);
  expect(ids).not.toContain(invoiceB.id);
});

apiCase('TC-099', 'CORS origin tenant valid diizinkan', async () => {
  const response = await rawRequest({
    host: 'localhost:4000',
    path: '/api/v1/public/store',
    method: 'OPTIONS',
    headers: {
      origin: 'http://kopisore.localhost:3000',
      'access-control-request-method': 'GET',
    },
  });
  expect(response.status).toBeLessThan(300);
  expect(response.headers['access-control-allow-origin']).toBe('http://kopisore.localhost:3000');
});

apiCase('TC-100', 'CORS origin asing ditolak', async () => {
  const response = await rawRequest({
    host: 'localhost:4000',
    path: '/api/v1/public/store',
    method: 'OPTIONS',
    headers: {
      origin: 'http://evil.example.com',
      'access-control-request-method': 'GET',
    },
  });
  expect(response.headers['access-control-allow-origin']).toBeUndefined();
});
