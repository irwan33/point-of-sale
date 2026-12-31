import {
  ORDER_STATUS_LABELS,
  ORDER_TO_PRODUCT_CHANNEL,
  canTransitionOrderStatus,
  computeIngredientNeeds,
  computeOrderTotals,
  formatIDR,
  formatOrderNumber,
  mergeNeeds,
  multiplyNeeds,
  unique,
  type IngredientNeeds,
  type ModifierEffectValue,
  type OnlinePlatform,
  type OrderChannel,
  type OrderType,
  type PaymentMethod,
  type PaymentStatus,
  type ServiceFee,
  modifierGroupRuleError,
} from '@pos/shared';
import type { Prisma } from '@pos/db';

import {
  badRequest,
  conflict,
  forbidden,
  insufficientStock,
  internalError,
  invalidOrderState,
  notFound,
  tableUnavailable,
} from './errors';
import { isModifierSelectable, resolveProductModifierGroups } from './catalog';
import { assertFeature, getEntitlements } from './entitlements';
import { prisma } from './prisma';
import { numberValue } from './serialization';
import { assertOutletOpen, getStoreContext } from './store';
import { lockIngredients, withSerializableRetry } from './transaction';
import {
  orderInclude,
  productInclude,
  type OrderWithRelations,
  type StoreWithConfig,
} from './query-types';

const SEQUENCE_START: Record<OrderChannel, number> = {
  POS: 1_024,
  TABLE_QR: 2_001,
  WEBSITE: 3_001,
};

export interface CreateOrderLine {
  productId: string;
  quantity: number;
  modifierIds: string[];
  note: string;
}

export interface CreateOrderParams {
  store: StoreWithConfig;
  channel: OrderChannel;
  type: OrderType;
  tableId: string | null;
  /** Nomor meja dine-in kasir yang diketik; bukan relasi ke data meja. */
  tableLabel?: string | null;
  tableSessionId: string | null;
  onlinePlatform?: OnlinePlatform | null;
  customer: { name: string; phone: string } | null;
  note: string;
  discountPercent: number;
  paymentMethod: PaymentMethod;
  complimentReason?: string;
  paymentStatus?: PaymentStatus;
  /** Pesanan kasir dari antrean offline: tetap diterima (stok boleh minus, outlet tutup, meja berisi); `at` = jam penjualan. */
  offline?: { at: Date | null };
  serviceFee?: ServiceFee;
  /** Persen layanan yang diubah kasir saat bayar (menimpa default toko); gugur pada online food dan komplimen. */
  serviceRate?: number;
  /** Ongkir Rupiah bulat; hanya pesanan DELIVERY kanal POS, bukan komplimen. */
  shippingAmount?: number;
  idempotencyKey: string;
  lines: CreateOrderLine[];
  actor: { id?: string; name: string };
}

export interface CreateOrderResult {
  order: OrderWithRelations;
  duplicate: boolean;
  /** Pesanan offline yang tidak memenuhi grup wajib (diterima, dicatat di audit untuk ditinjau pemilik). */
  groupShortfalls?: string[];
}

interface PreparedModifier {
  id: string;
  name: string;
  groupName: string | null;
  groupSortOrder: number;
  sortOrder: number;
  price: number;
  effects: ModifierEffectValue[];
}

interface PreparedLine {
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  note: string;
  lineTotal: number;
  modifiers: PreparedModifier[];
  needs: IngredientNeeds;
  groupShortfalls: string[];
}

async function loadOrderById(
  client: Prisma.TransactionClient | typeof prisma,
  orderId: string,
): Promise<OrderWithRelations> {
  const order = await client.order.findUnique({
    where: { id: orderId },
    include: orderInclude,
  });

  if (!order) {
    throw notFound('Pesanan tidak ditemukan.');
  }

  return order;
}

function assertSettings(store: StoreWithConfig) {
  if (!store.settings) {
    throw internalError('Pengaturan toko belum lengkap.');
  }

  return store.settings;
}

type GroupMode = 'enforce' | 'offline' | 'skip';

