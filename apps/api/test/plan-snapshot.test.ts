import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { UNGATED_BEFORE_BASIC } from '@pos/shared';

import { buildApp } from '../src/app';
import { clearEntitlementsCache } from '../src/lib/entitlements';
import { prismaAdmin } from '../src/lib/prisma';
import { createTenant } from '../src/lib/tenant-provisioning';

// Paket lama yang tidak boleh berubah bagi tenant yang sudah ada (keputusan K2, 2026-12-04).
const OLD_PLANS = ['STARTER', 'GROWTH', 'PRO', 'USAHA'] as const;
const OLD_FEATURES = ['hpp', 'qr', 'kds', 'web', 'crm', 'exp'];
// Satu GET per modul staf; tercatat boleh (200) atau ditolak paket. Sebelum perubahan hanya /tables Starter ditolak (QR).
const MODULE_ENDPOINTS = [
  '/dashboard',
  '/reports/summary',
  '/reports/financial',
  '/expenses',
  '/ingredients',
  '/stock-movements',
  '/modifiers',
  '/tables',
  '/suppliers',
  '/purchases',
  '/cash-counts',
  '/period-closes',
  '/fixed-assets',
  '/loans',
  '/equity',
  '/audit-logs',
];

// Direkam SEBELUM kode fitur baru ditambahkan (commit 1); harus tetap identik sesudahnya.
const EXPECTED = {
  STARTER: { price: 99000, maxOutlets: 1, maxStaff: 2, maxProducts: 50, features: [] },
  GROWTH: { price: 249000, maxOutlets: 1, maxStaff: 6, maxProducts: 300, features: ['crm', 'hpp', 'kds', 'qr'] },
  PRO: { price: 499000, maxOutlets: 3, maxStaff: null, maxProducts: null, features: ['crm', 'exp', 'hpp', 'kds', 'qr', 'web'] },
  USAHA: { price: 50000, maxOutlets: 100, maxStaff: null, maxProducts: null, features: ['crm', 'exp', 'hpp', 'kds', 'qr', 'web'] },
};
const QR_PLANS = new Set(['GROWTH', 'PRO', 'USAHA']);

describe('snapshot paket lama: fitur, batas, dan akses modul tidak berubah', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
  });

  afterAll(async () => {
    await prismaAdmin.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    await app.close();
  });

  it.each(OLD_PLANS)('%s: harga, batas, fitur lama, dan status modul staf sama seperti sebelum perubahan', async (code) => {
    const plan = await prismaAdmin.plan.findUniqueOrThrow({
      where: { code },
      include: { features: { where: { enabled: true }, include: { feature: true } } },
    });
    expect({
      price: Number(plan.price),
      maxOutlets: plan.maxOutlets,
      maxStaff: plan.maxStaff,
      maxProducts: plan.maxProducts,
      features: plan.features.map((item) => item.feature.code).filter((f) => OLD_FEATURES.includes(f)).sort(),
    }).toEqual(EXPECTED[code]);
    const codes = plan.features.map((item) => item.feature.code);
    expect(UNGATED_BEFORE_BASIC.filter((feature) => !codes.includes(feature)), 'kode fitur baru diberikan ke paket lama').toEqual([]);

    const slug = `snap-${code.toLowerCase()}-${randomUUID().slice(0, 6)}`;
    const created = await prismaAdmin.$transaction((tx) =>
      createTenant(tx, { name: slug, slug, ownerName: 'Pemilik', planId: plan.id }),
    );
    tenantIds.push(created.tenant.id);
    await prismaAdmin.tenant.update({ where: { id: created.tenant.id }, data: { status: 'ACTIVE' } });
    clearEntitlementsCache(created.tenant.id);
    const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: created.ownerId } });
    const token = app.jwt.sign({ sub: owner.id, tenantId: owner.tenantId, storeId: owner.storeId, name: owner.name, role: owner.role, sv: owner.sessionVersion });

    const allowed: Record<string, boolean> = {};
    for (const url of MODULE_ENDPOINTS) {
      const res = await app.inject({ method: 'GET', url: `/api/v1${url}`, headers: { host: `${slug}.localhost`, authorization: `Bearer ${token}` } });
      expect([200, 402, 403]).toContain(res.statusCode);
      allowed[url] = res.statusCode === 200;
      if (url === '/reports/financial') {
        expect(res.json().data.balance, 'Neraca tetap ada').toBeTruthy();
      }
    }
    expect(allowed).toEqual(
      Object.fromEntries(MODULE_ENDPOINTS.map((url) => [url, url !== '/tables' || QR_PLANS.has(code)])),
    );
  });
});
