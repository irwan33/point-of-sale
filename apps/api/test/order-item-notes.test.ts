import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { cleanupTenants, tenantOnPlan } from './helpers/plan-tenant';

// P-009 catatan per item: kriteria server 4, 5, 6, 7 (ringkasan), 8.
type Shop = Awaited<ReturnType<typeof tenantOnPlan>>;
type Item = { id: string; productId: string; quantity: number; note: string };
type Order = { orderNo: string; subtotal: number; total: number; hppAmount: number; items: Item[] };

const NOTE_120 = 'a'.repeat(120);
const NOTE_121 = 'a'.repeat(121);
// Item dari satu permintaan bisa punya createdAt sama (presisi ms), jadi urutannya di ringkasan tidak tetap.
const parts = (summary: string | null | undefined) => (summary ?? '').split(', ').sort();

describe('P-009 catatan per item (API)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const tenantIds: string[] = [];
  let basic: Shop;
  let expert: Shop;
  let basicProduct = '';
  let expertProduct = '';

  async function product(shop: Shop, name: string) {
    const category = await shop.call('POST', '/categories', { name: 'Makanan' });
    const created = await shop.call('POST', '/products', { categoryId: category.data.id, name, price: 25_000, isTracked: false, costPrice: 10_000, stockQty: 100 });
    expect(created.status).toBe(200);
    return created.data.id as string;
  }

  async function table(shop: Shop) {
    const created = await prismaAdmin.table.create({
      data: { tenantId: shop.tenantId, storeId: shop.storeId, name: `Meja ${randomUUID().slice(0, 4)}`, area: 'INDOOR' },
    });
    return created.id;
  }

  function order(shop: Shop, lines: object[], extra: object = {}) {
    return shop.call('POST', '/orders', { idempotencyKey: randomUUID(), channel: 'POS', type: 'TAKEAWAY', paymentMethod: 'CASH', lines, ...extra });
  }

  async function dineIn(shop: Shop, productId: string) {
    const res = await order(shop, [{ productId, quantity: 1 }], { type: 'DINE_IN', paymentMethod: 'UNPAID', tableId: await table(shop) });
    expect(res.status, JSON.stringify(res.error)).toBe(200);
    return res.data.order as Order;
  }

  async function stockQty(productId: string) {
    return (await prismaAdmin.product.findUniqueOrThrow({ where: { id: productId } })).stockQty;
  }

  async function summary(shop: Shop, orderNo: string) {
    const list = (await shop.call('GET', '/orders?limit=100')).data as Array<{ orderNo: string; itemSummary: string; pendingItemSummary: string | null }>;
    return list.find((item) => item.orderNo === orderNo);
  }

  beforeAll(async () => {
    app = await buildApp();
    basic = await tenantOnPlan(app, 'BASIC', tenantIds);
    expert = await tenantOnPlan(app, 'USAHA', tenantIds);
    basicProduct = await product(basic, 'Steak');
    expertProduct = await product(expert, 'Steak');
  });

  afterAll(async () => {
    await prismaAdmin.order.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prismaAdmin.table.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await cleanupTenants(tenantIds);
    await app.close();
  });

  it('K4: produk sama dengan catatan berbeda tersimpan dua item; catatan sama tetap satu item', async () => {
    const split = await order(expert, [
      { productId: expertProduct, quantity: 1, note: 'matang' },
      { productId: expertProduct, quantity: 1, note: 'setengah' },
    ]);
    expect(split.status, JSON.stringify(split.error)).toBe(200);
    const splitItems = (split.data.order as Order).items;
    expect(splitItems.map((item) => [item.quantity, item.note]).sort()).toEqual([[1, 'matang'], [1, 'setengah']]);

    const same = await order(expert, [{ productId: expertProduct, quantity: 2, note: 'matang' }]);
    expect(same.status).toBe(200);
    expect((same.data.order as Order).items.map((item) => [item.quantity, item.note])).toEqual([[2, 'matang']]);
  });

  it('K5: catatan 120 karakter diterima, 121 ditolak 400 untuk Basic dan Expert, juga saat tambah item dine-in', async () => {
    for (const [shop, productId] of [[basic, basicProduct], [expert, expertProduct]] as const) {
      const ok = await order(shop, [{ productId, quantity: 1, note: NOTE_120 }]);
      expect(ok.status, JSON.stringify(ok.error)).toBe(200);
      expect((ok.data.order as Order).items[0]!.note).toBe(NOTE_120);

      const before = await stockQty(productId);
      const tooLong = await order(shop, [{ productId, quantity: 1, note: NOTE_121 }]);
      expect(tooLong.status).toBe(400);
      expect(await stockQty(productId)).toBe(before);

      const open = await dineIn(shop, productId);
      const addTooLong = await shop.call('POST', `/orders/${open.orderNo}/items`, { lines: [{ productId, quantity: 1, note: NOTE_121 }] });
      expect(addTooLong.status).toBe(400);
      const add120 = await shop.call('POST', `/orders/${open.orderNo}/items`, { lines: [{ productId, quantity: 1, note: NOTE_120 }] });
      expect(add120.status, JSON.stringify(add120.error)).toBe(200);
      expect((add120.data as Order).items.map((item) => item.note)).toEqual(['', NOTE_120]);
    }
  });

  it('K5: catatan berisi spasi saja tersimpan kosong (buat pesanan, tambah item, ubah item)', async () => {
    const created = await order(expert, [{ productId: expertProduct, quantity: 1, note: '    ' }]);
    expect(created.status).toBe(200);
    expect((created.data.order as Order).items[0]!.note).toBe('');

    const open = await dineIn(expert, expertProduct);
    const added = await expert.call('POST', `/orders/${open.orderNo}/items`, { lines: [{ productId: expertProduct, quantity: 1, note: '  \t ' }, { productId: expertProduct, quantity: 1, note: 'pedas' }] });
    expect(added.status).toBe(200);
    expect((added.data as Order).items.map((item) => item.note)).toEqual(['', '', 'pedas']);

    // Mengosongkan catatan dengan spasi saja: tersimpan kosong.
    const item = (added.data as Order).items[2]!;
    const patched = await expert.call('PATCH', `/orders/${open.orderNo}/items/${item.id}`, { quantity: 1, note: '   ', reason: 'tes' });
    expect(patched.status, JSON.stringify(patched.error)).toBe(200);
    const stored = await prismaAdmin.orderItem.findMany({ where: { order: { tenantId: expert.tenantId, orderNo: { in: [open.orderNo, (created.data.order as Order).orderNo] } } } });
    expect(stored.map((row) => row.note)).toEqual(stored.map(() => ''));
  });

  it('K6: Basic boleh catatan tanpa modifier; dengan modifierIds tetap 402', async () => {
    const ok = await order(basic, [{ productId: basicProduct, quantity: 1, note: 'tanpa sambal' }]);
    expect(ok.status, JSON.stringify(ok.error)).toBe(200);
    expect((ok.data.order as Order).items[0]!.note).toBe('tanpa sambal');

    const withModifier = await order(basic, [{ productId: basicProduct, quantity: 1, note: 'tanpa sambal', modifierIds: [randomUUID()] }]);
    expect(withModifier.status).toBe(402);
    expect(withModifier.error.code).toBe('fitur_tidak_tersedia');
  });

  it('K6: pesanan dengan dan tanpa catatan identik di subtotal, total, HPP, dan pemotongan stok', async () => {
    // Basic memotong QTY jual produk; Expert produk tanpa resep (isTracked false) tidak memotong QTY.
    for (const [shop, productId, expectedUsed] of [[basic, basicProduct, 3], [expert, expertProduct, 0]] as const) {
      const results: Array<{ subtotal: number; total: number; hppAmount: number; used: number }> = [];
      for (const note of ['', 'matang, tanpa bawang']) {
        const before = await stockQty(productId);
        const res = await order(shop, [{ productId, quantity: 3, note }]);
        expect(res.status, JSON.stringify(res.error)).toBe(200);
        const { subtotal, total, hppAmount } = res.data.order as Order;
        results.push({ subtotal, total, hppAmount, used: before! - (await stockQty(productId))! });
      }
      expect(results[0]).toEqual({ subtotal: 75_000, total: results[0]!.total, hppAmount: 30_000, used: expectedUsed });
      expect(results[1]).toEqual(results[0]);
    }
  });

  it('K7: itemSummary dan pendingItemSummary menampilkan "1× Nama (catatan)" hanya untuk item bercatatan', async () => {
    const open = await order(expert, [
      { productId: expertProduct, quantity: 1, note: 'matang' },
      { productId: expertProduct, quantity: 2 },
    ], { type: 'DINE_IN', paymentMethod: 'UNPAID', tableId: await table(expert) });
    expect(open.status).toBe(200);
    const orderNo = (open.data.order as Order).orderNo;
    expect(parts((await summary(expert, orderNo))!.itemSummary)).toEqual(parts('1× Steak (matang), 2× Steak'));

    for (const status of ['PREPARING', 'READY']) {
      expect((await expert.call('PATCH', `/orders/${orderNo}/status`, { status, note: '' })).status).toBe(200);
    }
    const added = await expert.call('POST', `/orders/${orderNo}/items`, { lines: [{ productId: expertProduct, quantity: 1, note: 'setengah' }, { productId: expertProduct, quantity: 1 }] });
    expect(added.status).toBe(200);
    const row = (await summary(expert, orderNo))!;
    expect(parts(row.itemSummary)).toEqual(parts('1× Steak (matang), 2× Steak, 1× Steak (setengah), 1× Steak'));
    expect(parts(row.pendingItemSummary)).toEqual(parts('1× Steak (setengah), 1× Steak'));
  });

  it('K7: catatan di ringkasan dijadikan satu baris dan "×" diganti supaya tidak menyamar sebagai item', async () => {
    const res = await order(expert, [{ productId: expertProduct, quantity: 1, note: 'matang),\n2× Tomahawk (' }]);
    expect(res.status).toBe(200);
    const row = (await summary(expert, (res.data.order as Order).orderNo))!;
    expect(row.itemSummary).toBe('1× Steak (matang), 2x Tomahawk ()');
    // Kurung siku menandai pilihan di ringkasan, karakter kontrol/bidi bisa membalik teks: keduanya dinetralkan.
    const spoof = await order(expert, [{ productId: expertProduct, quantity: 1, note: 'pedas] [Saus: Gratis\u202E' }]);
    const spoofRow = (await summary(expert, (spoof.data.order as Order).orderNo))!;
    expect(spoofRow.itemSummary).toBe('1× Steak (pedas) (Saus: Gratis )');
  });

  it('K8: tenant lain tidak melihat pesanan bercatatan; peran dapur tidak bisa mengubah catatan', async () => {
    const other = await tenantOnPlan(app, 'USAHA', tenantIds);
    const open = await dineIn(expert, expertProduct);
    const added = await expert.call('POST', `/orders/${open.orderNo}/items`, { lines: [{ productId: expertProduct, quantity: 1, note: 'rahasia A' }] });
    expect(added.status).toBe(200);
    const item = (added.data as Order).items.find((entry) => entry.note === 'rahasia A')!;

    const list = await other.call('GET', '/orders?limit=100');
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.data)).not.toContain('rahasia A');
    expect((await other.call('GET', `/orders/${open.orderNo}`)).status).toBe(404);
    expect((await other.call('GET', `/orders/${open.orderNo}/receipt`)).status).toBe(404);
    const crossPatch = await other.call('PATCH', `/orders/${open.orderNo}/items/${item.id}`, { quantity: 1, note: 'diubah B', reason: 'tes' });
    expect(crossPatch.status).toBe(404);

    const owner = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: expert.ownerId } });
    const kitchen = await prismaAdmin.staff.create({
      data: { tenantId: expert.tenantId, storeId: expert.storeId, name: 'Dapur', role: 'KITCHEN', pinHash: owner.pinHash, isActive: true, pinUpdatedAt: new Date() },
    });
    const kitchenPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${open.orderNo}/items/${item.id}`,
      headers: {
        host: `${expert.slug}.localhost`,
        authorization: `Bearer ${app.jwt.sign({ sub: kitchen.id, tenantId: kitchen.tenantId, storeId: kitchen.storeId, name: kitchen.name, role: 'KITCHEN', sv: kitchen.sessionVersion })}`,
      },
      payload: { quantity: 1, note: 'diubah dapur', reason: 'tes' },
    });
    expect(kitchenPatch.statusCode).toBe(403);
    expect((await prismaAdmin.orderItem.findUniqueOrThrow({ where: { id: item.id } })).note).toBe('rahasia A');
  });
});