async function prepareLines(
  tx: Prisma.TransactionClient,
  store: StoreWithConfig,
  channel: OrderChannel,
  lines: CreateOrderLine[],
  stockTracking: boolean,
  /**
   * Aturan grup pilihan (P-010). enforce: online. offline: antrean APK, maksimal tetap ditegakkan, kekurangan minimal
   * diterima dan dilaporkan. skip: tambah jumlah item lama (pilihan lama dipakai ulang) atau kasir tanpa fitur pilihan.
   */
  groupMode: GroupMode,
): Promise<PreparedLine[]> {
  const productIds = unique(lines.map((line) => line.productId));
  const products = await tx.product.findMany({
    where: {
      id: { in: productIds },
      storeId: store.id,
      isActive: true,
    },
    include: productInclude,
  });

  if (products.length !== productIds.length) {
    throw notFound('Beberapa produk tidak ditemukan atau sudah nonaktif.');
  }

  const productMap = new Map(products.map((product) => [product.id, product]));
  const productChannel = ORDER_TO_PRODUCT_CHANNEL[channel];
  const prepared: PreparedLine[] = [];

  for (const line of lines) {
    const product = productMap.get(line.productId);
    if (!product) {
      throw notFound('Produk tidak ditemukan.');
    }

    const isPublished = product.channels.some(
      (publication) => publication.channel === productChannel && publication.isPublished,
    );

    if (!isPublished) {
      throw conflict(`${product.name} tidak dapat dipesan melalui kanal ini.`);
    }

    // Paket tanpa Inventori (BASIC): resep dan stok tidak dipakai, HPP dari cost_price saat konfirmasi.
    if (stockTracking && product.isTracked && product.recipeItems.length === 0) {
      throw conflict(`${product.name} belum memiliki resep yang lengkap.`);
    }

    const availableModifiers = new Map(
      product.productModifiers.map(({ modifier }) => [modifier.id, modifier]),
    );
    const modifiers: PreparedModifier[] = [];
    const selectedIds = unique(line.modifierIds);
    // Produk dengan grup wajib yang tidak bisa dipenuhi ditolak lebih dulu, dengan nama grupnya.
    const checkGroups = groupMode === 'enforce';
    const groupShortfalls: string[] = [];
    const resolved = groupMode === 'skip' ? null : resolveProductModifierGroups([...availableModifiers.values()]);
    if (resolved?.incomplete && !checkGroups) {
      groupShortfalls.push(`${product.name}: pilihan menu belum lengkap (${resolved.incomplete.name}).`);
    } else if (resolved?.incomplete) {
      throw conflict(`${product.name}: pilihan menu belum lengkap (${resolved.incomplete.name}).`, {
        productId: product.id,
        groupId: resolved.incomplete.id,
      });
    }

    for (const modifierId of selectedIds) {
      const modifier = availableModifiers.get(modifierId);
      // Pesan sama untuk id tak dikenal, milik produk/tenant lain, nonaktif, atau grupnya nonaktif (tanpa bocoran keberadaan).
      if (!modifier || (checkGroups ? !isModifierSelectable(modifier) : !modifier.isActive)) {
        throw conflict(`Modifier untuk ${product.name} tidak tersedia.`);
      }

      modifiers.push({
        id: modifier.id,
        name: modifier.name,
        groupName: modifier.group?.name ?? null,
        groupSortOrder: modifier.group?.sortOrder ?? 0,
        sortOrder: modifier.sortOrder,
        price: numberValue(modifier.price),
        effects: modifier.effects.map((effect) => ({
          mode: effect.mode,
          ingredientId: effect.ingredientId,
          quantity: numberValue(effect.quantity),
          ...(effect.replacesIngredientId
            ? { replacesIngredientId: effect.replacesIngredientId }
            : {}),
        })),
      });
    }

    // Urutan tampil yang disalin ke pesanan: grup (urutan, nama), lalu pilihan (urutan, nama); tanpa grup di akhir.
    modifiers.sort(
      (a, b) =>
        Number(a.groupName === null) - Number(b.groupName === null) ||
        a.groupSortOrder - b.groupSortOrder ||
        (a.groupName ?? '').localeCompare(b.groupName ?? '') ||
        a.sortOrder - b.sortOrder ||
        a.name.localeCompare(b.name),
    );

    if (resolved) {
      for (const group of resolved.groups) {
        const count = selectedIds.filter((id) => group.activeIds.has(id)).length;
        const error = modifierGroupRuleError(group, count);
        if (!error) continue;
        // Offline: penjualan sudah terjadi, kekurangan pilihan wajib diterima dan dicatat; kelebihan maksimal tetap ditolak.
        if (!checkGroups && count < group.minSelect) groupShortfalls.push(`${product.name}: ${error}`);
        else throw conflict(error, { productId: product.id, groupId: group.id });
      }
    }

    const recipe = product.recipeItems.map((item) => ({
      ingredientId: item.ingredientId,
      quantity: numberValue(item.quantity),
    }));

    const needs = stockTracking && product.isTracked
      ? computeIngredientNeeds(
          recipe,
          modifiers.flatMap((modifier) => modifier.effects),
        )
      : {};

    const unitPrice =
      numberValue(product.price) + modifiers.reduce((total, modifier) => total + modifier.price, 0);

    prepared.push({
      productId: product.id,
      productName: product.name,
      unitPrice,
      quantity: line.quantity,
      note: line.note,
      lineTotal: unitPrice * line.quantity,
      modifiers,
      needs,
      groupShortfalls,
    });
  }

  return prepared;
}

/** Paket tanpa Inventori: potong QTY jual produk; ditolak bila QTY kosong atau kurang. */
async function takeProductQty(
  tx: Prisma.TransactionClient,
  lines: Array<{ productId: string; productName: string; quantity: number }>,
  allowNegative = false,
): Promise<void> {
  const totals = new Map<string, { name: string; quantity: number }>();
  for (const line of lines) {
    const current = totals.get(line.productId);
    totals.set(line.productId, { name: line.productName, quantity: (current?.quantity ?? 0) + line.quantity });
  }
  for (const [productId, { name, quantity }] of totals) {
    if (allowNegative) {
      // QTY kosong (null) berarti 0, jadi hasilnya minus sebanyak yang terjual.
      const product = await tx.product.findUnique({ where: { id: productId }, select: { stockQty: true } });
      await tx.product.update({ where: { id: productId }, data: { stockQty: (product?.stockQty ?? 0) - quantity } });
      continue;
    }
    const taken = await tx.product.updateMany({
      where: { id: productId, stockQty: { gte: quantity } },
      data: { stockQty: { decrement: quantity } },
    });
    if (taken.count === 0) {
      throw conflict(`Stok ${name} tidak mencukupi.`);
    }
  }
}

/** Kembalikan QTY jual produk; produk tanpa QTY (null) diisi dengan jumlah yang dikembalikan. */
async function returnProductQty(
  tx: Prisma.TransactionClient,
  productId: string,
  quantity: number,
): Promise<void> {
  const product = await tx.product.findUnique({ where: { id: productId }, select: { stockQty: true } });
  if (!product || quantity <= 0) return;
  await tx.product.update({
    where: { id: productId },
    data: { stockQty: (product.stockQty ?? 0) + quantity },
  });
}

async function assertTable(
  tx: Prisma.TransactionClient,
  store: StoreWithConfig,
  tableId: string | null,
  tableSessionId: string | null,
): Promise<void> {
  if (tableId) {
    const table = await tx.table.findFirst({
      where: {
        id: tableId,
        storeId: store.id,
        isActive: true,
      },
      select: { id: true },
    });

    if (!table) {
      throw tableUnavailable('Meja tidak aktif atau tidak ditemukan.');
    }
  }

  if (tableSessionId) {
    const session = await tx.tableSession.findFirst({
      where: {
        id: tableSessionId,
        status: 'OPEN',
        ...(tableId ? { tableId } : {}),
      },
      select: { id: true },
    });

    if (!session) {
      throw tableUnavailable('Sesi meja tidak aktif.');
    }
  }
}

async function checkAndLockStock(
  tx: Prisma.TransactionClient,
  store: StoreWithConfig,
  needs: IngredientNeeds,
  allowShortage = false,
): Promise<void> {
  const ingredientIds = Object.keys(needs).sort();
  if (ingredientIds.length === 0) {
    return;
  }

  await lockIngredients(tx, ingredientIds);

  const ingredients = await tx.ingredient.findMany({
    where: {
      id: { in: ingredientIds },
      storeId: store.id,
      isActive: true,
    },
  });

  if (ingredients.length !== ingredientIds.length) {
    throw conflict('Sebagian bahan tidak ditemukan atau sudah nonaktif.');
  }

  const shortages: string[] = [];

  for (const ingredient of ingredients) {
    const required = needs[ingredient.id] ?? 0;
    const available = numberValue(ingredient.currentStock) - numberValue(ingredient.reservedStock);

    if (available + 1e-9 < required) {
      shortages.push(ingredient.name);
    }
  }

  if (shortages.length > 0 && !allowShortage) {
    throw insufficientStock(shortages, { shortages });
  }
}

