import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import type { APIRequestContext } from '@playwright/test';

function loadEnv(): void {
  const file = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const index = line.indexOf('=');
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadEnv();

const DATABASE_URL = (process.env.DATABASE_URL ?? '').replace(/\?.*$/, '');
export const API = 'http://localhost:4000/api/v1';
export const PROXY = 'http://127.0.0.1:3000';
export const BASE_DOMAIN = process.env.BASE_DOMAIN ?? 'localhost';
export const ADMIN_SUBDOMAIN = process.env.ADMIN_SUBDOMAIN ?? 'admin';
export const PIN = process.env.SEED_OWNER_PIN ?? '2468';
export const ADMIN_EMAIL = process.env.ADMIN_BOOTSTRAP_EMAIL ?? '';
export const ADMIN_PASSWORD = process.env.ADMIN_BOOTSTRAP_PASSWORD ?? '';

export function sql(query: string): string {
  return execFileSync('psql', [DATABASE_URL, '-v', 'ON_ERROR_STOP=1', '-Atc', query], {
    encoding: 'utf8',
  }).trim();
}

export function sqlOne(query: string): string {
  const out = sql(query);
  return out.split('\n')[0] ?? '';
}

export function unique(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(0, 28);
}

export interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  json: <T = unknown>() => T;
}

