import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { buildApp } from '../src/app';
import { resetEnvCache } from '../src/env';
import { prismaAdmin } from '../src/lib/prisma';
import { generateInvoice } from '../src/modules/billing/invoice-service';
import type * as Jobs from '../src/modules/billing/jobs';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

// Siklus penuh mengubah status tenant seed yang dipakai tes lain; rute diuji dengan siklus tiruan,
// idempotensi tagihan diuji langsung pada tenant uji sendiri.
const lifecycle = vi.hoisted(() => vi.fn(async () => ({ skipped: false, invoicesGenerated: 0 })));
vi.mock('../src/modules/billing/jobs', async (importOriginal) => ({
  ...(await importOriginal<typeof Jobs>()),
  runBillingLifecycle: lifecycle,
}));

const TOKEN = 'cron-token-uji-0123456789-abcdefghijkl';
type App = Awaited<ReturnType<typeof buildApp>>;

describe('POST /internal/run-billing', () => {
  let app: App;
  const tenantIds: string[] = [];
  const run = (token?: string) =>
    app.inject({
      method: 'POST',
      url: '/internal/run-billing',
      headers: { host: 'localhost', ...(token === undefined ? {} : { 'x-token': token }) },
    });

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    delete process.env.BILLING_CRON_TOKEN;
    resetEnvCache();
    await cleanupTenants(tenantIds);
    await app.close();
  });

  it('mati (404) bila BILLING_CRON_TOKEN kosong', async () => {
    delete process.env.BILLING_CRON_TOKEN;
    resetEnvCache();
    expect((await run(TOKEN)).statusCode).toBe(404);
    expect(lifecycle).not.toHaveBeenCalled();
  });

  it('token hilang atau salah -> 401 tanpa menjalankan siklus', async () => {
    process.env.BILLING_CRON_TOKEN = TOKEN;
    resetEnvCache();
    expect((await run()).statusCode).toBe(401);
    expect((await run(`${TOKEN}x`)).statusCode).toBe(401);
    expect((await run('pendek')).statusCode).toBe(401);
    expect(lifecycle).not.toHaveBeenCalled();
  });

  it('token benar -> menjalankan siklus dan mengembalikan ringkasannya', async () => {
    process.env.BILLING_CRON_TOKEN = TOKEN;
    resetEnvCache();
    const response = await run(TOKEN);
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual({ skipped: false, invoicesGenerated: 0 });
    expect(lifecycle).toHaveBeenCalledTimes(1);
  });

  it('tagihan idempoten: dipanggil dua kali untuk periode yang sama hanya membuat satu tagihan', async () => {
    const { tenantId } = await tenantOnPlan(app, 'BASIC', tenantIds);
    const first = await generateInvoice({ tenantId });
    const second = await generateInvoice({ tenantId });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(await prismaAdmin.invoice.count({ where: { tenantId } })).toBe(1);
  });
});