export async function confirmOrderTx(
  tx: Prisma.TransactionClient,
  orderId: string,
  actor: { id?: string; name: string },
  at: Date = new Date(),
): Promise<void> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: {
      ingredientLines: {
        include: {
          ingredient: true,
        },
      },
    },
  });

  if (!order) {
    throw notFound('Pesanan tidak ditemukan.');
  }

  if (order.confirmedAt) {
    return;
  }

  if (order.status !== 'PENDING_CONFIRMATION') {
    throw invalidOrderState('Pesanan tidak berada pada status yang dapat dikonfirmasi.');
  }

  let hppAmount = 0;

  for (const line of order.ingredientLines) {
    if (line.status !== 'RESERVED') {
      continue;
    }

    const quantity = numberValue(line.reservedQuantity);
    if (quantity <= 0) {
      continue;
    }

    await tx.ingredient.update({
      where: { id: line.ingredientId },
      data: {
        currentStock: { decrement: quantity },
        reservedStock: { decrement: quantity },
      },
    });

    await tx.stockMovement.create({
      data: {
        tenantId: order.tenantId,
        storeId: order.storeId,
        ingredientId: line.ingredientId,
        orderId: order.id,
        type: 'CONSUMPTION',
        quantity: -quantity,
        isPhysical: true,
        reference: order.orderNo,
        reason: 'Pesanan dikonfirmasi',
        actorStaffId: actor.id ?? null,
        actorName: actor.name,
      },
    });

    await tx.orderIngredient.update({
      where: { id: line.id },
      data: {
        reservedQuantity: 0,
        consumedQuantity: quantity,
        status: 'CONSUMED',
      },
    });

    hppAmount += quantity * numberValue(line.ingredient.costPerBaseUnit);
  }

  // HPP manual (K3): item tanpa resep terpakai memakai qty x cost_price saat ini, disimpan sebagai snapshot.
  // Item dilacak resep hanya bila pesanan memesan bahan (paket dengan Inventori); produk tanpa HPP = 0.
  const recipeUsed = order.ingredientLines.length > 0;
  const items = await tx.orderItem.findMany({
    where: { orderId: order.id },
    select: { quantity: true, product: { select: { isTracked: true, costPrice: true } } },
  });
  for (const item of items) {
    if (item.product && !(recipeUsed && item.product.isTracked)) {
      hppAmount += item.quantity * (item.product.costPrice ?? 0);
    }
  }

  await tx.order.update({
    where: { id: order.id },
    data: {
      status: 'CONFIRMED',
      confirmedAt: at,
      hppAmount,
    },
  });

  await tx.orderStatusHistory.create({
    data: {
      tenantId: order.tenantId,
      orderId: order.id,
      fromStatus: order.status,
      toStatus: 'CONFIRMED',
      actorStaffId: actor.id ?? null,
      actorName: actor.name,
      note: 'Stok dikonsumsi satu kali',
    },
  });
}

/** Persen layanan yang berlaku untuk pesanan: ubahan kasir ('RATE') atau default toko. */
function orderServiceRate(order: { serviceFeeType: string | null; serviceFeeValue: Prisma.Decimal | null }, storeRate: Prisma.Decimal): number {
  return order.serviceFeeType === 'RATE' ? numberValue(order.serviceFeeValue) : numberValue(storeRate);
}

/** Service fee online food yang tersimpan di pesanan (null = pakai service toko). */
function orderServiceFee(order: { serviceFeeType: string | null; serviceFeeValue: Prisma.Decimal | null }): ServiceFee | null {
  return order.serviceFeeType === 'AMOUNT' || order.serviceFeeType === 'PERCENT'
    ? { type: order.serviceFeeType, value: numberValue(order.serviceFeeValue) }
    : null;
}