export function rawRequest(options: {
  host: string;
  path: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  port?: number;
}): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: options.port ?? 4000,
        method: options.method ?? 'GET',
        path: options.path,
        headers: {
          host: options.host,
          ...(options.body ? { 'content-length': Buffer.byteLength(options.body) } : {}),
          ...(options.headers ?? {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body,
            json: <T = unknown>() => JSON.parse(body) as T,
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

export async function adminToken(request: APIRequestContext): Promise<string> {
  const response = await request.post(`${API}/admin/auth/login`, {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  if (!response.ok()) throw new Error(`admin login failed: ${response.status()} ${await response.text()}`);
  return (await response.json()).data.accessToken as string;
}

export function ownerStaffId(tenantSlug = 'kopisore'): string {
  return sqlOne(
    `SELECT s.id FROM staff s JOIN tenants t ON t.id = s.tenant_id WHERE t.slug = '${tenantSlug}' AND s.role = 'OWNER' AND s.is_active = true LIMIT 1`,
  );
}

export function tenantIdBySlug(slug: string): string {
  return sqlOne(`SELECT id FROM tenants WHERE slug = '${slug}'`);
}

export async function staffLogin(
  request: APIRequestContext,
  tenantSlug = 'kopisore',
  pin = PIN,
): Promise<{ token: string; refreshToken: string; staffId: string; setCookie: string[] }> {
  const staffId = ownerStaffId(tenantSlug);
  const response = await request.post(`${API}/auth/staff/login`, {
    headers: { 'x-tenant-slug': tenantSlug },
    data: { staffId, pin },
  });
  const body = await response.json();
  if (!response.ok()) throw new Error(`staff login ${tenantSlug} failed: ${response.status()} ${JSON.stringify(body)}`);
  return {
    token: body.data.token,
    refreshToken: body.data.refreshToken,
    staffId,
    setCookie: response.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value),
  };
}

export async function planId(request: APIRequestContext, token: string, code: string): Promise<string> {
  const response = await request.get(`${API}/admin/plans`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const body = await response.json();
  const plan = (body.data as Array<{ id: string; code: string }>).find((item) => item.code === code);
  if (!plan) throw new Error(`plan ${code} not found`);
  return plan.id;
}

export interface TenantFixture {
  tenantId: string;
  slug: string;
  storeId: string;
  categoryId: string;
  staffId: string;
  ownerToken: string;
}

export async function provisionTenant(
  request: APIRequestContext,
  planCode = 'USAHA',
  overrides: { status?: string; name?: string } = {},
): Promise<TenantFixture> {
  const token = await adminToken(request);
  const selectedPlan = await planId(request, token, planCode);
  const slug = unique('e2e');
  const name = overrides.name ?? `E2E ${slug}`;
  const response = await request.post(`${API}/admin/tenants`, {
    headers: { authorization: `Bearer ${token}` },
    data: { name, slug, ownerName: 'E2E Owner', planId: selectedPlan, trialDays: 14 },
  });
  const body = await response.json();
  if (!response.ok()) throw new Error(`create tenant failed: ${response.status()} ${JSON.stringify(body)}`);
  const tenantId = body.data.id as string;

  const storeId = randomUUID();
  const categoryId = randomUUID();
  const staffId = randomUUID();
  const status = overrides.status ?? 'ACTIVE';

  sql(`
    BEGIN;
    UPDATE tenants SET status='${status}', trial_ends_at=NULL, subscription_ends_at=now()+interval '30 days', suspended_at=NULL, terminated_at=NULL, delete_after=NULL, updated_at=now() WHERE id='${tenantId}';
    UPDATE subscriptions SET current_period_start=now(), current_period_end=now()+interval '30 days', updated_at=now() WHERE tenant_id='${tenantId}';
    INSERT INTO stores (id, tenant_id, name, slug, tagline, address, city, phone, email, timezone, is_active, created_at, updated_at)
      VALUES ('${storeId}', '${tenantId}', '${name}', '${slug}', '', '', '', '', '', 'WIB', true, now(), now());
    INSERT INTO store_settings (id, tenant_id, store_id, created_at, updated_at) VALUES ('${randomUUID()}', '${tenantId}', '${storeId}', now(), now());
    INSERT INTO receipt_settings (id, tenant_id, store_id, created_at, updated_at) VALUES ('${randomUUID()}', '${tenantId}', '${storeId}', now(), now());
    INSERT INTO categories (id, tenant_id, store_id, name, sort_order, created_at, updated_at) VALUES ('${categoryId}', '${tenantId}', '${storeId}', 'E2E', 0, now(), now());
    INSERT INTO staff (id, tenant_id, store_id, name, role, pin_hash, is_active, must_change_pin, pin_updated_at, failed_pin_attempts, created_at, updated_at)
      SELECT '${staffId}', '${tenantId}', '${storeId}', 'E2E Owner', 'OWNER', pin_hash, true, false, now(), 0, now(), now()
      FROM staff WHERE tenant_id='00000000-0000-0000-0000-000000000001' AND role='OWNER' LIMIT 1;
    COMMIT;
  `);

  if (status === 'TERMINATED') {
    return { tenantId, slug, storeId, categoryId, staffId, ownerToken: 'terminated-token' };
  }

  const login = await staffLogin(request, slug);
  return { tenantId, slug, storeId, categoryId, staffId, ownerToken: login.token };
}

export function cleanupTenant(tenantId: string): void {
  if (!tenantId) return;
  sql(`DELETE FROM tenants WHERE id='${tenantId}';`);
}

export function insertProducts(tenantId: string, storeId: string, categoryId: string, count: number, offset = 0): void {
  if (count <= 0) return;
  sql(`
    INSERT INTO products (id, tenant_id, store_id, category_id, name, description, price, image_url, is_tracked, is_active, created_at, updated_at)
    SELECT gen_random_uuid(), '${tenantId}', '${storeId}', '${categoryId}', 'Produk E2E ${Date.now()} ' || g, '', 10000, '', false, true, now(), now()
    FROM generate_series(${offset + 1}, ${offset + count}) g;
  `);
}

export function insertStaffRows(tenantId: string, storeId: string, count: number): void {
  if (count <= 0) return;
  sql(`
    INSERT INTO staff (id, tenant_id, store_id, name, role, pin_hash, is_active, must_change_pin, pin_updated_at, failed_pin_attempts, created_at, updated_at)
    SELECT gen_random_uuid(), '${tenantId}', '${storeId}', 'Staf E2E ${Date.now()} ' || g, 'CASHIER',
      (SELECT pin_hash FROM staff WHERE tenant_id='00000000-0000-0000-0000-000000000001' AND role='OWNER' LIMIT 1),
      true, false, now(), 0, now(), now()
    FROM generate_series(1, ${count}) g;
  `);
}

export function insertStores(tenantId: string, count: number, prefix = 'outlet'): void {
  if (count <= 0) return;
  sql(`
    INSERT INTO stores (id, tenant_id, name, slug, tagline, address, city, phone, email, timezone, is_active, created_at, updated_at)
    SELECT gen_random_uuid(), '${tenantId}', 'Outlet E2E ' || g, '${prefix}-${Date.now().toString(36)}-' || g, '', '', '', '', '', 'WIB', true, now(), now()
    FROM generate_series(1, ${count}) g;
  `);
}

export async function createInvoice(
  request: APIRequestContext,
  token: string,
  tenantId: string,
  options: { dueDate?: string; baseAmount?: number } = {},
): Promise<{ id: string; invoiceNo: string; totalAmount: number; baseAmount: number; uniqueCode: number }> {
  const response = await request.post(`${API}/admin/invoices`, {
    headers: { authorization: `Bearer ${token}` },
    data: { tenantId, ...options },
  });
  const body = await response.json();
  if (!response.ok()) throw new Error(`create invoice failed: ${response.status()} ${JSON.stringify(body)}`);
  return body.data;
}

export function expiredToken(): string {
  const secret = process.env.JWT_SECRET ?? '';
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({ sub: randomUUID(), tenantId: '', storeId: '', name: 'Expired', role: 'OWNER', iat: 1, exp: 2 });
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export function adminByRole(role: 'FINANCE' | 'SUPPORT', request: APIRequestContext): Promise<string> {
  const email = `${role.toLowerCase()}-${Date.now()}@e2e.local`;
  sql(`
    INSERT INTO admin_users (id, email, name, password_hash, role, is_active, created_at, updated_at)
    SELECT gen_random_uuid(), '${email}', '${role} E2E', password_hash, '${role}', true, now(), now()
    FROM admin_users WHERE email='${ADMIN_EMAIL}';
  `);
  return request
    .post(`${API}/admin/auth/login`, { data: { email, password: ADMIN_PASSWORD } })
    .then(async (response) => {
      const body = await response.json();
      return body.data.accessToken as string;
    });
}

export function pngBuffer(): Buffer {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
}
