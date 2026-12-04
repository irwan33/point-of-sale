import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

describe('ganti paket oleh OWNER di Tagihan', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => {
    await cleanupTenants(tenantIds);
    await app.close();
  });

  it('siklus Expert -> Basic -> Expert berlaku segera dan tidak menghapus data; pesanan lama tetap menampilkan modifier', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    const ingredient = await shop.call('POST', '/ingredients', { name: 'Susu', baseUnit: 'ml', costPerBaseUnit: 20, initialStock: 1000 });
    expect(ingredient.status).toBe(200);
    const modifier = await shop.call('POST', '/modifiers', { name: 'Extra shot', price: 5_000 });
    const category = await shop.call('POST', '/categories', { name: 'Kopi' });
    const product = await shop.call('POST', '/products', { categoryId: category.data.id, name: 'Latte', price: 25_000, recipe: [{ ingredientId: ingredient.data.id, quantity: 100 }] });
    expect((await shop.call('PUT', `/products/${product.data.id}/modifiers`, { modifierIds: [modifier.data.id] })).status).toBe(200);
    const order = await shop.call('POST', '/orders', { idempotencyKey: randomUUID(), channel: 'POS', type: 'TAKEAWAY', paymentMethod: 'CASH', lines: [{ productId: product.data.id, quantity: 1, modifierIds: [modifier.data.id] }] });
    expect(order.status).toBe(200);
    const orderNo = order.data.order.orderNo as string;
    const counts = async () => ({
      ingredients: await prismaAdmin.ingredient.count({ where: { tenantId: shop.tenantId } }),
      modifiers: await prismaAdmin.modifier.count({ where: { tenantId: shop.tenantId } }),
      recipe: await prismaAdmin.recipeItem.count({ where: { tenantId: shop.tenantId } }),
      links: await prismaAdmin.productModifier.count({ where: { tenantId: shop.tenantId } }),
      orders: await prismaAdmin.order.count({ where: { tenantId: shop.tenantId } }),
    });
    const before = await counts();

    const toBasic = await shop.call('POST', '/billing/plan', { plan: 'BASIC' });
    expect(toBasic.status).toBe(200);
    expect(toBasic.data.plan).toMatchObject({ code: 'BASIC' });
    expect((await shop.call('GET', '/ingredients')).status).toBe(402);
    expect((await shop.call('GET', `/products/${product.data.id}`)).data).toMatchObject({ recipe: [], modifiers: [] });
    const history = await shop.call('GET', `/orders/${orderNo}`);
    expect(history.data.items[0].modifiers.map((item: { name?: string; nameSnapshot?: string }) => item.name ?? item.nameSnapshot)).toEqual(['Extra shot']);
    expect(await counts()).toEqual(before);

    const back = await shop.call('POST', '/billing/plan', { plan: 'USAHA' });
    expect(back.data.plan).toMatchObject({ code: 'USAHA', name: 'Expert' });
    expect((await shop.call('GET', '/ingredients')).data.map((item: { name: string }) => item.name)).toEqual(['Susu']);
    const restored = (await shop.call('GET', `/products/${product.data.id}`)).data;
    expect(restored.recipe).toHaveLength(1);
    expect(restored.modifiers.map((item: { name: string }) => item.name)).toEqual(['Extra shot']);
    expect(await counts()).toEqual(before);

    const audit = await prismaAdmin.auditLog.findMany({ where: { tenantId: shop.tenantId, entityType: 'subscription', action: { startsWith: 'Paket diganti' } }, orderBy: { createdAt: 'asc' } });
    expect(audit.map((row) => row.action)).toEqual(['Paket diganti dari Expert ke Basic', 'Paket diganti dari Basic ke Expert']);
  });

  it('paket lain dari klien 400; paket lama (Starter) hanya lewat admin; manajer 403', async () => {
    const shop = await tenantOnPlan(app, 'USAHA', tenantIds);
    expect((await shop.call('POST', '/billing/plan', { plan: 'PRO' })).status).toBe(400);
    const starter = await tenantOnPlan(app, 'STARTER', tenantIds);
    expect((await starter.call('POST', '/billing/plan', { plan: 'BASIC' })).status).toBe(400);
    expect((await prismaAdmin.subscription.findUniqueOrThrow({ where: { tenantId: starter.tenantId }, include: { plan: true } })).plan.code).toBe('STARTER');

    const manager = await prismaAdmin.staff.create({ data: { tenantId: shop.tenantId, storeId: shop.storeId, name: 'Manajer', role: 'MANAGER', pinHash: 'x' } });
    const token = app.jwt.sign({ sub: manager.id, tenantId: manager.tenantId, storeId: manager.storeId, name: manager.name, role: manager.role, sv: manager.sessionVersion });
    const res = await app.inject({ method: 'POST', url: '/api/v1/billing/plan', headers: { host: `${shop.slug}.localhost`, authorization: `Bearer ${token}` }, payload: { plan: 'BASIC' } });
    expect(res.statusCode).toBe(403);
  });
});
