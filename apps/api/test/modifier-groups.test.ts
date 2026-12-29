import { randomUUID } from 'node:crypto';

import { createIngredientWithCost } from '@pos/db';
import { modifierGroupRuleError } from '@pos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

// P-010a (8 kriteria), P-010b kriteria 3/5/6 bagian server, P-010c kriteria 3/6/8 bagian server.
type Shop = Awaited<ReturnType<typeof tenantOnPlan>>;
type Res = Awaited<ReturnType<Shop['call']>>;
type OrderModifier = { name: string; price: number; groupName: string | null };
type Order = { id: string; orderNo: string; subtotal: number; items: Array<{ id: string; unitPrice: number; lineTotal: number; quantity: number; modifiers: OrderModifier[] }> };

const SAUS = { name: 'Saus steak', minSelect: 1, maxSelect: 1 };
const SAMBAL = { name: 'Sambal', minSelect: 1, maxSelect: 2 };
const RECIPE_G = 200;
const UPGRADE_G = 30;

describe('P-010 grup pilihan modifier (API)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];
  let a: Shop;
  let b: Shop;
  let basic: Shop;
  let steak = '';
  let daging = '';
  let saus = '';
  const tableTokens: string[] = [];
  const tableIds: string[] = [];
  const g: Record<string, string> = {};
  const m: Record<string, string> = {};

  async function staffCall(shop: Shop, role: 'CASHIER' | 'KITCHEN', method: 'POST' | 'PATCH' | 'PUT' | 'DELETE' | 'GET', url: string, payload?: object) {
    const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: shop.ownerId } });
    const staff = await prismaAdmin.staff.create({
      data: { tenantId: shop.tenantId, storeId: shop.storeId, name: `${role} ${randomUUID().slice(0, 4)}`, role, pinHash: owner.pinHash, isActive: true, pinUpdatedAt: new Date() },
    });
    const token = app.jwt.sign({ sub: staff.id, tenantId: staff.tenantId, storeId: staff.storeId, name: staff.name, role, sv: staff.sessionVersion });
    const res = await app.inject({ method, url: `/api/v1${url}`, headers: { host: `${shop.slug}.localhost`, authorization: `Bearer ${token}` }, payload });
    return res.statusCode;
  }

  async function publicCall(shop: Shop, method: 'GET' | 'POST', url: string, payload?: object): Promise<Res> {
    const res = await app.inject({ method, url: `/api/v1${url}`, headers: { host: `${shop.slug}.localhost` }, payload });
    const body = res.body ? res.json() : {};
    return { status: res.statusCode, data: body.data, error: body.error };
  }

  async function ingredient(shop: Shop, name: string, stock: number) {
    const id = randomUUID();
    await createIngredientWithCost({
      client: prismaAdmin,
      data: { id, tenantId: shop.tenantId, storeId: shop.storeId, name, baseUnit: 'g', currentStock: stock },
      costPerBaseUnit: 10,
      source: 'TEST_FIXTURE',
      reason: 'Fixture grup pilihan',
      actor: { staffId: null, name: 'Sistem Tes' },
    });
    return id;
  }

  /** Produk terbit di POS, QR, dan website. */
  async function product(shop: Shop, name: string, price: number, recipe?: { ingredientId: string; quantity: number }) {
    const id = randomUUID();
    const categoryId = randomUUID();
    const { tenantId, storeId } = shop;
    await prismaAdmin.category.create({ data: { id: categoryId, tenantId, storeId, name: `Kat ${name}` } });
    await prismaAdmin.product.create({
      data: {
        id, tenantId, storeId, categoryId, name, price, isTracked: Boolean(recipe),
        channels: { create: (['POS', 'QR', 'WEB'] as const).map((channel) => ({ tenantId, channel, isPublished: true })) },
        ...(recipe ? { recipeItems: { create: { tenantId, ...recipe } } } : {}),
      },
    });
    return id;
  }

  async function modifier(shop: Shop, name: string, price = 0, extra: object = {}) {
    const res = await shop.call('POST', '/modifiers', { name, price, ...extra });
    expect(res.status, JSON.stringify(res.error)).toBe(200);
    return res.data.id as string;
  }

  async function group(shop: Shop, body: object) {
    const res = await shop.call('POST', '/modifier-groups', body);
    expect(res.status, JSON.stringify(res.error)).toBe(200);
    return res.data.id as string;
  }

  /** API hanya punya daftar grup (tanpa GET per id): 404 = tidak ada di daftar outlet ini. */
  async function readGroup(shop: Shop, id: string | undefined) {
    const list = await shop.call('GET', '/modifier-groups');
    expect(list.status, JSON.stringify(list.error)).toBe(200);
    const found = (list.data as Array<{ id: string }>).find((row) => row.id === id);
    return found ? { status: 200, data: found as Res['data'] } : { status: 404, data: undefined as Res['data'] };
  }

  async function place(shop: Shop, modifierId: string, groupId: string | null, sortOrder = 0) {
    const res = await shop.call('PATCH', `/modifiers/${modifierId}`, { groupId, sortOrder });
    expect(res.status, JSON.stringify(res.error)).toBe(200);
  }

  async function link(shop: Shop, productId: string, modifierIds: string[]) {
    const res = await shop.call('PUT', `/products/${productId}/modifiers`, { modifierIds });
    expect(res.status, JSON.stringify(res.error)).toBe(200);
  }

  const line = (modifierIds: string[], quantity = 1, productId = steak) => ({ productId, quantity, modifierIds });

  function posOrder(shop: Shop, lines: object[], extra: object = {}) {
    return shop.call('POST', '/orders', { idempotencyKey: randomUUID(), channel: 'POS', type: 'TAKEAWAY', paymentMethod: 'CASH', lines, ...extra });
  }

  async function sequenceTotal(shop: Shop) {
    const rows = await prismaAdmin.orderSequence.findMany({ where: { tenantId: shop.tenantId } });
    return rows.reduce((sum, row) => sum + row.lastNumber, 0);
  }

  async function stockOf(id: string) {
    return Number((await prismaAdmin.ingredient.findUniqueOrThrow({ where: { id } })).currentStock);
  }

  async function snapshot(shop: Shop) {
    return {
      orders: await prismaAdmin.order.count({ where: { tenantId: shop.tenantId } }),
      sequence: await sequenceTotal(shop),
      daging: await stockOf(daging),
      saus: await stockOf(saus),
    };
  }

  /** Pesanan ditolak tanpa jejak: tidak ada pesanan, nomor urut, atau stok yang berubah. */
  async function expectRejectedClean(send: () => Promise<Res>, message: string) {
    const before = await snapshot(a);
    const res = await send();
    expect(res.status, JSON.stringify(res.data ?? res.error)).not.toBe(200);
    expect([400, 409]).toContain(res.status);
    expect(res.error.message).toBe(message);
    expect(await snapshot(a)).toEqual(before);
    return res;
  }

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    a = await tenantOnPlan(app, 'USAHA', tenantIds);
    b = await tenantOnPlan(app, 'USAHA', tenantIds);
    basic = await tenantOnPlan(app, 'BASIC', tenantIds);
    for (const shop of [a, b]) {
      await prismaAdmin.storeSetting.updateMany({
        where: { tenantId: shop.tenantId },
        data: { qrEnabled: true, webEnabled: true, hoursEnabled: false, maxPendingPerTable: 50, qrPaymentMode: 'CASHIER',
          paymentMethods: { CASH: true, QRIS: true, CARD: true, UNPAID: true, COMPLIMENT: true } },
      });
    }

    daging = await ingredient(a, 'Daging Has', 10_000);
    saus = await ingredient(a, 'Saus Premium', 10_000);
    steak = await product(a, 'Steak Crispy', 80_000, { ingredientId: daging, quantity: RECIPE_G });

    g.saus = await group(a, { ...SAUS, sortOrder: 1 });
    g.sambal = await group(a, { ...SAMBAL, sortOrder: 2 });
    m.blackPepper = await modifier(a, 'Saus Black Pepper');
    m.mushroom = await modifier(a, 'Saus Mushroom');
    m.sp = await modifier(a, 'SP');
    m.s = await modifier(a, 'S');
    m.p = await modifier(a, 'P');
    m.tb = await modifier(a, 'TB');
    m.upgrade = await modifier(a, 'Upgrade saus', 7_000, { effects: [{ mode: 'ADD', ingredientId: saus, quantity: UPGRADE_G }] });
    await place(a, m.blackPepper, g.saus, 0);
    await place(a, m.mushroom, g.saus, 1);
    for (const [i, key] of ['sp', 's', 'p', 'tb'].entries()) await place(a, m[key]!, g.sambal, i);
    await link(a, steak, [m.blackPepper!, m.mushroom!, m.sp!, m.s!, m.p!, m.tb!, m.upgrade!]);

    for (let i = 0; i < 3; i += 1) {
      const table = await prismaAdmin.table.create({ data: { tenantId: a.tenantId, storeId: a.storeId, name: `G-${randomUUID().slice(0, 6)}`, area: 'INDOOR' } });
      const token = `grp-${randomUUID()}`;
      await prismaAdmin.tableToken.create({ data: { tenantId: a.tenantId, tableId: table.id, token } });
      tableIds.push(table.id);
      tableTokens.push(token);
    }
  });

  afterAll(async () => {
    await prismaAdmin.order.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await cleanupTenants(tenantIds);
    await app.close();
  });

  it('a1: buat grup min1 maks3 dengan 3 pilihan berurutan; validasi 400; Basic 402; kasir dan dapur 403', async () => {
    const id = await group(a, { name: 'Topping', minSelect: 1, maxSelect: 3 });
    const names = ['Keju', 'Telur', 'Jamur'];
    const ids: string[] = [];
    for (const name of names) ids.push(await modifier(a, `Topping ${name}`));
    // Urutan tersimpan dipakai, bukan urutan buat atau abjad.
    await place(a, ids[2]!, id, 0);
    await place(a, ids[0]!, id, 1);
    await place(a, ids[1]!, id, 2);
    const read = await readGroup(a, id);
    expect(read.status).toBe(200);
    expect(read.data).toMatchObject({ name: 'Topping', minSelect: 1, maxSelect: 3 });
    expect(read.data.modifiers.map((x: { name: string }) => x.name)).toEqual(['Topping Jamur', 'Topping Keju', 'Topping Telur']);
    // Atur isi sekaligus urutan lewat PUT: urutan = posisi; id kembar atau tak dikenal 400.
    const reorder = await a.call('PUT', `/modifier-groups/${id}/modifiers`, { modifierIds: [ids[1], ids[2], ids[0]] });
    expect(reorder.status, JSON.stringify(reorder.error)).toBe(200);
    expect((await readGroup(a, id)).data.modifiers.map((x: { name: string }) => x.name)).toEqual(['Topping Telur', 'Topping Jamur', 'Topping Keju']);
    expect((await a.call('PUT', `/modifier-groups/${id}/modifiers`, { modifierIds: [ids[0], ids[0]] })).status).toBe(400);
    expect((await a.call('PUT', `/modifier-groups/${id}/modifiers`, { modifierIds: [ids[0], randomUUID()] })).status).toBe(400);
    const list = await a.call('GET', '/modifier-groups');
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.data)).toContain('Topping');

    for (const bad of [
      { name: 'Min lebih besar', minSelect: 2, maxSelect: 1 },
      { name: 'Maks nol', minSelect: 0, maxSelect: 0 },
      { name: 'Maks 21', minSelect: 0, maxSelect: 21 },
      { name: '', minSelect: 0, maxSelect: 1 },
      { name: '   ', minSelect: 0, maxSelect: 1 },
      { name: 'Topping', minSelect: 0, maxSelect: 1 },
    ]) {
      const res = await a.call('POST', '/modifier-groups', bad);
      expect(res.status, `${JSON.stringify(bad)} -> ${JSON.stringify(res.error)}`).toBe(400);
    }
    expect((await a.call('PATCH', `/modifier-groups/${g.sambal}`, { name: 'Saus steak' })).status).toBe(400);

    expect((await basic.call('POST', '/modifier-groups', { name: 'Saus', minSelect: 1, maxSelect: 1 })).status).toBe(402);
    for (const role of ['CASHIER', 'KITCHEN'] as const) {
      expect(await staffCall(a, role, 'POST', '/modifier-groups', { name: `Dari ${role}`, minSelect: 0, maxSelect: 1 })).toBe(403);
      expect(await staffCall(a, role, 'PATCH', `/modifier-groups/${id}`, { maxSelect: 2 })).toBe(403);
      expect(await staffCall(a, role, 'DELETE', `/modifier-groups/${id}`)).toBe(403);
      expect(await staffCall(a, role, 'PATCH', `/modifiers/${ids[0]}`, { groupId: null })).toBe(403);
      expect(await staffCall(a, role, 'PUT', `/modifier-groups/${id}/modifiers`, { modifierIds: [] })).toBe(403);
      // Membaca boleh untuk semua peran.
      expect(await staffCall(a, role, 'GET', '/modifier-groups')).toBe(200);
    }
    expect((await readGroup(a, id)).data).toMatchObject({ minSelect: 1, maxSelect: 3 });
  });

  it('b3: minimal > maksimal ditolak dengan pesan jelas, juga saat hanya satu nilai diubah', async () => {
    const created = await a.call('POST', '/modifier-groups', { name: 'Uji Min', minSelect: 2, maxSelect: 1 });
    expect(created.status).toBe(400);
    expect(created.error.message).toContain('Minimal tidak boleh lebih besar dari maksimal');

    const id = await group(a, { name: 'Uji Min', minSelect: 1, maxSelect: 1 });
    const patched = await a.call('PATCH', `/modifier-groups/${id}`, { minSelect: 2 });
    expect(patched.status).toBe(400);
    expect(patched.error.message).toContain('Minimal tidak boleh lebih besar dari maksimal');
    expect((await readGroup(a, id)).data).toMatchObject({ minSelect: 1, maxSelect: 1 });
    expect((await a.call('DELETE', `/modifier-groups/${id}`)).status).toBe(200);
  });

  it('a2: Saus steak tepat 1: 0 atau 2 pilihan ditolak tanpa pesanan, nomor urut, atau stok; 1 diterima', async () => {
    const sausError = modifierGroupRuleError(SAUS, 0)!;
    expect(sausError).toBe('Saus steak: pilih tepat 1');
    await expectRejectedClean(() => posOrder(a, [line([m.sp!])]), sausError);
    await expectRejectedClean(() => posOrder(a, [line([m.blackPepper!, m.mushroom!, m.sp!])]), sausError);
    // Baris lain yang valid tidak meloloskan baris yang melanggar.
    await expectRejectedClean(() => posOrder(a, [line([m.blackPepper!, m.sp!]), line([m.sp!])]), sausError);

    const before = await snapshot(a);
    const ok = await posOrder(a, [line([m.blackPepper!, m.sp!])]);
    expect(ok.status, JSON.stringify(ok.error)).toBe(200);
    const after = await snapshot(a);
    expect(after.orders).toBe(before.orders + 1);
    expect(after.sequence).toBe(before.sequence + 1);
    expect(after.daging).toBe(before.daging - RECIPE_G);
  });

  it('a3: Sambal minimal 1 maksimal 2: 1 dan 2 diterima; 0 dan 3 ditolak; id ganda dihitung satu', async () => {
    const sambalError = modifierGroupRuleError(SAMBAL, 0)!;
    expect(sambalError).toBe('Sambal: pilih 1 sampai 2');
    for (const picks of [[m.sp!], [m.sp!, m.p!], [m.sp!, m.sp!], [m.p!, m.sp!, m.p!]]) {
      const res = await posOrder(a, [line([m.mushroom!, ...picks])]);
      expect(res.status, JSON.stringify(res.error)).toBe(200);
    }
    await expectRejectedClean(() => posOrder(a, [line([m.mushroom!])]), sambalError);
    await expectRejectedClean(() => posOrder(a, [line([m.mushroom!, m.sp!, m.s!, m.p!])]), sambalError);
    await expectRejectedClean(() => posOrder(a, [line([m.mushroom!, m.sp!, m.s!, m.sp!, m.p!])]), sambalError);
  });

  it('a4/c6: pelanggaran yang sama ditolak sama dari kasir, QR meja, website, dan tambah item dine-in', async () => {
    const message = modifierGroupRuleError(SAUS, 0)!;
    const bad = [line([m.sp!])];
    const pos = await expectRejectedClean(() => posOrder(a, bad), message);
    const qr = await expectRejectedClean(
      () => publicCall(a, 'POST', '/public/orders', { idempotencyKey: randomUUID(), channel: 'TABLE_QR', tableToken: tableTokens[0], lines: bad }),
      message,
    );
    const web = await expectRejectedClean(
      () => publicCall(a, 'POST', '/public/orders', { idempotencyKey: randomUUID(), channel: 'WEBSITE', tableId: tableIds[1], customer: { name: 'Budi Contoh', phone: '081234567890' }, lines: bad }),
      message,
    );
    const open = await posOrder(a, [line([m.blackPepper!, m.sp!])], { type: 'DINE_IN', paymentMethod: 'UNPAID', tableId: tableIds[2] });
    expect(open.status, JSON.stringify(open.error)).toBe(200);
    const orderNo = (open.data.order as Order).orderNo;
    const itemsBefore = await prismaAdmin.orderItem.count({ where: { order: { tenantId: a.tenantId, orderNo } } });
    const add = await expectRejectedClean(() => a.call('POST', `/orders/${orderNo}/items`, { lines: bad }), message);
    expect(await prismaAdmin.orderItem.count({ where: { order: { tenantId: a.tenantId, orderNo } } })).toBe(itemsBefore);
    expect(new Set([pos, qr, web, add].map((res) => `${res.status} ${res.error.message}`)).size).toBe(1);

    // c6: kunci idempotensi yang ditolak boleh dipakai ulang setelah diperbaiki, hasilnya satu pesanan.
    const key = randomUUID();
    const rejected = await a.call('POST', '/orders', { idempotencyKey: key, channel: 'POS', type: 'TAKEAWAY', paymentMethod: 'CASH', lines: bad });
    expect(rejected.status).not.toBe(200);
    const fixed = { idempotencyKey: key, channel: 'POS', type: 'TAKEAWAY', paymentMethod: 'CASH', lines: [line([m.blackPepper!, m.sp!])] };
    const first = await a.call('POST', '/orders', fixed);
    expect(first.status, JSON.stringify(first.error)).toBe(200);
    const again = await a.call('POST', '/orders', fixed);
    expect(again.data.duplicate).toBe(true);
    expect(await prismaAdmin.order.count({ where: { tenantId: a.tenantId, idempotencyKey: key } })).toBe(1);

    // Pesanan valid lewat QR dan website tetap diterima.
    const qrOk = await publicCall(a, 'POST', '/public/orders', { idempotencyKey: randomUUID(), channel: 'TABLE_QR', tableToken: tableTokens[0], lines: [line([m.mushroom!, m.p!])] });
    expect(qrOk.status, JSON.stringify(qrOk.error)).toBe(200);
    const webOk = await publicCall(a, 'POST', '/public/orders', { idempotencyKey: randomUUID(), channel: 'WEBSITE', tableId: tableIds[1], customer: { name: 'Budi Contoh', phone: '081234567890' }, lines: [line([m.mushroom!, m.p!])] });
    expect(webOk.status, JSON.stringify(webOk.error)).toBe(200);
  });

  it('offline (keputusan A): kurang pilihan wajib diterima dan dicatat di audit; lebih dari maksimal ditolak; tambahan asing ditolak', async () => {
    const offlineAt = new Date(Date.now() - 60 * 60_000).toISOString();
    // Tanpa saus (wajib 1), sambal 2: diterima karena penjualan sudah terjadi, lalu ditandai untuk ditinjau pemilik.
    const res = await posOrder(a, [line([m.sp!, m.p!])], { offlineAt });
    expect(res.status, JSON.stringify(res.error)).toBe(200);
    const offlineOrder = res.data.order as Order;
    expect(offlineOrder.items[0]!.modifiers.map((x) => x.name).sort()).toEqual(['P', 'SP']);
    const audit = await prismaAdmin.auditLog.findFirstOrThrow({ where: { entityId: offlineOrder.id, action: { contains: 'tidak memenuhi pilihan menu' } } });
    expect(audit.action).toContain('Saus steak: pilih tepat 1');

    // Sambal 3 melewati maksimal 2: tetap ditolak walau offline.
    const over = await posOrder(a, [line([m.blackPepper!, m.sp!, m.s!, m.p!])], { offlineAt });
    expect(over.status).toBe(409);
    expect(over.error.message).toBe('Sambal: pilih 1 sampai 2');

    // Pesanan online biasa tidak menulis catatan ini.
    const ok = await posOrder(a, [line([m.blackPepper!, m.sp!])]);
    expect(ok.status).toBe(200);
    expect(await prismaAdmin.auditLog.count({ where: { entityId: (ok.data.order as Order).id, action: { contains: 'tidak memenuhi' } } })).toBe(0);

    const foreign = await posOrder(a, [line([m.blackPepper!, m.sp!, randomUUID()])], { offlineAt });
    expect(foreign.status).not.toBe(200);
  });

  it('a5: pilihan dari grup produk lain, nonaktif, atau tenant lain ditolak sama dengan id tak dikenal', async () => {
    const unknown = await posOrder(a, [line([m.blackPepper!, m.sp!, randomUUID()])]);
    expect(unknown.status).not.toBe(200);

    const burger = await product(a, 'Burger Contoh', 30_000);
    const gBurger = await group(a, { name: 'Saus burger', minSelect: 0, maxSelect: 1 });
    const bbq = await modifier(a, 'Saus BBQ');
    await place(a, bbq, gBurger);
    await link(a, burger, [bbq]);

    const off = await modifier(a, 'PB');
    await place(a, off, g.sambal!, 9);
    await link(a, steak, [m.blackPepper!, m.mushroom!, m.sp!, m.s!, m.p!, m.tb!, m.upgrade!, off]);
    expect((await a.call('PATCH', `/modifiers/${off}`, { isActive: false })).status).toBe(200);

    const bMod = await modifier(b, 'SP');

    for (const foreignId of [bbq, off, bMod]) {
      const res = await expectRejectedClean(() => posOrder(a, [line([m.blackPepper!, m.sp!, foreignId])]), unknown.error.message);
      expect(res.status).toBe(unknown.status);
      expect(res.error.code).toBe(unknown.error.code);
    }
  });

  it('a6/c3: Rp80.000 + Saus Rp0 + Sambal SP,P Rp0 + Upgrade Rp7.000 x2 = 87.000/174.000, sama dengan tanpa grup; bahan x2', async () => {
    const picks = [m.blackPepper!, m.sp!, m.p!, m.upgrade!];
    const before = await snapshot(a);
    const grouped = await posOrder(a, [line(picks, 2)]);
    expect(grouped.status, JSON.stringify(grouped.error)).toBe(200);
    const order = grouped.data.order as Order;
    expect(order.items[0]).toMatchObject({ unitPrice: 87_000, lineTotal: 174_000, quantity: 2 });
    expect(order.subtotal).toBe(174_000);
    const mid = await snapshot(a);
    expect(mid.daging).toBe(before.daging - RECIPE_G * 2);
    expect(mid.saus).toBe(before.saus - UPGRADE_G * 2);

    // Bandingkan dengan produk sama tanpa grup (perilaku sebelum P-010).
    const plain = await product(a, 'Steak Tanpa Grup', 80_000, { ingredientId: daging, quantity: RECIPE_G });
    const plainMods = [await modifier(a, 'Saus Polos'), await modifier(a, 'SP Polos'), await modifier(a, 'P Polos')];
    await link(a, plain, [...plainMods, m.upgrade!]);
    const ungrouped = await posOrder(a, [line([...plainMods, m.upgrade!], 2, plain)]);
    expect(ungrouped.status, JSON.stringify(ungrouped.error)).toBe(200);
    const plainOrder = ungrouped.data.order as Order;
    expect({ unitPrice: plainOrder.items[0]!.unitPrice, lineTotal: plainOrder.items[0]!.lineTotal, subtotal: plainOrder.subtotal })
      .toEqual({ unitPrice: 87_000, lineTotal: 174_000, subtotal: order.subtotal });
    const after = await snapshot(a);
    expect(after.daging).toBe(mid.daging - RECIPE_G * 2);
    expect(after.saus).toBe(mid.saus - UPGRADE_G * 2);
  });

  it('itemSummary dan detail pesanan mengelompokkan pilihan per grup dengan groupName', async () => {
    const res = await posOrder(a, [line([m.p!, m.blackPepper!, m.sp!])]);
    expect(res.status, JSON.stringify(res.error)).toBe(200);
    const orderNo = (res.data.order as Order).orderNo;
    const detail = (await a.call('GET', `/orders/${orderNo}`)).data as Order;
    expect(detail.items[0]!.modifiers.map((x) => [x.groupName, x.name]).sort()).toEqual([
      ['Sambal', 'P'], ['Sambal', 'SP'], ['Saus steak', 'Saus Black Pepper'],
    ].sort());
    const list = (await a.call('GET', '/orders?limit=100')).data as Array<{ orderNo: string; itemSummary: string }>;
    const summary = list.find((row) => row.orderNo === orderNo)!.itemSummary;
    expect(summary).toContain('[Saus steak: Saus Black Pepper · Sambal: SP, P]');
  });

  it('b5: grup wajib dengan pilihan aktif tertaut kurang dari minimal -> modifiersIncomplete dan pesanan ditolak', async () => {
    const nasi = await product(a, 'Nasi Contoh', 15_000);
    const gLauk = await group(a, { name: 'Lauk wajib', minSelect: 2, maxSelect: 3 });
    const ayam = await modifier(a, 'Lauk Ayam');
    const ikan = await modifier(a, 'Lauk Ikan');
    await place(a, ayam, gLauk, 0);
    await place(a, ikan, gLauk, 1);
    await link(a, nasi, [ayam]);

    const view = await a.call('GET', `/products/${nasi}`);
    expect(view.status, JSON.stringify(view.error)).toBe(200);
    expect(view.data.modifiersIncomplete).toBe(true);
    expect(view.data.modifierGroups.map((x: { name: string }) => x.name)).toEqual(['Lauk wajib']);
    const rejected = await posOrder(a, [line([ayam], 1, nasi)]);
    expect(rejected.status).not.toBe(200);
    expect(rejected.error.message).toContain('Lauk wajib');

    await link(a, nasi, [ayam, ikan]);
    expect((await a.call('GET', `/products/${nasi}`)).data.modifiersIncomplete).toBe(false);
    expect((await posOrder(a, [line([ayam, ikan], 1, nasi)])).status).toBe(200);

    // Satu pilihan dinonaktifkan: kembali belum lengkap.
    expect((await a.call('PATCH', `/modifiers/${ikan}`, { isActive: false })).status).toBe(200);
    expect((await a.call('GET', `/products/${nasi}`)).data.modifiersIncomplete).toBe(true);
    const again = await posOrder(a, [line([ayam], 1, nasi)]);
    expect(again.status).not.toBe(200);
    expect(again.error.message).toContain('Lauk wajib');

    // Grup wajib dinonaktifkan: produk tidak bisa dipesan, pesan menyebut grup (P-010a kasus tepi).
    expect((await a.call('PATCH', `/modifiers/${ikan}`, { isActive: true })).status).toBe(200);
    expect((await a.call('PATCH', `/modifier-groups/${gLauk}`, { isActive: false })).status).toBe(200);
    expect((await a.call('GET', `/products/${nasi}`)).data.modifiersIncomplete).toBe(true);
    const inactiveGroup = await posOrder(a, [line([], 1, nasi)]);
    expect(inactiveGroup.status).not.toBe(200);
    expect(inactiveGroup.error.message).toContain('Lauk wajib');
    // Klien basi mengirim pilihan dari grup nonaktif: ditolak seperti id tak dikenal (a5), bukan menyebut grup.
    const unknown = await posOrder(a, [line([randomUUID()], 1, nasi)]);
    const staleChoices = await posOrder(a, [line([ayam, ikan], 1, nasi)]);
    expect([staleChoices.status, staleChoices.error.message]).toEqual([unknown.status, unknown.error.message]);

    // Produk tanpa grup wajib tidak ditandai.
    expect((await a.call('GET', `/products/${steak}`)).data.modifiersIncomplete).toBe(false);
  });

  it('b6: hapus grup berisi pilihan ditolak "Pindahkan pilihan dulu"; grup kosong terhapus', async () => {
    const id = await group(a, { name: 'Daun jeruk', minSelect: 0, maxSelect: 1 });
    const daun = await modifier(a, 'Daun Jeruk Ekstra');
    await place(a, daun, id);
    const blocked = await a.call('DELETE', `/modifier-groups/${id}`);
    expect(blocked.status).not.toBe(200);
    expect(blocked.error.message).toContain('Pindahkan pilihan dulu');
    expect((await readGroup(a, id)).status).toBe(200);

    await place(a, daun, null);
    expect((await a.call('DELETE', `/modifier-groups/${id}`)).status).toBe(200);
    expect((await readGroup(a, id)).status).toBe(404);
    expect((await a.call('GET', `/modifiers/${daun}`)).data).toMatchObject({ isActive: true });
  });

  it('a7: produk dengan tambahan tanpa grup tetap seperti dulu; nama grup di pesanan lama tidak berubah', async () => {
    const mie = await product(a, 'Mie Contoh', 20_000);
    const telur = await modifier(a, 'Telur Contoh', 5_000);
    const kerupuk = await modifier(a, 'Kerupuk Contoh', 2_000);
    await link(a, mie, [telur, kerupuk]);
    const subtotals: number[] = [];
    for (const picks of [[], [telur], [telur, kerupuk], [kerupuk, telur, kerupuk]]) {
      const res = await posOrder(a, [line(picks, 1, mie)]);
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      subtotals.push((res.data.order as Order).subtotal);
      expect((res.data.order as Order).items[0]!.modifiers.every((x) => x.groupName === null)).toBe(true);
    }
    expect(subtotals).toEqual([20_000, 25_000, 27_000, 27_000]);
    const view = await a.call('GET', `/products/${mie}`);
    expect(view.data.modifiersIncomplete).toBe(false);
    expect(view.data.modifierGroups).toEqual([]);
    expect(view.data.modifiers.map((x: { name: string; price: number; groupId: string | null }) => [x.name, x.price, x.groupId]).sort())
      .toEqual([['Kerupuk Contoh', 2_000, null], ['Telur Contoh', 5_000, null]]);

    // Pesanan sebelum telur masuk grup: groupName tetap null setelah telur digrupkan.
    const before = await posOrder(a, [line([telur], 1, mie)]);
    const beforeNo = (before.data.order as Order).orderNo;
    const gTop = await group(a, { name: 'Topping mie', minSelect: 0, maxSelect: 2 });
    await place(a, telur, gTop);
    const grouped = await posOrder(a, [line([telur], 1, mie)]);
    expect(grouped.status, JSON.stringify(grouped.error)).toBe(200);
    const groupedNo = (grouped.data.order as Order).orderNo;

    expect((await a.call('PATCH', `/modifier-groups/${gTop}`, { name: 'Topping baru' })).status).toBe(200);
    await place(a, telur, null);
    expect((await a.call('DELETE', `/modifier-groups/${gTop}`)).status).toBe(200);

    const oldDetail = (await a.call('GET', `/orders/${beforeNo}`)).data as Order;
    expect(oldDetail.items[0]!.modifiers).toEqual([expect.objectContaining({ name: 'Telur Contoh', price: 5_000, groupName: null })]);
    const groupedDetail = (await a.call('GET', `/orders/${groupedNo}`)).data as Order;
    expect(groupedDetail.items[0]!.modifiers).toEqual([expect.objectContaining({ name: 'Telur Contoh', price: 5_000, groupName: 'Topping mie' })]);
    expect(groupedDetail.subtotal).toBe(25_000);
  });

  it('a8/c8: tenant B tidak bisa membaca, mengubah, menghapus, atau mengisi grup tenant A; menu publik B bersih', async () => {
    const before = await readGroup(a, g.sambal);
    expect((await readGroup(b, g.sambal)).status).toBe(404);
    expect((await b.call('PATCH', `/modifier-groups/${g.sambal}`, { name: 'Dibajak', maxSelect: 20 })).status).toBe(404);
    expect((await b.call('DELETE', `/modifier-groups/${g.sambal}`)).status).toBe(404);
    expect(JSON.stringify((await b.call('GET', '/modifier-groups')).data)).not.toContain(g.sambal!);

    const bMod = await modifier(b, 'Sambal B');
    const intoA = await b.call('PATCH', `/modifiers/${bMod}`, { groupId: g.sambal });
    expect([400, 404]).toContain(intoA.status);
    const bGroup = await group(b, { name: 'Grup B', minSelect: 0, maxSelect: 1 });
    const aIntoB = await a.call('PATCH', `/modifiers/${m.tb}`, { groupId: bGroup });
    expect([400, 404]).toContain(aIntoB.status);
    const aCreateInB = await a.call('POST', '/modifiers', { name: 'Masuk B', price: 0, groupId: bGroup });
    expect([400, 404]).toContain(aCreateInB.status);
    expect((await b.call('PUT', `/modifier-groups/${g.sambal}/modifiers`, { modifierIds: [bMod] })).status).toBe(404);
    expect((await a.call('PUT', `/modifier-groups/${g.sambal}/modifiers`, { modifierIds: [m.sp, m.s, m.p, m.tb, bMod] })).status).toBe(400);

    expect((await readGroup(a, g.sambal)).data).toEqual(before.data);
    expect((await readGroup(b, bGroup)).data.modifiers).toEqual([]);

    // Menu dan produk B (staf dan publik) tidak memuat apa pun milik A.
    const bProduct = await product(b, 'Steak B', 50_000);
    await link(b, bProduct, [bMod]);
    const leaks = [g.saus!, g.sambal!, steak, 'Saus steak', 'Saus Black Pepper', 'Steak Crispy'];
    const bTable = await prismaAdmin.table.create({ data: { tenantId: b.tenantId, storeId: b.storeId, name: 'B-1', area: 'INDOOR' } });
    const bToken = `grp-b-${randomUUID()}`;
    await prismaAdmin.tableToken.create({ data: { tenantId: b.tenantId, tableId: bTable.id, token: bToken } });
    const responses = [
      await publicCall(b, 'GET', '/public/menu?channel=WEB'),
      await publicCall(b, 'GET', `/public/menu?channel=QR&token=${bToken}`),
      await b.call('GET', '/products?limit=100'),
      await b.call('GET', `/products/${bProduct}`),
    ];
    for (const res of responses) {
      expect(res.status, JSON.stringify(res.error)).toBe(200);
      const body = JSON.stringify(res.data);
      expect(body).toContain('Steak B');
      for (const leak of leaks) expect(body).not.toContain(leak);
    }
    // Token meja A di host B tidak membuka menu A.
    expect((await publicCall(b, 'GET', `/public/menu?channel=QR&token=${tableTokens[0]}`)).status).not.toBe(200);
    // Produk A tidak bisa dipesan di B.
    expect((await posOrder(b, [line([m.blackPepper!, m.sp!])])).status).not.toBe(200);
  });

  it('respons produk: grup berurutan beserta pilihan; Basic tetap tanpa modifier', async () => {
    const view = await a.call('GET', `/products/${steak}`);
    expect(view.status).toBe(200);
    expect(view.data.modifierGroups.map((x: { name: string; minSelect: number; maxSelect: number }) => [x.name, x.minSelect, x.maxSelect]))
      .toEqual([['Saus steak', 1, 1], ['Sambal', 1, 2]]);
    // Respons staf memuat juga pilihan nonaktif (PB dari a5) dengan isActive false, seperti sebelum P-010.
    const sambal = (view.data.modifiers as Array<{ name: string; groupId: string | null; sortOrder: number; isActive: boolean }>)
      .filter((x) => x.groupId === g.sambal && x.isActive)
      .sort((x, y) => x.sortOrder - y.sortOrder)
      .map((x) => x.name);
    expect(sambal).toEqual(['SP', 'S', 'P', 'TB']);
    const menu = await publicCall(a, 'GET', '/public/menu?channel=WEB');
    expect(menu.status, JSON.stringify(menu.error)).toBe(200);
    const pub = menu.data.products.find((x: { id: string }) => x.id === steak);
    expect(pub.modifierGroups.map((x: { name: string }) => x.name)).toEqual(['Saus steak', 'Sambal']);

    const basicProduct = await product(basic, 'Steak Basic', 50_000);
    const basicView = await basic.call('GET', `/products/${basicProduct}`);
    expect(basicView.status).toBe(200);
    expect(basicView.data.modifiers).toEqual([]);
  });
});