export async function createOrder(params: CreateOrderParams): Promise<CreateOrderResult> {
  const settings = assertSettings(params.store);
  const offline = params.channel === 'POS' ? params.offline : undefined;
  const at = offline?.at ?? new Date();
  if (!offline) assertOutletOpen(params.store);
  const isCompliment = params.paymentMethod === 'COMPLIMENT';
  if (isCompliment) {
    const methods = settings.paymentMethods as Record<string, unknown> | null;
    if (params.channel !== 'POS' || methods?.COMPLIMENT !== true) {
      throw badRequest('Metode komplimen tidak aktif di toko ini.');
    }
  }
  // Komplimen: omzet nol lewat diskon penuh; stok dan HPP tetap tercatat seperti penjualan biasa.
  const discountPercent = isCompliment ? 100 : params.discountPercent;
  // Online food: service toko diganti fee yang diisi kasir (kosong = Rp0); gugur pada komplimen.
  const serviceFee: ServiceFee | null =
    params.type === 'ONLINE' && !isCompliment ? (params.serviceFee ?? { type: 'AMOUNT', value: 0 }) : null;
  const serviceRateOverride = params.type !== 'ONLINE' && !isCompliment ? (params.serviceRate ?? null) : null;
  if (serviceRateOverride !== null && (!(serviceRateOverride >= 0 && serviceRateOverride <= 100) || params.channel !== 'POS')) {
    throw badRequest('Persen layanan harus 0 sampai 100 dan hanya untuk pesanan kasir');
  }
  // Ongkir titipan kurir: dijaga lagi di sini karena createOrder juga dipanggil dari rute publik.
  const shippingAmount = params.shippingAmount ?? 0;
  if (!Number.isSafeInteger(shippingAmount) || shippingAmount < 0) {
    throw badRequest('Ongkir harus Rupiah bulat');
  }
  if (shippingAmount > 0 && (params.type !== 'DELIVERY' || params.channel !== 'POS')) {
    throw badRequest('Ongkir hanya untuk pesanan Delivery di kasir');
  }
  if (shippingAmount > 0 && isCompliment) {
    throw badRequest('Komplimen tidak memakai ongkir');
  }
  const entitlements = await getEntitlements(params.store.tenantId);
  const stockTracking = entitlements.features.inv;
  if (params.lines.some((line) => line.modifierIds.length > 0)) {
    assertFeature(entitlements, 'mod');
  }

  return withSerializableRetry(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
      include: orderInclude,
    });

    if (existing) {
      return { order: existing, duplicate: true };
    }

    await assertTable(tx, params.store, params.tableId, params.tableSessionId);

    // Satu open order per meja dari kasir: item baru harus masuk ke pesanan yang sama, bukan nomor baru.
    const tableLabel = params.channel === 'POS' && params.type === 'DINE_IN' && !params.tableId ? (params.tableLabel?.trim() || null) : null;
    if (params.channel === 'POS' && params.type === 'DINE_IN' && (params.tableId || tableLabel) && !offline) {
      const open = await tx.order.findFirst({
        where: {
          storeId: params.store.id,
          ...(params.tableId ? { tableId: params.tableId } : { tableLabel }),
          type: 'DINE_IN',
          paymentStatus: 'UNPAID',
          status: { not: 'CANCELLED' },
        },
        select: { orderNo: true },
      });
      if (open) {
        throw conflict(`Meja ini masih punya open order #${open.orderNo}; tambahkan item ke pesanan itu.`, {
          orderNo: open.orderNo,
        });
      }
    }

    const prepared = await prepareLines(
      tx,
      params.store,
      params.channel,
      params.lines,
      stockTracking,
      // Kasir tanpa fitur modifier (atau tanpa inv: katalog staf tidak mengirim pilihan) tidak bisa memilih, jadi grup tidak ditegakkan.
      !(entitlements.features.mod && entitlements.features.inv) ? 'skip' : offline ? 'offline' : 'enforce',
    );
    if (!stockTracking) {
      await takeProductQty(tx, prepared, Boolean(offline));
    }

    let totalNeeds: IngredientNeeds = {};
    for (const line of prepared) {
      totalNeeds = mergeNeeds(totalNeeds, multiplyNeeds(line.needs, line.quantity));
    }

    await checkAndLockStock(tx, params.store, totalNeeds, Boolean(offline));

    const sequence = await tx.orderSequence.upsert({
      where: {
        storeId_channel: {
          storeId: params.store.id,
          channel: params.channel,
        },
      },
      update: {
        lastNumber: { increment: 1 },
      },
      create: {
        tenantId: params.store.tenantId,
        storeId: params.store.id,
        channel: params.channel,
        lastNumber: SEQUENCE_START[params.channel],
      },
    });

    const orderNo = formatOrderNumber(params.channel, sequence.lastNumber);
    const subtotal = prepared.reduce((total, line) => total + line.lineTotal, 0);
    const totals = computeOrderTotals({
      subtotal,
      discountPercent,
      serviceRate: serviceRateOverride ?? numberValue(settings.serviceRate),
      taxRate: numberValue(settings.taxRate),
      rounding: settings.rounding,
      serviceFee,
      shippingAmount,
    });

    const paymentStatus: PaymentStatus =
      params.paymentStatus ?? (params.paymentMethod === 'UNPAID' ? 'UNPAID' : 'PAID');
    const paymentMethod = params.paymentMethod === 'UNPAID' ? null : params.paymentMethod;

    const order = await tx.order.create({
      data: {
        tenantId: params.store.tenantId,
        storeId: params.store.id,
        orderNo,
        idempotencyKey: params.idempotencyKey,
        createdAt: at,
        channel: params.channel,
        type: params.type,
        tableId: params.tableId,
        tableLabel,
        tableSessionId: params.tableSessionId,
        onlinePlatform: params.type === 'ONLINE' ? (params.onlinePlatform ?? null) : null,
        customerName: params.customer?.name ?? null,
        customerPhone: params.customer?.phone ?? null,
        note: params.note,
        subtotal: totals.subtotal,
        discountPercent,
        discountAmount: totals.discountAmount,
        serviceAmount: totals.serviceAmount,
        serviceFeeType: serviceFee?.type ?? (serviceRateOverride !== null ? 'RATE' : null),
        serviceFeeValue: serviceFee?.value ?? serviceRateOverride,
        taxAmount: totals.taxAmount,
        roundingAmount: totals.roundingAmount,
        shippingAmount,
        hppAmount: 0,
        total: totals.total,
        status: 'PENDING_CONFIRMATION',
        paymentStatus,
        paymentMethod,
        items: {
          create: prepared.map((line) => ({
            tenantId: params.store.tenantId,
            productId: line.productId,
            nameSnapshot: line.productName,
            unitPrice: line.unitPrice,
            quantity: line.quantity,
            note: line.note,
            lineTotal: line.lineTotal,
            ...(line.modifiers.length > 0
              ? {
                  modifiers: {
                    create: line.modifiers.map((modifier, index) => ({
                      tenantId: params.store.tenantId,
                      modifierId: modifier.id,
                      nameSnapshot: modifier.name,
                      groupNameSnapshot: modifier.groupName,
                      sortOrder: index,
                      price: modifier.price,
                    })),
                  },
                }
              : {}),
          })),
        },
        ingredientLines: {
          create: Object.entries(totalNeeds).map(([ingredientId, quantity]) => ({
            tenantId: params.store.tenantId,
            ingredientId,
            reservedQuantity: quantity,
            consumedQuantity: 0,
            status: 'RESERVED',
          })),
        },
        statusHistory: {
          create: {
            tenantId: params.store.tenantId,
            fromStatus: null,
            toStatus: 'PENDING_CONFIRMATION',
            actorStaffId: params.actor.id ?? null,
            actorName: params.actor.name,
            note: isCompliment ? `Pesanan dibuat sebagai komplimen: ${params.complimentReason ?? ''}` : 'Pesanan dibuat',
          },
        },
        ...(paymentStatus === 'PAID' && paymentMethod
          ? {
              payments: {
                create: {
                  tenantId: params.store.tenantId,
                  method: paymentMethod,
                  amount: totals.total,
                  status: 'PAID' as const,
                  paidAt: at,
                },
              },
            }
          : {}),
      },
      include: orderInclude,
    });

    for (const [ingredientId, quantity] of Object.entries(totalNeeds)) {
      if (quantity <= 0) {
        continue;
      }

      await tx.ingredient.update({
        where: { id: ingredientId },
        data: {
          reservedStock: { increment: quantity },
        },
      });

      await tx.stockMovement.create({
        data: {
          tenantId: params.store.tenantId,
          storeId: params.store.id,
          ingredientId,
          orderId: order.id,
          type: 'RESERVE',
          quantity,
          isPhysical: false,
          reference: orderNo,
          reason: 'Reservasi pesanan',
          actorStaffId: params.actor.id ?? null,
          actorName: params.actor.name,
        },
      });
    }

    const shouldAutoConfirm =
      params.channel === 'POS' || (settings.autoConfirmQr && paymentStatus !== 'PENDING');

    if (shouldAutoConfirm) {
      await confirmOrderTx(tx, order.id, params.actor, at);
    }

    const finalOrder = await loadOrderById(tx, order.id);

    const groupShortfalls = prepared.flatMap((line) => line.groupShortfalls);
    return { order: finalOrder, duplicate: false, ...(groupShortfalls.length ? { groupShortfalls } : {}) };
  });
}

