import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { createTenant } from '../src/lib/tenant-provisioning';
import { deleteTenants } from './helpers/delete-tenants';

describe('nomor pesanan unik per outlet, bukan global', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];

  async function newTenant() {
    const slug = `nomor-${randomUUID().slice(0, 8)}`;
    const plan = await prismaAdmin.plan.findUniqueOrThrow({ where: { code: 'USAHA' } });
    const created = await prismaAdmin.$transaction((tx) => createTenant(tx, { name: slug, slug, ownerName: 'Pemilik', planId: plan.id }));
    tenantIds.push(created.tenant.id);
    const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: created.ownerId } });
    const headers = {
      host: `${slug}.localhost`,
      authorization: `Bearer ${app.jwt.sign({ sub: owner.id, tenantId: owner.tenantId, storeId: owner.storeId, name: owner.name, role: owner.role, sv: owner.sessionVersion })}`,
    };
    const call = async (method: 'GET' | 'POST', url: string, payload?: object) => {
      const res = await app.inject({ method, url: `/api/v1${url}`, headers, payload });
      return { status: res.statusCode, data: res.json().data };
    };
    const category = await call('POST', '/categories', { name: 'Minuman' });
    const product = await call('POST', '/products', { categoryId: category.data.id, name: 'Air mineral', price: 5_000, isTracked: false });
    return { call, productId: product.data.id as string };
  }

  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => {
    await prismaAdmin.order.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await deleteTenants({ id: { in: tenantIds } });
    await app.close();
  });

  it('dua usaha baru sama-sama bisa membuat POS-1 dan masing-masing hanya membuka pesanannya sendiri', async () => {
    const first = await newTenant();
    const second = await newTenant();
    const order = (shop: typeof first) =>
      shop.call('POST', '/orders', {
        idempotencyKey: randomUUID(),
        channel: 'POS',
        type: 'TAKEAWAY',
        paymentMethod: 'CASH',
        lines: [{ productId: shop.productId, quantity: 1 }],
      });
    const a = await order(first);
    const b = await order(second);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.data.order.orderNo).toBe(b.data.order.orderNo);
    expect((await order(second)).status).toBe(200);

    const openA = await first.call('GET', `/orders/${a.data.order.orderNo}`);
    const openB = await second.call('GET', `/orders/${b.data.order.orderNo}`);
    expect(openA.data.id).toBe(a.data.order.id);
    expect(openB.data.id).toBe(b.data.order.id);
  });
});
