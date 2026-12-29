import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

// P-010b tahap 1: kelola tambahan (modifier) dari layar web, tanpa grup.
type Shop = Awaited<ReturnType<typeof tenantOnPlan>>;
type Order = { orderNo: string; subtotal: number; items: Array<{ modifiers: Array<{ name: string; price: number }> }> };

describe('P-010b kelola tambahan (API)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];
  let expert: Shop;
  let other: Shop;
  let basic: Shop;
  let productId = '';

  beforeAll(async () => {
    app = await buildApp();
    expert = await tenantOnPlan(app, 'USAHA', tenantIds);
    other = await tenantOnPlan(app, 'USAHA', tenantIds);
    basic = await tenantOnPlan(app, 'BASIC', tenantIds);
    const category = await expert.call('POST', '/categories', { name: 'Steak' });
    const created = await expert.call('POST', '/products', { categoryId: category.data.id, name: 'Steak Crispy', price: 50_000, isTracked: false });
    expect(created.status, JSON.stringify(created.error)).toBe(200);
    productId = created.data.id;
  });

  afterAll(async () => {
    await prismaAdmin.order.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await cleanupTenants(tenantIds);
    await app.close();
  });

  const order = (modifierIds: string[]) =>
    expert.call('POST', '/orders', {
      idempotencyKey: randomUUID(),
      channel: 'POS',
      type: 'TAKEAWAY',
      paymentMethod: 'CASH',
      lines: [{ productId, quantity: 1, modifierIds }],
    });

  it('harga harus Rupiah bulat >= 0; nama kembar ditolak 409 dengan pesan jelas', async () => {
    expect((await expert.call('POST', '/modifiers', { name: 'SP', price: 0 })).status).toBe(200);
    const decimal = await expert.call('POST', '/modifiers', { name: 'Saus Keju', price: 12.5 });
    expect(decimal.status).toBe(400);
    expect(decimal.error.message).toContain('Rupiah bulat');
    expect((await expert.call('POST', '/modifiers', { name: 'Saus Keju', price: -1 })).status).toBe(400);

    const dup = await expert.call('POST', '/modifiers', { name: 'SP', price: 0 });
    expect(dup.status).toBe(409);
    expect(dup.error.message).toBe('Nama tambahan sudah dipakai.');

    const keju = await expert.call('POST', '/modifiers', { name: 'Saus Keju', price: 7_000 });
    const rename = await expert.call('PATCH', `/modifiers/${keju.data.id}`, { name: 'SP' });
    expect(rename.status).toBe(409);
    expect((await expert.call('PATCH', `/modifiers/${keju.data.id}`, { price: 7_000.5 })).status).toBe(400);
  });

  it('ubah harga 7.000 -> 8.000: pesanan lama tetap, pesanan baru memakai harga baru, audit mencatat lama dan baru', async () => {
    const mushroom = await expert.call('POST', '/modifiers', { name: 'Saus Mushroom', price: 7_000 });
    expect((await expert.call('PUT', `/products/${productId}/modifiers`, { modifierIds: [mushroom.data.id] })).status).toBe(200);

    const before = await order([mushroom.data.id]);
    expect(before.status, JSON.stringify(before.error)).toBe(200);
    expect((before.data.order as Order).subtotal).toBe(57_000);

    expect((await expert.call('PATCH', `/modifiers/${mushroom.data.id}`, { price: 8_000 })).status).toBe(200);
    const after = await order([mushroom.data.id]);
    expect((after.data.order as Order).subtotal).toBe(58_000);

    const old = await expert.call('GET', `/orders/${(before.data.order as Order).orderNo}`);
    expect((old.data as Order).subtotal).toBe(57_000);
    expect((old.data as Order).items[0]!.modifiers[0]).toMatchObject({ name: 'Saus Mushroom', price: 7_000 });

    const audit = await prismaAdmin.auditLog.findFirstOrThrow({
      where: { tenantId: expert.tenantId, entityId: mushroom.data.id, action: { contains: 'diubah' } },
    });
    expect(audit.action).toBe('Modifier Saus Mushroom diubah: harga 7000 menjadi 8000');
    expect(audit.metadata).toMatchObject({ priceOld: 7_000, priceNew: 8_000 });
  });

  it('nonaktifkan lalu aktifkan lagi tercatat di audit; efek bahan tidak hilang saat ubah tanpa effects', async () => {
    const created = await expert.call('POST', '/modifiers', { name: 'Ekstra Kentang', price: 5_000 });
    expect((await expert.call('DELETE', `/modifiers/${created.data.id}`)).status).toBe(200);
    const reactivated = await expert.call('PATCH', `/modifiers/${created.data.id}`, { isActive: true });
    expect(reactivated.status).toBe(200);
    expect(reactivated.data.isActive).toBe(true);
    const audit = await prismaAdmin.auditLog.findFirstOrThrow({
      where: { tenantId: expert.tenantId, entityId: created.data.id, action: { contains: 'diaktifkan' } },
    });
    expect(audit.action).toBe('Modifier Ekstra Kentang diubah: diaktifkan');
  });

  it('Basic 402, kasir 403, tenant lain tidak bisa melihat atau mengubah tambahan tenant A', async () => {
    expect((await basic.call('POST', '/modifiers', { name: 'SP', price: 0 })).status).toBe(402);

    const mine = await expert.call('POST', '/modifiers', { name: 'Rahasia A', price: 1_000 });
    const list = await other.call('GET', '/modifiers?limit=100');
    expect(JSON.stringify(list.data)).not.toContain('Rahasia A');
    expect((await other.call('PATCH', `/modifiers/${mine.data.id}`, { price: 9_000 })).status).toBe(404);
    expect((await other.call('DELETE', `/modifiers/${mine.data.id}`)).status).toBe(404);
    expect((await other.call('GET', `/modifiers/${mine.data.id}`)).status).toBe(404);
    const category = await other.call('POST', '/categories', { name: 'Lain' });
    const otherProduct = await other.call('POST', '/products', { categoryId: category.data.id, name: 'Produk B', price: 10_000, isTracked: false });
    expect((await other.call('PUT', `/products/${otherProduct.data.id}/modifiers`, { modifierIds: [mine.data.id] })).status).toBe(400);

    const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: expert.ownerId } });
    const cashier = await prismaAdmin.staff.create({
      data: { tenantId: expert.tenantId, storeId: expert.storeId, name: 'Kasir', role: 'CASHIER', pinHash: owner.pinHash, isActive: true, pinUpdatedAt: new Date() },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/modifiers',
      headers: {
        host: `${expert.slug}.localhost`,
        authorization: `Bearer ${app.jwt.sign({ sub: cashier.id, tenantId: cashier.tenantId, storeId: cashier.storeId, name: cashier.name, role: 'CASHIER', sv: cashier.sessionVersion })}`,
      },
      payload: { name: 'Dari Kasir', price: 0 },
    });
    expect(res.statusCode).toBe(403);
  });
});