export async function confirmOrder(
  orderId: string,
  actor: { id?: string; name: string },
): Promise<OrderWithRelations> {
  return withSerializableRetry(async (tx) => {
    await confirmOrderTx(tx, orderId, actor);
    return loadOrderById(tx, orderId);
  });
}

export async function updateOrderStatus(
  orderId: string,
  target: OrderWithRelations['status'],
  actor: { id?: string; name: string },
  note: string,
): Promise<OrderWithRelations> {
  return withSerializableRetry(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: orderInclude,
    });

    if (!order) {
      throw notFound('Pesanan tidak ditemukan.');
    }

    if (target === 'CANCELLED') {
      throw invalidOrderState('Gunakan endpoint pembatalan pesanan.');
    }

    if (target === 'CONFIRMED') {
      await confirmOrderTx(tx, order.id, actor);
      return loadOrderById(tx, order.id);
    }

    if (order.status === target) {
      return loadOrderById(tx, order.id);
    }

    if (!canTransitionOrderStatus(order.status, target)) {
      throw invalidOrderState(
        `Status ${ORDER_STATUS_LABELS[order.status]} tidak dapat diubah menjadi ${ORDER_STATUS_LABELS[target]}.`,
      );
    }

    await tx.order.update({
      where: { id: order.id },
      data: { status: target },
    });

    await tx.orderStatusHistory.create({
      data: {
        tenantId: order.tenantId,
        orderId: order.id,
        fromStatus: order.status,
        toStatus: target,
        actorStaffId: actor.id ?? null,
        actorName: actor.name,
        note,
      },
    });

    return loadOrderById(tx, order.id);
  });
}

/** Refund penuh sebesar total pesanan (total sudah dikurangi refund sebagian dari ubah item). */
async function recordFullRefund(
  tx: Prisma.TransactionClient,
  order: { id: string; tenantId: string; orderNo: string; total: Prisma.Decimal; paymentMethod: PaymentMethod | null },
  reason: string,
): Promise<number> {
  const amount = numberValue(order.total);
  await tx.payment.create({
    data: {
      tenantId: order.tenantId,
      orderId: order.id,
      method: order.paymentMethod ?? 'CASH',
      amount,
      status: 'REFUNDED',
      reference: `Refund ${order.orderNo}: ${reason}`,
      paidAt: new Date(),
    },
  });
  await tx.order.update({ where: { id: order.id }, data: { paymentStatus: 'REFUNDED' } });
  return amount;
}

export async function cancelOrder(
  orderId: string,
  input: { reason: string; returnStock: boolean },
  actor: { id?: string; name: string },
): Promise<OrderWithRelations> {
  return withSerializableRetry(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        ingredientLines: true,
        items: { select: { productId: true, quantity: true } },
      },
    });

    if (!order) {
      throw notFound('Pesanan tidak ditemukan.');
    }

    if (order.status === 'CANCELLED') {
      return loadOrderById(tx, order.id);
    }

    if (order.status === 'COMPLETED') {
      throw invalidOrderState('Pesanan yang sudah selesai tidak dapat dibatalkan.');
    }

    // shortcut: paket dibaca saat batal, bukan saat pesanan dibuat; pesanan lintas ganti paket bisa salah kembali QTY.
    if ((!order.confirmedAt || input.returnStock) && !(await getEntitlements(order.tenantId)).features.inv) {
      for (const item of order.items) {
        if (item.productId) {
          await returnProductQty(tx, item.productId, item.quantity);
        }
      }
    }

    if (!order.confirmedAt) {
      for (const line of order.ingredientLines) {
        if (line.status !== 'RESERVED') {
          continue;
        }

        const quantity = numberValue(line.reservedQuantity);
        if (quantity <= 0) {
          continue;
        }

        await tx.ingredient.update({
          where: { id: line.ingredientId },
          data: {
            reservedStock: { decrement: quantity },
          },
        });

        await tx.stockMovement.create({
          data: {
            tenantId: order.tenantId,
            storeId: order.storeId,
            ingredientId: line.ingredientId,
            orderId: order.id,
            type: 'RELEASE',
            quantity,
            isPhysical: false,
            reference: order.orderNo,
            reason: input.reason,
            actorStaffId: actor.id ?? null,
            actorName: actor.name,
          },
        });

        await tx.orderIngredient.update({
          where: { id: line.id },
          data: {
            reservedQuantity: 0,
            status: 'RELEASED',
          },
        });
      }
    } else if (input.returnStock) {
      for (const line of order.ingredientLines) {
        const quantity = numberValue(line.consumedQuantity);
        if (quantity <= 0) {
          continue;
        }

        await tx.ingredient.update({
          where: { id: line.ingredientId },
          data: {
            currentStock: { increment: quantity },
          },
        });

        await tx.stockMovement.create({
          data: {
            tenantId: order.tenantId,
            storeId: order.storeId,
            ingredientId: line.ingredientId,
            orderId: order.id,
            type: 'REVERSAL',
            quantity,
            isPhysical: true,
            reference: order.orderNo,
            reason: 'Batal, bahan belum terpakai',
            actorStaffId: actor.id ?? null,
            actorName: actor.name,
          },
        });
      }
    }

    // Pesanan lunas yang dibatalkan otomatis direfund penuh agar kas dan penjualan tetap cocok; komplimen (Rp0) dilewati.
    const refunded =
      order.paymentStatus === 'PAID' && numberValue(order.total) > 0
        ? await recordFullRefund(tx, order, `Batal: ${input.reason}`)
        : 0;

    const now = new Date();

    await tx.order.update({
      where: { id: order.id },
      data: {
        status: 'CANCELLED',
        cancelledAt: now,
        cancelReason: input.reason,
        ...(refunded ? {} : { paymentStatus: order.paymentStatus === 'PENDING' ? 'FAILED' : order.paymentStatus }),
      },
    });

    await tx.orderStatusHistory.create({
      data: {
        tenantId: order.tenantId,
        orderId: order.id,
        fromStatus: order.status,
        toStatus: 'CANCELLED',
        actorStaffId: actor.id ?? null,
        actorName: actor.name,
        note: refunded ? `${input.reason} · refund ${formatIDR(refunded)}` : input.reason,
      },
    });

    return loadOrderById(tx, order.id);
  });
}

