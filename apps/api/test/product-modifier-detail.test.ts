import { randomUUID } from 'node:crypto';

import { createIngredientWithCost } from '@pos/db';
import { MAX_MONEY_VALUE, modifierGroupRuleError } from '@pos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

// P-012a (8 kriteria): simpan grup + pilihan + pemasangan ke menu dalam satu transaksi, tambah satu pilihan, pasang tambahan lama (hanya menambah).
type Shop = Awaited<ReturnType<typeof tenantOnPlan>>;
type Res = Awaited<ReturnType<Shop['call']>>;
type Option = { id: string; name: string; price: number; groupId: string | null; sortOrder: number };
type ProductView = { id: string; modifiers: Option[]; modifierGroups: Array<{ id: string; name: string; minSelect: number; maxSelect: number }> };
type Order = { id: string; orderNo: string; subtotal: number; items: Array<{ unitPrice: number; lineTotal: number; modifiers: Array<{ name: string; price: number }> }> };

describe('P-012a simpan grup pilihan sekali dari Detail menu (API)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];
  let a: Shop;
  let b: Shop;
  let basic: Shop;
  let crispy = '';
  let sirloin = '';
  let bProduct = '';
  let bGroup = '';
  let daging = '';
  let tableToken = '';
  const g: Record<string, string> = {};
  const m: Record<string, string> = {};

  // Bentuk rute P-012a dipusatkan di sini.
  const createGroup = (shop: Shop, productId: string, body: object) => shop.call('POST', `/products/${productId}/modifier-groups`, body);
  const addOption = (shop: Shop, productId: string, body: object) => shop.call('POST', `/products/${productId}/modifier-options`, body);
  const attachGroup = (shop: Shop, productId: string, groupId: string) => shop.call('POST', `/products/${productId}/modifier-groups/${groupId}`);
  const attachAddons = (shop: Shop, productId: string, modifierIds: string[]) => shop.call('POST', `/products/${productId}/modifiers`, { modifierIds });
  const opts = (names: string[], price = 0) => names.map((name) => ({ name, price }));

  async function staffCall(shop: Shop, role: 'CASHIER' | 'KITCHEN', method: 'POST', url: string, payload?: object) {
    const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: shop.ownerId } });
    const staff = await prismaAdmin.staff.create({
      data: { tenantId: shop.tenantId, storeId: shop.storeId, name: `${role} ${randomUUID().slice(0, 4)}`, role, pinHash: owner.pinHash, isActive: true, pinUpdatedAt: new Date() },
    });
    const token = app.jwt.sign({ sub: staff.id, tenantId: staff.tenantId, storeId: staff.storeId, name: staff.name, role, sv: staff.sessionVersion });
    const res = await app.inject({ method, url: `/api/v1${url}`, headers: { host: `${shop.slug}.localhost`, authorization: `Bearer ${token}` }, payload });
    return res.statusCode;
  }

  async function publicCall(shop: Shop, url: string, payload: object): Promise<Res> {
    const res = await app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { host: `${shop.slug}.localhost` }, payload });
    const body = res.body ? res.json() : {};
    return { status: res.statusCode, data: body.data, error: body.error };
  }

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

  async function ok(res: Res | Promise<Res>) {
    const r = await res;
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    return r.data;
  }

  async function view(shop: Shop, productId: string) {
    return (await ok(shop.call('GET', `/products/${productId}`))) as ProductView;
  }

  const linkedIds = async (shop: Shop, productId: string) => (await view(shop, productId)).modifiers.map((x) => x.id).sort();

  /** Jumlah baris yang disentuh rute P-012a; harus sama persis bila panggilan gagal. */
  async function counts(shop: Shop) {
    const where = { tenantId: shop.tenantId };
    return {
      groups: await prismaAdmin.modifierGroup.count({ where }),
      modifiers: await prismaAdmin.modifier.count({ where }),
      links: await prismaAdmin.productModifier.count({ where }),
      audits: await prismaAdmin.auditLog.count({ where }),
    };
  }

  async function expectNoChange(send: () => Promise<Res>, statuses: number[], message?: string) {
    const before = await counts(a);
    const res = await send();
    expect(statuses, `${res.status} ${JSON.stringify(res.error)}`).toContain(res.status);
    if (message) expect(res.error?.message).toContain(message);
    expect(await counts(a)).toEqual(before);
    return res;
  }

  function posOrder(shop: Shop, productId: string, modifierIds: string[]) {
    return shop.call('POST', '/orders', {
      idempotencyKey: randomUUID(), channel: 'POS', type: 'TAKEAWAY', paymentMethod: 'CASH', lines: [{ productId, quantity: 1, modifierIds }],
    });
  }

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    a = await tenantOnPlan(app, 'USAHA', tenantIds);
    b = await tenantOnPlan(app, 'USAHA', tenantIds);
    basic = await tenantOnPlan(app, 'BASIC', tenantIds);
    await prismaAdmin.storeSetting.updateMany({
      where: { tenantId: a.tenantId },
      data: { qrEnabled: true, hoursEnabled: false, maxPendingPerTable: 50, qrPaymentMode: 'CASHIER', paymentMethods: { CASH: true, QRIS: true, CARD: true, UNPAID: true, COMPLIMENT: true } },
    });

    daging = randomUUID();
    await createIngredientWithCost({
      client: prismaAdmin,
      data: { id: daging, tenantId: a.tenantId, storeId: a.storeId, name: 'Daging Contoh', baseUnit: 'g', currentStock: 10_000 },
      costPerBaseUnit: 10, source: 'TEST_FIXTURE', reason: 'Fixture detail menu', actor: { staffId: null, name: 'Sistem Tes' },
    });
    crispy = await product(a, 'Steak Crispy', 80_000);
    sirloin = await product(a, 'Steak Sirloin', 30_000, { ingredientId: daging, quantity: 200 });

    // Data lama lewat API yang sudah ada: grup Saus steak dipakai bersama dua menu, grup Nasi, tambahan tanpa grup.
    g.saus = (await ok(a.call('POST', '/modifier-groups', { name: 'Saus steak', minSelect: 1, maxSelect: 1 }))).id;
    g.nasi = (await ok(a.call('POST', '/modifier-groups', { name: 'Nasi', minSelect: 0, maxSelect: 1 }))).id;
    for (const [key, name, groupId, sortOrder] of [
      ['bp', 'Saus Black Pepper', g.saus, 0], ['mush', 'Saus Mushroom', g.saus, 1], ['putih', 'Nasi Putih', g.nasi, 0], ['kerupuk', 'Kerupuk Contoh', null, 0], ['telur', 'Telur Contoh', null, 0],
    ] as const) {
      m[key] = (await ok(a.call('POST', '/modifiers', { name, price: key === 'telur' ? 4_000 : 0, groupId, sortOrder }))).id;
    }
    await ok(a.call('PUT', `/products/${crispy}/modifiers`, { modifierIds: [m.bp, m.mush, m.putih] }));
    await ok(a.call('PUT', `/products/${sirloin}/modifiers`, { modifierIds: [m.bp, m.mush, m.putih, m.kerupuk] }));

    bProduct = await product(b, 'Menu Tenant B', 20_000);
    bGroup = (await ok(b.call('POST', '/modifier-groups', { name: 'Rahasia B', minSelect: 0, maxSelect: 1 }))).id;

    const table = await prismaAdmin.table.create({ data: { tenantId: a.tenantId, storeId: a.storeId, name: `D-${randomUUID().slice(0, 6)}`, area: 'INDOOR' } });
    tableToken = `dtl-${randomUUID()}`;
    await prismaAdmin.tableToken.create({ data: { tenantId: a.tenantId, tableId: table.id, token: tableToken } });
  });

  afterAll(async () => {
    await prismaAdmin.order.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await cleanupTenants(tenantIds);
    await app.close();
  });

  it('k1: satu panggilan membuat grup Level pedas + 5 pilihan berurut dan terpasang ke menu; pilihan lama menu tetap', async () => {
    const before = await counts(a);
    const oldLinks = await linkedIds(a, sirloin);
    await ok(createGroup(a, sirloin, { name: 'Level pedas', minSelect: 1, maxSelect: 2, options: opts(['SP', 'S', 'P', 'PB', 'TB']) }));
    const after = await counts(a);
    expect([after.groups - before.groups, after.modifiers - before.modifiers, after.links - before.links]).toEqual([1, 5, 5]);

    const group = await prismaAdmin.modifierGroup.findFirstOrThrow({ where: { tenantId: a.tenantId, name: 'Level pedas' }, include: { modifiers: { orderBy: { sortOrder: 'asc' } } } });
    // Grup baru masuk urutan terakhir outlet.
    const maxOther = await prismaAdmin.modifierGroup.aggregate({ where: { storeId: group.storeId, id: { not: group.id } }, _max: { sortOrder: true } });
    expect(group.sortOrder).toBe((maxOther._max.sortOrder ?? -1) + 1);
    expect([group.minSelect, group.maxSelect, group.isActive]).toEqual([1, 2, true]);
    expect(group.modifiers.map((x) => [x.name, x.sortOrder, Number(x.price), x.isActive])).toEqual(
      ['SP', 'S', 'P', 'PB', 'TB'].map((name, i) => [name, i, 0, true]),
    );
    g.pedas = group.id;
    m.sp = group.modifiers[0]!.id;
    m.s = group.modifiers[1]!.id;

    const detail = await view(a, sirloin);
    expect(detail.modifierGroups.map((x) => x.name)).toContain('Level pedas');
    expect(detail.modifiers.filter((x) => x.groupId === group.id).map((x) => x.name)).toEqual(['SP', 'S', 'P', 'PB', 'TB']);
    expect(detail.modifiers.map((x) => x.id)).toEqual(expect.arrayContaining(oldLinks));
    // Tanpa efek bahan.
    expect(await prismaAdmin.modifierEffect.count({ where: { modifierId: { in: group.modifiers.map((x) => x.id) } } })).toBe(0);
  });

  it('k2: gagal (nama/harga/aturan/daftar/menu) ditolak tanpa sisa; gagal di pilihan ke-3 tidak meninggalkan grup, pilihan 1-2, atau tautan', async () => {
    const send = (body: object, productId = sirloin) => () => createGroup(a, productId, { name: 'Grup Gagal', minSelect: 0, maxSelect: 1, ...body });
    await expectNoChange(send({ name: 'Saus steak', options: opts(['Baru 1']) }), [400, 409], 'Nama grup sudah dipakai');
    // Pilihan ke-3 bentrok dengan tambahan outlet yang sudah ada.
    await expectNoChange(send({ name: 'Grup Ketiga', options: opts(['Gagal Satu', 'Gagal Dua', 'Kerupuk Contoh']) }), [400, 409], 'Nama tambahan sudah dipakai');
    await expectNoChange(send({ options: opts(['Kembar', 'Lain', 'Kembar']) }), [400, 409], 'Nama tambahan sudah dipakai');
    await expectNoChange(send({ options: [{ name: 'Gagal Satu', price: 0 }, { name: 'Gagal Dua', price: 0 }, { name: 'Harga Pecahan', price: 12.5 }] }), [400]);
    await expectNoChange(send({ options: [{ name: 'Harga Minus', price: -1 }] }), [400]);
    await expectNoChange(send({ options: [{ name: 'Harga Raksasa', price: MAX_MONEY_VALUE + 1 }] }), [400]);
    await expectNoChange(send({ minSelect: 2, maxSelect: 1, options: opts(['A1', 'A2']) }), [400]);
    await expectNoChange(send({ minSelect: 3, maxSelect: 3, options: opts(['B1', 'B2']) }), [400]);
    await expectNoChange(send({ options: [] }), [400]);
    await expectNoChange(send({ options: opts(Array.from({ length: 21 }, (_, i) => `Banyak ${i}`)) }), [400]);
    await expectNoChange(send({ options: opts(['Menu Hilang']) }, randomUUID()), [404]);
    for (const name of ['Gagal Satu', 'Gagal Dua', 'Grup Ketiga', 'Grup Gagal', 'A1', 'B1', 'Kembar']) {
      expect(await prismaAdmin.modifier.count({ where: { tenantId: a.tenantId, name } }), name).toBe(0);
      expect(await prismaAdmin.modifierGroup.count({ where: { tenantId: a.tenantId, name } }), name).toBe(0);
    }
    // Pesan galat berbahasa Indonesia, bukan teks mentah validator.
    const res = await createGroup(a, sirloin, { name: 'Grup Gagal', minSelect: 0, maxSelect: 1, options: [] });
    expect(res.error?.message).toMatch(/[a-z]/);
    expect(res.error?.message).not.toMatch(/must|expected|required|invalid/i);
  });

  it('k3: tidak menimpa tautan menu lain; dua simpan bersamaan ke menu yang sama: semua tautan ada', async () => {
    const crispyBefore = await linkedIds(a, crispy);
    const sirloinBefore = await linkedIds(a, sirloin);
    const [x, y] = await Promise.all([
      createGroup(a, sirloin, { name: 'Topping Bersamaan', minSelect: 0, maxSelect: 2, options: opts(['Keju Contoh', 'Jamur Contoh']) }),
      addOption(a, sirloin, { name: 'Acar Bersamaan', price: 1_000, groupId: null }),
    ]);
    expect([x.status, y.status], JSON.stringify([x.error, y.error])).toEqual([200, 200]);
    const after = await view(a, sirloin);
    expect(after.modifiers.map((o) => o.id)).toEqual(expect.arrayContaining(sirloinBefore));
    expect(after.modifiers.map((o) => o.name)).toEqual(expect.arrayContaining(['Keju Contoh', 'Jamur Contoh', 'Acar Bersamaan']));
    // Saus steak dipakai bersama Steak Crispy: tautan Crispy tidak tersentuh.
    expect(await linkedIds(a, crispy)).toEqual(crispyBefore);
  });

  it('k4: tambah Nasi TO Rp5.000 ke grup Nasi: urutan terakhir, terpasang ke menu ini saja; tanpa grup; harga 0 gratis', async () => {
    const crispyBefore = await linkedIds(a, crispy);
    await ok(addOption(a, sirloin, { name: 'Nasi TO', price: 5_000, groupId: g.nasi }));
    const nasi = await prismaAdmin.modifier.findMany({ where: { groupId: g.nasi }, orderBy: { sortOrder: 'asc' } });
    expect(nasi.map((x) => x.name).at(-1)).toBe('Nasi TO');
    expect(nasi.at(-1)!.sortOrder).toBeGreaterThan(nasi.at(-2)!.sortOrder);
    const nasiTo = nasi.at(-1)!;
    expect(Number(nasiTo.price)).toBe(5_000);
    m.nasiTo = nasiTo.id;
    expect(await linkedIds(a, sirloin)).toContain(nasiTo.id);
    expect(await linkedIds(a, crispy)).toEqual(crispyBefore);

    await ok(addOption(a, sirloin, { name: 'Sendok Gratis', price: 0 }));
    const free = await prismaAdmin.modifier.findFirstOrThrow({ where: { tenantId: a.tenantId, name: 'Sendok Gratis' } });
    expect([free.groupId, Number(free.price), free.isActive]).toEqual([null, 0, true]);
    expect((await view(a, sirloin)).modifiers.find((x) => x.id === free.id)).toMatchObject({ price: 0, groupId: null });

    // Validasi sama: nama kembar 409/400, harga pecahan 400, tanpa sisa.
    await expectNoChange(() => addOption(a, sirloin, { name: 'Nasi TO', price: 0, groupId: g.nasi }), [400, 409], 'Nama tambahan sudah dipakai');
    await expectNoChange(() => addOption(a, sirloin, { name: 'Pecahan', price: 12.5 }), [400]);
    await expectNoChange(() => addOption(a, randomUUID(), { name: 'Menu Hilang', price: 0 }), [404]);
  });

  it('k4b: pasang grup dan tambahan yang sudah ada hanya menambah (tautan lama tetap, ulang tidak menggandakan)', async () => {
    const crispyBefore = await linkedIds(a, crispy);
    await ok(attachGroup(a, crispy, g.pedas!));
    const afterGroup = await linkedIds(a, crispy);
    expect(afterGroup).toEqual(expect.arrayContaining(crispyBefore));
    expect(afterGroup).toEqual(expect.arrayContaining([m.sp, m.s]));

    await ok(attachAddons(a, crispy, [m.telur!]));
    await ok(attachAddons(a, crispy, [m.telur!]));
    const afterAddon = await linkedIds(a, crispy);
    expect(afterAddon).toEqual([...afterGroup, m.telur!].sort());
    expect(await prismaAdmin.productModifier.count({ where: { productId: crispy, modifierId: m.telur } })).toBe(1);
    await expectNoChange(() => attachAddons(a, crispy, [randomUUID()]), [400, 404]);
  });

  it('keamanan: tambahan atau grup nonaktif tidak bisa dipasang ke menu', async () => {
    const off = await prismaAdmin.modifier.update({ where: { id: m.telur! }, data: { isActive: false } });
    await expectNoChange(() => attachAddons(a, sirloin, [off.id]), [400], 'Sebagian modifier tidak ditemukan.');
    await prismaAdmin.modifier.update({ where: { id: off.id }, data: { isActive: true } });
    await prismaAdmin.modifierGroup.update({ where: { id: g.pedas! }, data: { isActive: false } });
    await expectNoChange(() => attachGroup(a, sirloin, g.pedas!), [400], 'Grup pilihan tidak ditemukan.');
    await prismaAdmin.modifierGroup.update({ where: { id: g.pedas! }, data: { isActive: true } });
  });

  it('k5: kasir/dapur 403, tanpa token 401, Basic 402, id tenant lain 404/400 tanpa bocoran (dua arah)', async () => {
    const routes = [
      [`/products/${sirloin}/modifier-groups`, { name: 'Dari Kasir', minSelect: 0, maxSelect: 1, options: opts(['Kasir 1']) }],
      [`/products/${sirloin}/modifier-options`, { name: 'Dari Kasir 2', price: 0 }],
      [`/products/${sirloin}/modifiers`, { modifierIds: [m.telur] }],
      [`/products/${sirloin}/modifier-groups/${g.saus}`, undefined],
    ] as const;
    const before = await counts(a);
    for (const [url, body] of routes) {
      expect(await staffCall(a, 'CASHIER', 'POST', url, body), url).toBe(403);
      expect(await staffCall(a, 'KITCHEN', 'POST', url, body), url).toBe(403);
      const anon = await app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { host: `${a.slug}.localhost` }, payload: body });
      expect(anon.statusCode, url).toBe(401);
    }
    expect(await counts(a)).toEqual(before);

    const basicProduct = await product(basic, 'Menu Basic', 10_000);
    expect((await createGroup(basic, basicProduct, { name: 'Basic', minSelect: 0, maxSelect: 1, options: opts(['X']) })).status).toBe(402);
    expect((await addOption(basic, basicProduct, { name: 'Basic X', price: 0 })).status).toBe(402);
    expect((await attachAddons(basic, basicProduct, [randomUUID()])).status).toBe(402);
    expect((await attachGroup(basic, basicProduct, randomUUID())).status).toBe(402);
    expect(await prismaAdmin.modifier.count({ where: { tenantId: basic.tenantId } })).toBe(0);

    // A memakai menu/grup B, dan B memakai menu/grup A.
    for (const [caller, otherProduct, otherGroup, ownProduct] of [[a, bProduct, bGroup, sirloin], [b, sirloin, g.saus!, bProduct]] as const) {
      const leaks: Res[] = [
        await createGroup(caller, otherProduct, { name: 'Bajak', minSelect: 0, maxSelect: 1, options: opts(['Bajak 1']) }),
        await addOption(caller, otherProduct, { name: 'Bajak 2', price: 0 }),
        await attachAddons(caller, otherProduct, [randomUUID()]),
        await attachGroup(caller, otherProduct, otherGroup),
      ];
      for (const res of leaks) expect(res.status, JSON.stringify(res.error)).toBe(404);
      const groupLeak = [await addOption(caller, ownProduct, { name: 'Bajak 3', price: 0, groupId: otherGroup }), await attachGroup(caller, ownProduct, otherGroup)];
      for (const res of groupLeak) {
        expect([400, 404], JSON.stringify(res.error)).toContain(res.status);
        expect(res.error?.message).toContain('Grup pilihan tidak ditemukan');
      }
      for (const res of [...leaks, ...groupLeak]) expect(JSON.stringify(res)).not.toMatch(/Rahasia B|Menu Tenant B|Steak Sirloin|Saus steak/);
    }
    expect(await prismaAdmin.modifier.count({ where: { name: { startsWith: 'Bajak' } } })).toBe(0);
    expect(await prismaAdmin.productModifier.count({ where: { tenantId: b.tenantId } })).toBe(0);
  });

  it('k6: satu audit per aksi sukses memuat pelaku, nama, aturan, harga, menu; aksi gagal tanpa audit', async () => {
    const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: a.ownerId } });
    const since = new Date(Date.now() - 1);
    await ok(createGroup(a, sirloin, { name: 'Minuman Audit', minSelect: 0, maxSelect: 2, options: [{ name: 'Teh Audit', price: 3_000 }, { name: 'Kopi Audit', price: 6_500 }] }));
    let rows = await prismaAdmin.auditLog.findMany({ where: { tenantId: a.tenantId, createdAt: { gte: since } } });
    expect(rows).toHaveLength(1);
    const text = JSON.stringify(rows[0]);
    expect(rows[0]!.actorStaffId).toBe(owner.id);
    for (const part of ['Minuman Audit', 'Teh Audit', 'Kopi Audit', 'Steak Sirloin', '3000', '6500']) expect(text, part).toContain(part);
    expect(text).toMatch(/0\D+2/);

    await ok(addOption(a, sirloin, { name: 'Es Audit', price: 2_500, groupId: g.nasi }));
    rows = await prismaAdmin.auditLog.findMany({ where: { tenantId: a.tenantId, createdAt: { gte: since } }, orderBy: { createdAt: 'asc' } });
    expect(rows).toHaveLength(2);
    for (const part of ['Es Audit', '2500', 'Steak Sirloin']) expect(JSON.stringify(rows[1]), part).toContain(part);

    await ok(attachAddons(a, sirloin, [m.telur!]));
    rows = await prismaAdmin.auditLog.findMany({ where: { tenantId: a.tenantId, createdAt: { gte: since } } });
    expect(rows).toHaveLength(3);
    expect(JSON.stringify(rows.find((r) => r.metadata && JSON.stringify(r.metadata).includes(m.telur!)))).toContain('Telur Contoh');

    await ok(attachGroup(a, crispy, g.nasi!));
    rows = await prismaAdmin.auditLog.findMany({ where: { tenantId: a.tenantId, createdAt: { gte: since } } });
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => r.action).join('|')).toMatch(/Nasi.*Steak Crispy/);

    await expectNoChange(() => createGroup(a, sirloin, { name: 'Minuman Audit', minSelect: 0, maxSelect: 1, options: opts(['Lagi']) }), [400, 409]);
  });

  it('k7: data lama dan pesanan lama tidak berubah; harga baris 30.000 + 5.000 = 35.000', async () => {
    const old = await posOrder(a, crispy, [m.bp!, m.putih!, m.sp!]);
    expect(old.status, JSON.stringify(old.error)).toBe(200);
    const oldNo = (old.data.order as Order).orderNo;
    const oldDetail = (await ok(a.call('GET', `/orders/${oldNo}`))) as Order;

    const groupsBefore = (await ok(a.call('GET', '/modifier-groups'))) as Array<{ id: string }>;
    const modsBefore = (await ok(a.call('GET', '/modifiers?limit=100'))) as Array<{ id: string }>;
    const crispyBefore = await view(a, crispy);

    await ok(createGroup(a, sirloin, { name: 'Pinggiran', minSelect: 0, maxSelect: 1, options: opts(['Kentang Contoh', 'Salad Contoh']) }));
    await ok(addOption(a, sirloin, { name: 'Saus Ekstra', price: 2_000, groupId: g.saus }));

    // Baris lama sama persis; yang baru hanya bertambah.
    const groupsAfter = (await ok(a.call('GET', '/modifier-groups'))) as Array<{ id: string; modifiers: Array<{ name: string }> }>;
    const modsAfter = (await ok(a.call('GET', '/modifiers?limit=100'))) as Array<{ id: string }>;
    const sameIds = <T extends { id: string }>(rows: T[], ids: string[]) => rows.filter((r) => ids.includes(r.id));
    const stripSaus = (rows: Array<{ id: string; modifiers?: unknown }>) => rows.map((r) => (r.id === g.saus ? { ...r, modifiers: undefined, updatedAt: undefined } : r));
    expect(stripSaus(sameIds(groupsAfter, groupsBefore.map((r) => r.id)))).toEqual(stripSaus(groupsBefore));
    expect(sameIds(modsAfter, modsBefore.map((r) => r.id))).toEqual(modsBefore);
    expect(await view(a, crispy)).toEqual(crispyBefore);
    expect((await ok(a.call('GET', `/orders/${oldNo}`))) as Order).toEqual(oldDetail);

    // Uang: Steak Sirloin 30.000 + Nasi TO 5.000 (grup Saus steak wajib: Black Pepper Rp0).
    const res = await posOrder(a, sirloin, [m.bp!, m.nasiTo!, m.sp!]);
    expect(res.status, JSON.stringify(res.error)).toBe(200);
    const detail = (await ok(a.call('GET', `/orders/${(res.data.order as Order).orderNo}`))) as Order;
    expect(detail.items[0]!.lineTotal).toBe(35_000);
    expect(detail.subtotal).toBe(35_000);
    expect(detail.items[0]!.modifiers).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Nasi TO', price: 5_000 })]));
  });

  it('k8: grup wajib dari rute baru ditolak bila kosong di kasir dan QR meja, diterima bila sesuai; stok tidak berubah oleh pembuatan grup', async () => {
    const stockBefore = Number((await prismaAdmin.ingredient.findUniqueOrThrow({ where: { id: daging } })).currentStock);
    const menu = await product(a, 'Steak Wajib', 30_000);
    await ok(createGroup(a, menu, { name: 'Kematangan', minSelect: 1, maxSelect: 1, options: opts(['Medium', 'Well done']) }));
    expect(Number((await prismaAdmin.ingredient.findUniqueOrThrow({ where: { id: daging } })).currentStock)).toBe(stockBefore);
    const opt = await prismaAdmin.modifier.findFirstOrThrow({ where: { tenantId: a.tenantId, name: 'Medium' } });
    const message = modifierGroupRuleError({ name: 'Kematangan', minSelect: 1, maxSelect: 1 }, 0)!;

    const ordersBefore = await prismaAdmin.order.count({ where: { tenantId: a.tenantId } });
    const pos = await posOrder(a, menu, []);
    const qrLine = [{ productId: menu, quantity: 1, modifierIds: [] as string[] }];
    const qr = await publicCall(a, '/public/orders', { idempotencyKey: randomUUID(), channel: 'TABLE_QR', tableToken, lines: qrLine });
    for (const res of [pos, qr]) {
      expect([400, 409], JSON.stringify(res.data ?? res.error)).toContain(res.status);
      expect(res.error.message).toBe(message);
    }
    expect(await prismaAdmin.order.count({ where: { tenantId: a.tenantId } })).toBe(ordersBefore);

    expect((await posOrder(a, menu, [opt.id])).status).toBe(200);
    const qrOk = await publicCall(a, '/public/orders', { idempotencyKey: randomUUID(), channel: 'TABLE_QR', tableToken, lines: [{ ...qrLine[0]!, modifierIds: [opt.id] }] });
    expect(qrOk.status, JSON.stringify(qrOk.error)).toBe(200);
  });
});