export async function recordPayment(
  orderId: string,
  input: { method: Exclude<PaymentMethod, 'UNPAID'>; amount?: number; reference?: string },
  actor: { id?: string; name: string },
): Promise<OrderWithRelations> {
  return withSerializableRetry(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: orderInclude,
    });

    if (!order) {
      throw notFound('Pesanan tidak ditemukan.');
    }

    if (order.status === 'CANCELLED') {
      throw invalidOrderState('Pesanan yang dibatalkan tidak dapat dibayar.');
    }

    if (order.paymentStatus === 'PAID') {
      throw conflict('Pesanan sudah lunas.');
    }

    // Bayar ulang setelah refund penuh membuat ongkir terhitung diterima dua kali.
    if (order.paymentStatus === 'REFUNDED') {
      throw invalidOrderState('Pesanan yang sudah di-refund tidak dapat dibayar lagi.');
    }

    const amount = numberValue(order.total);
    // Pesanan ditandai lunas; jumlah lain membuat penjualan, kas, dan titipan ongkir tidak cocok.
    if (input.amount !== undefined && input.amount !== amount) {
      throw badRequest('Jumlah pembayaran harus sama dengan total pesanan.');
    }

    await tx.payment.create({
      data: {
        tenantId: order.tenantId,
        orderId: order.id,
        method: input.method,
        amount,
        status: 'PAID',
        reference: input.reference ?? null,
        paidAt: new Date(),
      },
    });

    await tx.orderStatusHistory.create({
      data: {
        tenantId: order.tenantId,
        orderId: order.id,
        fromStatus: order.status,
        toStatus: order.status,
        actorStaffId: actor.id ?? null,
        actorName: actor.name,
        note: 'Pembayaran diterima',
      },
    });

    await tx.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: 'PAID',
        paymentMethod: input.method,
      },
    });

    if (order.status === 'PENDING_CONFIRMATION') {
      await confirmOrderTx(tx, order.id, actor);
    }

    return loadOrderById(tx, order.id);
  });
}

export async function refundOrder(
  orderId: string,
  reason: string,
  actor: { id?: string; name: string },
): Promise<OrderWithRelations> {
  return withSerializableRetry(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: orderInclude,
    });

    if (!order) {
      throw notFound('Pesanan tidak ditemukan.');
    }

    if (order.paymentStatus !== 'PAID') {
      throw invalidOrderState('Hanya pesanan yang sudah lunas yang dapat direfund.');
    }

    await recordFullRefund(tx, order, reason);

    await tx.orderStatusHistory.create({
      data: {
        tenantId: order.tenantId,
        orderId: order.id,
        fromStatus: order.status,
        toStatus: order.status,
        actorStaffId: actor.id ?? null,
        actorName: actor.name,
        note: `Refund: ${reason}`,
      },
    });

    return loadOrderById(tx, order.id);
  });
}

export async function getOrderByNo(orderNo: string): Promise<OrderWithRelations> {
  // Nomor pesanan unik per outlet.
  const store = await getStoreContext();
  const order = await prisma.order.findUnique({
    where: { storeId_orderNo: { storeId: store.id, orderNo } },
    include: orderInclude,
  });

  if (!order) {
    throw notFound('Pesanan tidak ditemukan.');
  }

  return order;
}

export async function getOrderById(orderId: string): Promise<OrderWithRelations> {
  return loadOrderById(prisma, orderId);
}

/**
 * Tambah item ke pesanan dine-in yang belum dibayar (open order / bayar nanti), termasuk yang sudah diantar (Selesai).
 * Pesanan yang sudah dikonfirmasi langsung mengonsumsi stok dan menambah HPP; yang belum, mereservasi seperti pesanan baru.
 * Total dihitung ulang dari subtotal baru dengan diskon pesanan dan tarif toko saat ini.
 */
type StockOrder = { id: string; tenantId: string; storeId: string; orderNo: string; confirmedAt: Date | null };

// Pakai stok untuk item baru: pesanan terkonfirmasi langsung memotong stok, yang belum hanya mereservasi.
// Mengembalikan HPP bahan yang terpakai (0 bila belum dikonfirmasi).
async function takeOrderStock(
  tx: Prisma.TransactionClient,
  order: StockOrder,
  needs: IngredientNeeds,
  reason: string,
  actor: { id?: string; name: string },
): Promise<number> {
  const confirmed = Boolean(order.confirmedAt);
  let hpp = 0;

  for (const [ingredientId, quantity] of Object.entries(needs)) {
    if (quantity <= 0) {
      continue;
    }

    const ingredient = await tx.ingredient.update({
      where: { id: ingredientId },
      data: confirmed
        ? { currentStock: { decrement: quantity } }
        : { reservedStock: { increment: quantity } },
    });

    await tx.stockMovement.create({
      data: {
        tenantId: order.tenantId,
        storeId: order.storeId,
        ingredientId,
        orderId: order.id,
        type: confirmed ? 'CONSUMPTION' : 'RESERVE',
        quantity: confirmed ? -quantity : quantity,
        isPhysical: confirmed,
        reference: order.orderNo,
        reason,
        actorStaffId: actor.id ?? null,
        actorName: actor.name,
      },
    });

    await tx.orderIngredient.upsert({
      where: { orderId_ingredientId: { orderId: order.id, ingredientId } },
      update: confirmed
        ? { consumedQuantity: { increment: quantity } }
        : { reservedQuantity: { increment: quantity } },
      create: {
        tenantId: order.tenantId,
        orderId: order.id,
        ingredientId,
        reservedQuantity: confirmed ? 0 : quantity,
        consumedQuantity: confirmed ? quantity : 0,
        status: confirmed ? 'CONSUMED' : 'RESERVED',
      },
    });

    if (confirmed) {
      hpp += quantity * numberValue(ingredient.costPerBaseUnit);
    }
  }

  return hpp;
}

export async function addOrderItems(params: {
  store: StoreWithConfig;
  orderId: string;
  lines: CreateOrderLine[];
  actor: { id?: string; name: string };
}): Promise<OrderWithRelations> {
  const settings = assertSettings(params.store);
  assertOutletOpen(params.store);
  const entitlements = await getEntitlements(params.store.tenantId);
  const stockTracking = entitlements.features.inv;
  if (params.lines.some((line) => line.modifierIds.length > 0)) {
    assertFeature(entitlements, 'mod');
  }

  return withSerializableRetry(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: params.orderId } });
    if (!order) {
      throw notFound('Pesanan tidak ditemukan.');
    }
    if (order.type !== 'DINE_IN') {
      throw invalidOrderState('Tambah pesanan hanya untuk pesanan dine-in.');
    }
    if (order.status === 'CANCELLED') {
      throw invalidOrderState('Pesanan sudah dibatalkan.');
    }
    if (order.paymentStatus !== 'UNPAID') {
      throw invalidOrderState('Pesanan yang sudah dibayar tidak dapat ditambah.');
    }

    // Item tambahan dipesan lewat kasir, jadi publikasi produk dicek untuk kanal POS.
    const prepared = await prepareLines(tx, params.store, 'POS', params.lines, stockTracking, entitlements.features.mod && entitlements.features.inv ? 'enforce' : 'skip');
    if (!stockTracking) {
      await takeProductQty(tx, prepared);
    }

    let needs: IngredientNeeds = {};
    for (const line of prepared) {
      needs = mergeNeeds(needs, multiplyNeeds(line.needs, line.quantity));
    }
    await checkAndLockStock(tx, params.store, needs);

    const confirmed = Boolean(order.confirmedAt);
    let addedHpp = await takeOrderStock(tx, order, needs, 'Tambahan pesanan', params.actor);

    const productCosts = new Map(
      (
        await tx.product.findMany({
          where: { id: { in: unique(prepared.map((line) => line.productId)) } },
          select: { id: true, isTracked: true, costPrice: true },
        })
      ).map((product) => [product.id, product]),
    );

    for (const line of prepared) {
      await tx.orderItem.create({
        data: {
          tenantId: order.tenantId,
          orderId: order.id,
          productId: line.productId,
          nameSnapshot: line.productName,
          unitPrice: line.unitPrice,
          quantity: line.quantity,
          note: line.note,
          lineTotal: line.lineTotal,
          ...(line.modifiers.length > 0
            ? {
                modifiers: {
                  create: line.modifiers.map((modifier, index) => ({
                    tenantId: order.tenantId,
                    modifierId: modifier.id,
                    nameSnapshot: modifier.name,
                    groupNameSnapshot: modifier.groupName,
                    sortOrder: index,
                    price: modifier.price,
                  })),
                },
              }
            : {}),
        },
      });

      // Sama dengan konfirmasi: HPP manual untuk item yang tidak memakai resep.
      const product = productCosts.get(line.productId);
      const recipeUsed = Object.keys(line.needs).length > 0;
      if (confirmed && product && !(recipeUsed && product.isTracked)) {
        addedHpp += line.quantity * (product.costPrice ?? 0);
      }
    }

    const totals = computeOrderTotals({
      subtotal: numberValue(order.subtotal) + prepared.reduce((total, line) => total + line.lineTotal, 0),
      discountPercent: numberValue(order.discountPercent),
      serviceRate: orderServiceRate(order, settings.serviceRate),
      taxRate: numberValue(settings.taxRate),
      rounding: settings.rounding,
      serviceFee: orderServiceFee(order),
      shippingAmount: numberValue(order.shippingAmount),
    });

    // Pesanan yang sudah siap/diantar dibuka lagi sebagai pesanan baru di dapur untuk item tambahan.
    const nextStatus =
      order.status === 'READY' || order.status === 'COMPLETED' ? 'CONFIRMED' : order.status;

    await tx.order.update({
      where: { id: order.id },
      data: {
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        serviceAmount: totals.serviceAmount,
        taxAmount: totals.taxAmount,
        roundingAmount: totals.roundingAmount,
        total: totals.total,
        status: nextStatus,
        ...(confirmed ? { hppAmount: { increment: addedHpp } } : {}),
      },
    });

    await tx.orderStatusHistory.create({
      data: {
        tenantId: order.tenantId,
        orderId: order.id,
        fromStatus: order.status,
        toStatus: nextStatus,
        actorStaffId: params.actor.id ?? null,
        actorName: params.actor.name,
        note: `Tambahan: ${prepared.map((line) => `${line.quantity}× ${line.productName}`).join(', ')}`.slice(0, 200),
      },
    });

    return loadOrderById(tx, order.id);
  });
}

export interface UpdateOrderItemResult {
  order: OrderWithRelations;
  refundAmount: number;
}

// Ubah jumlah/catatan item, atau hapus item (quantity 0). Stok item yang dikurangi selalu dikembalikan.
// Pesanan lunas hanya boleh dikurangi; selisih total dicatat sebagai refund sebagian ke metode bayar asal.
export async function updateOrderItem(params: {
  store: StoreWithConfig;
  orderId: string;
  itemId: string;
  quantity: number;
  note: string;
  reason: string;
  canRefund: boolean;
  actor: { id?: string; name: string };
}): Promise<UpdateOrderItemResult> {
  const settings = assertSettings(params.store);
  const entitlements = await getEntitlements(params.store.tenantId);
  const stockTracking = entitlements.features.inv;

  return withSerializableRetry(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: params.orderId },
      include: { items: { include: { modifiers: true } }, ingredientLines: true },
    });
    if (!order) {
      throw notFound('Pesanan tidak ditemukan.');
    }
    if (order.status === 'CANCELLED') {
      throw invalidOrderState('Pesanan sudah dibatalkan.');
    }
    if (order.paymentStatus !== 'UNPAID' && order.paymentStatus !== 'PAID') {
      throw invalidOrderState('Item pesanan ini tidak dapat diubah.');
    }
    const paid = order.paymentStatus === 'PAID';

    const item = order.items.find((candidate) => candidate.id === params.itemId);
    if (!item) {
      throw notFound('Item pesanan tidak ditemukan.');
    }
    if (params.quantity === 0 && order.items.length === 1) {
      throw invalidOrderState(
        paid
          ? 'Item terakhir tidak dapat dihapus. Gunakan refund pesanan.'
          : 'Item terakhir tidak dapat dihapus. Batalkan pesanan.',
      );
    }

    const delta = params.quantity - item.quantity;
    if (paid && delta > 0) {
      throw invalidOrderState('Pesanan yang sudah dibayar hanya dapat dikurangi.');
    }
    if (delta === 0 && params.note === item.note) {
      throw badRequest('Tidak ada perubahan.');
    }

    const confirmed = Boolean(order.confirmedAt);
    const modifierIds = item.modifiers.flatMap((modifier) => (modifier.modifierId ? [modifier.modifierId] : []));
    let hppChange = 0;

    if (delta > 0) {
      assertOutletOpen(params.store);
      if (!item.productId) {
        throw conflict('Produk item ini sudah dihapus, jumlahnya tidak dapat ditambah.');
      }
      const [line] = await prepareLines(
        tx,
        params.store,
        'POS',
        [{ productId: item.productId, quantity: delta, modifierIds, note: item.note }],
        stockTracking,
        'skip',
      );
      if (!line) {
        throw notFound('Produk tidak ditemukan.');
      }
      if (!stockTracking) {
        await takeProductQty(tx, [line]);
      }
      const needs = multiplyNeeds(line.needs, delta);
      await checkAndLockStock(tx, params.store, needs);
      hppChange += await takeOrderStock(tx, order, needs, `Ubah item: ${params.reason}`, params.actor);
      const product = await tx.product.findUnique({
        where: { id: item.productId },
        select: { isTracked: true, costPrice: true },
      });
      if (confirmed && product && !(Object.keys(line.needs).length > 0 && product.isTracked)) {
        hppChange += delta * (product.costPrice ?? 0);
      }
    }

    if (delta < 0) {
      const returned = -delta;
      if (!stockTracking && item.productId) {
        await returnProductQty(tx, item.productId, returned);
      }
      const product = item.productId
        ? await tx.product.findUnique({ where: { id: item.productId }, include: productInclude })
        : null;
      let unitNeeds: IngredientNeeds = {};
      if (product && stockTracking && product.isTracked) {
        const effects = product.productModifiers
          .filter(({ modifier }) => modifierIds.includes(modifier.id))
          .flatMap(({ modifier }) =>
            modifier.effects.map((effect) => ({
              mode: effect.mode,
              ingredientId: effect.ingredientId,
              quantity: numberValue(effect.quantity),
              ...(effect.replacesIngredientId ? { replacesIngredientId: effect.replacesIngredientId } : {}),
            })),
          );
        unitNeeds = computeIngredientNeeds(
          product.recipeItems.map((recipe) => ({
            ingredientId: recipe.ingredientId,
            quantity: numberValue(recipe.quantity),
          })),
          effects,
        );
      }

      // shortcut: memakai resep produk saat ini, dibatasi jumlah yang benar-benar dicatat di pesanan.
      for (const [ingredientId, perUnit] of Object.entries(multiplyNeeds(unitNeeds, returned))) {
        const line = order.ingredientLines.find((candidate) => candidate.ingredientId === ingredientId);
        if (!line) {
          continue;
        }
        const held = numberValue(confirmed ? line.consumedQuantity : line.reservedQuantity);
        const quantity = Math.min(perUnit, held);
        if (quantity <= 0) {
          continue;
        }

        const ingredient = await tx.ingredient.update({
          where: { id: ingredientId },
          data: confirmed
            ? { currentStock: { increment: quantity } }
            : { reservedStock: { decrement: quantity } },
        });
        await tx.stockMovement.create({
          data: {
            tenantId: order.tenantId,
            storeId: order.storeId,
            ingredientId,
            orderId: order.id,
            type: confirmed ? 'REVERSAL' : 'RELEASE',
            quantity,
            isPhysical: confirmed,
            reference: order.orderNo,
            reason: `${params.quantity === 0 ? 'Hapus' : 'Kurangi'} item: ${params.reason}`.slice(0, 200),
            actorStaffId: params.actor.id ?? null,
            actorName: params.actor.name,
          },
        });
        await tx.orderIngredient.update({
          where: { id: line.id },
          data: confirmed
            ? { consumedQuantity: { decrement: quantity } }
            : { reservedQuantity: { decrement: quantity } },
        });
        if (confirmed) {
          hppChange -= quantity * numberValue(ingredient.costPerBaseUnit);
        }
      }

      const recipeUsed = Object.keys(unitNeeds).length > 0;
      if (confirmed && product && !(recipeUsed && product.isTracked)) {
        hppChange -= returned * (product.costPrice ?? 0);
      }
    }

    const unitPrice = numberValue(item.unitPrice);
    if (params.quantity === 0) {
      await tx.orderItem.delete({ where: { id: item.id } });
    } else {
      await tx.orderItem.update({
        where: { id: item.id },
        data: { quantity: params.quantity, note: params.note, lineTotal: unitPrice * params.quantity },
      });
    }

    const totals = computeOrderTotals({
      subtotal: numberValue(order.subtotal) + delta * unitPrice,
      discountPercent: numberValue(order.discountPercent),
      serviceRate: orderServiceRate(order, settings.serviceRate),
      taxRate: numberValue(settings.taxRate),
      rounding: settings.rounding,
      serviceFee: orderServiceFee(order),
      shippingAmount: numberValue(order.shippingAmount),
    });
    const refundAmount = paid ? Math.max(0, numberValue(order.total) - totals.total) : 0;
    if (refundAmount > 0 && !params.canRefund) {
      throw forbidden('Mengurangi item pesanan lunas butuh izin refund.');
    }

    // Sama dengan tambah pesanan: item yang bertambah dibuka lagi di dapur.
    const nextStatus =
      delta > 0 && (order.status === 'READY' || order.status === 'COMPLETED') ? 'CONFIRMED' : order.status;

    await tx.order.update({
      where: { id: order.id },
      data: {
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        serviceAmount: totals.serviceAmount,
        taxAmount: totals.taxAmount,
        roundingAmount: totals.roundingAmount,
        total: totals.total,
        status: nextStatus,
        hppAmount: Math.max(0, numberValue(order.hppAmount) + hppChange),
      },
    });

    if (refundAmount > 0) {
      await tx.payment.create({
        data: {
          tenantId: order.tenantId,
          orderId: order.id,
          method: order.paymentMethod ?? 'CASH',
          amount: refundAmount,
          status: 'REFUNDED',
          reference: `Refund sebagian ${order.orderNo}: ${params.reason}`.slice(0, 120),
          paidAt: new Date(),
        },
      });
    }

    const change =
      params.quantity === 0
        ? `Hapus item ${item.quantity}× ${item.nameSnapshot}`
        : delta === 0
          ? `Ubah catatan ${item.nameSnapshot}`
          : `Ubah item ${item.nameSnapshot} ${item.quantity}× → ${params.quantity}×`;
    await tx.orderStatusHistory.create({
      data: {
        tenantId: order.tenantId,
        orderId: order.id,
        fromStatus: order.status,
        toStatus: nextStatus,
        actorStaffId: params.actor.id ?? null,
        actorName: params.actor.name,
        note: `${change}: ${params.reason}`.slice(0, 200),
      },
    });

    return { order: await loadOrderById(tx, order.id), refundAmount };
  });
}
