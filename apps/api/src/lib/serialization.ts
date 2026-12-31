import type { Prisma, Staff } from '@pos/db';
import {
  INGREDIENT_STATUS_LABELS,
  NEXT_ORDER_STATUS_LABELS,
  ORDER_CHANNEL_LABELS,
  ORDER_STATUS_LABELS,
  ONLINE_PLATFORM_LABELS,
  ORDER_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  STAFF_PERMISSIONS,
  STAFF_ROLE_LABELS,
  TABLE_AREA_LABELS,
  canCancelOrderStatus,
  ingredientStatus,
  nextOrderStatus,
} from '@pos/shared';

import { internalError } from './errors';
import type {
  IngredientWithUnits,
  OrderWithRelations,
  StoreWithConfig,
  TableWithRelations,
} from './query-types';
import { buildTableUrl } from './qr';
import { getOperatingStatus } from './store';

type DecimalLike = Prisma.Decimal | number | string | null | undefined;

// Pesanan online food tampil dengan nama platformnya (GoFood, GrabFood, ShopeeFood) di mana pun tipe ditampilkan.
function orderTypeLabel(order: Pick<Prisma.OrderGetPayload<object>, 'type' | 'onlinePlatform'>): string {
  return order.type === 'ONLINE' && order.onlinePlatform
    ? ONLINE_PLATFORM_LABELS[order.onlinePlatform]
    : ORDER_TYPE_LABELS[order.type];
}

export function numberValue(value: DecimalLike): number {
  if (value === null || value === undefined) {
    return 0;
  }

  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function nullableNumber(value: DecimalLike): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  return numberValue(value);
}

export function isoDate(value: Date): string {
  return value.toISOString();
}

export function nullableIsoDate(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function paymentMethodsValue(
  value: Prisma.JsonValue,
): Record<'CASH' | 'QRIS' | 'CARD' | 'UNPAID' | 'COMPLIMENT', boolean> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    return {
      CASH: record.CASH !== false,
      QRIS: record.QRIS !== false,
      CARD: record.CARD !== false,
      UNPAID: record.UNPAID !== false,
      // Komplimen harus diaktifkan pemilik secara eksplisit.
      COMPLIMENT: record.COMPLIMENT === true,
    };
  }

  return { CASH: true, QRIS: true, CARD: true, UNPAID: true, COMPLIMENT: false };
}

export function serializeStaff(
  staff: Pick<
    Staff,
    'id' | 'tenantId' | 'name' | 'role' | 'isActive' | 'mustChangePin' | 'createdAt' | 'updatedAt'
  >,
) {
  return {
    id: staff.id,
    tenantId: staff.tenantId,
    name: staff.name,
    role: staff.role,
    roleLabel: STAFF_ROLE_LABELS[staff.role],
    permissions: STAFF_PERMISSIONS[staff.role],
    isActive: staff.isActive,
    mustChangePin: staff.mustChangePin,
    createdAt: isoDate(staff.createdAt),
    updatedAt: isoDate(staff.updatedAt),
  };
}

export function serializeIngredient(ingredient: IngredientWithUnits) {
  const currentStock = numberValue(ingredient.currentStock);
  const reservedStock = numberValue(ingredient.reservedStock);
  const available = Math.max(0, currentStock - reservedStock);
  const status = ingredientStatus(available, numberValue(ingredient.minStock));

  return {
    id: ingredient.id,
    name: ingredient.name,
    baseUnit: ingredient.baseUnit,
    costPerBaseUnit: numberValue(ingredient.costPerBaseUnit),
    minCostPerBaseUnit:
      ingredient.minCostPerBaseUnit === null ? null : numberValue(ingredient.minCostPerBaseUnit),
    maxCostPerBaseUnit:
      ingredient.maxCostPerBaseUnit === null ? null : numberValue(ingredient.maxCostPerBaseUnit),
    minStock: numberValue(ingredient.minStock),
    currentStock,
    reservedStock,
    available,
    status,
    statusLabel: INGREDIENT_STATUS_LABELS[status],
    isActive: ingredient.isActive,
    units: ingredient.units.map((unit) => ({
      id: unit.id,
      name: unit.name,
      conversionFactor: numberValue(unit.conversionFactor),
    })),
    createdAt: isoDate(ingredient.createdAt),
    updatedAt: isoDate(ingredient.updatedAt),
  };
}

export function serializeStore(store: StoreWithConfig) {
  if (!store.settings || !store.receiptSetting) {
    throw internalError('Pengaturan toko belum lengkap');
  }

  const settings = store.settings;
  const receipt = store.receiptSetting;
  const operatingStatus = getOperatingStatus(store);

  return {
    id: store.id,
    name: store.name,
    slug: store.slug,
    tagline: store.tagline,
    address: store.address,
    city: store.city,
    phone: store.phone,
    email: store.email,
    timezone: store.timezone,
    logoUrl: store.logoUrl,
    createdAt: isoDate(store.createdAt),
    updatedAt: isoDate(store.updatedAt),
    operatingStatus,
    settings: {
      taxName: settings.taxName,
      taxRate: numberValue(settings.taxRate),
      serviceRate: numberValue(settings.serviceRate),
      rounding: settings.rounding,
      reservationMinutes: settings.reservationMinutes,
      qrPaymentMode: settings.qrPaymentMode,
      autoConfirmQr: settings.autoConfirmQr,
      maxPendingPerTable: settings.maxPendingPerTable,
      etaStepMinutes: settings.etaStepMinutes,
      showEta: settings.showEta,
      soundOnNewOrder: settings.soundOnNewOrder,
      webEnabled: settings.webEnabled,
      qrEnabled: settings.qrEnabled,
      hoursEnabled: settings.hoursEnabled,
      outletClosed: settings.outletClosed,
      paymentMethods: paymentMethodsValue(settings.paymentMethods),
    },
    receipt: {
      header: receipt.header,
      footer: receipt.footer,
      showLogo: receipt.showLogo,
      showAddress: receipt.showAddress,
      showPhone: receipt.showPhone,
      paperWidth: receipt.paperWidth,
    },
    hours: store.hours.map((hour) => ({
      id: hour.id,
      dayOfWeek: hour.dayOfWeek,
      isOpen: hour.isOpen,
      openTime: hour.openTime,
      closeTime: hour.closeTime,
    })),
    holidays: store.holidays.map((holiday) => ({
      id: holiday.id,
      date: holiday.date.toISOString().slice(0, 10),
      note: holiday.note,
    })),
  };
}

export function serializePublicStore(store: StoreWithConfig) {
  if (!store.settings) {
    throw internalError('Pengaturan toko belum lengkap');
  }

  return {
    name: store.name,
    slug: store.slug,
    tagline: store.tagline,
    address: store.address,
    city: store.city,
    phone: store.phone,
    timezone: store.timezone,
    logoUrl: store.logoUrl,
    operatingStatus: getOperatingStatus(store),
    channels: {
      qr: store.settings.qrEnabled,
      web: store.settings.webEnabled,
    },
    hoursEnabled: store.settings.hoursEnabled,
    qrPaymentMode: store.settings.qrPaymentMode,
    showEta: store.settings.showEta,
    etaStepMinutes: store.settings.etaStepMinutes,
    pricing: {
      taxName: store.settings.taxName,
      taxRate: numberValue(store.settings.taxRate),
      serviceRate: numberValue(store.settings.serviceRate),
      rounding: store.settings.rounding,
    },
  };
}

export function serializeOrder(
  order: OrderWithRelations,
  options: { reservationMinutes?: number } = {},
) {
  const nextStatus = nextOrderStatus(order.status);
  const paymentMethod = order.paymentMethod;

  const reservationExpiresAt =
    order.paymentStatus === 'PENDING' &&
    order.status === 'PENDING_CONFIRMATION' &&
    options.reservationMinutes
      ? new Date(order.createdAt.getTime() + options.reservationMinutes * 60_000).toISOString()
      : null;

  return {
    id: order.id,
    orderNo: order.orderNo,
    idempotencyKey: order.idempotencyKey,
    channel: order.channel,
    channelLabel: ORDER_CHANNEL_LABELS[order.channel],
    type: order.type,
    typeLabel: orderTypeLabel(order),
    onlinePlatform: order.onlinePlatform,
    tableId: order.tableId,
    tableName: order.table?.name ?? order.tableLabel ?? null,
    tableSessionId: order.tableSessionId,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    note: order.note,
    subtotal: numberValue(order.subtotal),
    discountPercent: numberValue(order.discountPercent),
    discountAmount: numberValue(order.discountAmount),
    serviceAmount: numberValue(order.serviceAmount),
    taxAmount: numberValue(order.taxAmount),
    roundingAmount: numberValue(order.roundingAmount),
    shippingAmount: numberValue(order.shippingAmount),
    hppAmount: numberValue(order.hppAmount),
    total: numberValue(order.total),
    status: order.status,
    statusLabel: ORDER_STATUS_LABELS[order.status],
    paymentStatus: order.paymentStatus,
    paymentStatusLabel: PAYMENT_STATUS_LABELS[order.paymentStatus],
    paymentMethod,
    paymentMethodLabel: paymentMethod ? PAYMENT_METHOD_LABELS[paymentMethod] : null,
    cancelReason: order.cancelReason,
    canConfirm: order.status === 'PENDING_CONFIRMATION',
    canCancel: canCancelOrderStatus(order.status),
    canAdvance: nextStatus !== null,
    nextStatus,
    nextStatusLabel: nextStatus ? (NEXT_ORDER_STATUS_LABELS[nextStatus] ?? null) : null,
    reservationExpiresAt,
    createdAt: isoDate(order.createdAt),
    updatedAt: isoDate(order.updatedAt),
    confirmedAt: nullableIsoDate(order.confirmedAt),
    cancelledAt: nullableIsoDate(order.cancelledAt),
    items: order.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      name: item.nameSnapshot,
      unitPrice: numberValue(item.unitPrice),
      quantity: item.quantity,
      note: item.note,
      lineTotal: numberValue(item.lineTotal),
      createdAt: item.createdAt.toISOString(),
      modifiers: item.modifiers.map((modifier) => ({
        id: modifier.id,
        modifierId: modifier.modifierId,
        name: modifier.nameSnapshot,
        groupName: modifier.groupNameSnapshot,
        price: numberValue(modifier.price),
      })),
    })),
    payments: order.payments.map((payment) => ({
      id: payment.id,
      method: payment.method,
      methodLabel: PAYMENT_METHOD_LABELS[payment.method],
      amount: numberValue(payment.amount),
      status: payment.status,
      statusLabel: PAYMENT_STATUS_LABELS[payment.status],
      reference: payment.reference,
      paidAt: nullableIsoDate(payment.paidAt),
      createdAt: isoDate(payment.createdAt),
    })),
    statusHistory: order.statusHistory.map((history) => ({
      id: history.id,
      fromStatus: history.fromStatus,
      fromStatusLabel: history.fromStatus ? ORDER_STATUS_LABELS[history.fromStatus] : null,
      toStatus: history.toStatus,
      toStatusLabel: ORDER_STATUS_LABELS[history.toStatus],
      actorName: history.actorName,
      note: history.note,
      createdAt: isoDate(history.createdAt),
    })),
    ingredientLines: order.ingredientLines.map((line) => ({
      id: line.id,
      ingredientId: line.ingredientId,
      ingredientName: line.ingredient.name,
      baseUnit: line.ingredient.baseUnit,
      reservedQuantity: numberValue(line.reservedQuantity),
      consumedQuantity: numberValue(line.consumedQuantity),
      status: line.status,
    })),
  };
}

export function serializeOrderPublic(
  order: OrderWithRelations,
  options: { reservationMinutes?: number } = {},
) {
  const full = serializeOrder(order, options);

  return {
    id: full.id,
    orderNo: full.orderNo,
    channel: full.channel,
    channelLabel: full.channelLabel,
    type: full.type,
    typeLabel: full.typeLabel,
    onlinePlatform: full.onlinePlatform,
    tableName: full.tableName,
    customerName: full.customerName,
    note: full.note,
    subtotal: full.subtotal,
    discountPercent: full.discountPercent,
    discountAmount: full.discountAmount,
    serviceAmount: full.serviceAmount,
    taxAmount: full.taxAmount,
    roundingAmount: full.roundingAmount,
    total: full.total,
    status: full.status,
    statusLabel: full.statusLabel,
    paymentStatus: full.paymentStatus,
    paymentStatusLabel: full.paymentStatusLabel,
    paymentMethod: full.paymentMethod,
    paymentMethodLabel: full.paymentMethodLabel,
    canCancel: full.status === 'PENDING_CONFIRMATION',
    createdAt: full.createdAt,
    updatedAt: full.updatedAt,
    confirmedAt: full.confirmedAt,
    cancelledAt: full.cancelledAt,
    reservationExpiresAt: full.reservationExpiresAt,
    items: full.items,
    payments: full.payments,
    statusHistory: full.statusHistory,
  };
}

// Teks bebas (catatan pelanggan QR, nama pilihan): satu baris dan tanpa "×" supaya tidak bisa menyamar sebagai item lain di KDS.
const oneLine = (text: string) =>
  text.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').replaceAll('×', 'x').replaceAll('[', '(').replaceAll(']', ')');

/** "Saus steak: Black pepper · Sambal: SP, P · Tambahan: Keju" dari pilihan tersalin (sudah urut); tanpa grup = "Tambahan". */
function modifierText(modifiers: ReadonlyArray<{ nameSnapshot: string; groupNameSnapshot: string | null }>): string {
  const groups = new Map<string, string[]>();
  for (const modifier of modifiers) {
    const label = oneLine(modifier.groupNameSnapshot ?? 'Tambahan');
    groups.set(label, [...(groups.get(label) ?? []), oneLine(modifier.nameSnapshot)]);
  }
  return [...groups].map(([label, names]) => `${label}: ${names.join(', ')}`).join(' · ');
}

/**
 * "2× Steak", ditambah pilihan dan catatan bila ada: "2× Steak [Saus steak: Black pepper · Sambal: SP, P] (matang)".
 * Dipakai KDS dan Beranda apa adanya.
 */
function itemLine(item: {
  quantity: number;
  nameSnapshot: string;
  note: string | null;
  modifiers: ReadonlyArray<{ nameSnapshot: string; groupNameSnapshot: string | null }>;
}): string {
  const withModifiers =
    item.modifiers.length > 0
      ? `${item.quantity}× ${item.nameSnapshot} [${modifierText(item.modifiers)}]`
      : `${item.quantity}× ${item.nameSnapshot}`;
  return item.note ? `${withModifiers} (${oneLine(item.note)})` : withModifiers;
}

/** Item yang belum diantar: dibuat setelah pesanan terakhir kali Siap/Selesai; null bila belum pernah diantar. */
function pendingItemSummary(order: OrderWithRelations): string | null {
  const served = order.statusHistory
    .filter((entry) => entry.toStatus === 'READY' || entry.toStatus === 'COMPLETED')
    .at(-1)?.createdAt;
  if (!served) return null;
  const pending = order.items.filter((item) => item.createdAt > served);
  return pending.length > 0
    ? pending.map(itemLine).join(', ')
    : null;
}

export function serializeOrderSummary(order: OrderWithRelations) {
  return {
    id: order.id,
    orderNo: order.orderNo,
    channel: order.channel,
    channelLabel: ORDER_CHANNEL_LABELS[order.channel],
    type: order.type,
    typeLabel: orderTypeLabel(order),
    onlinePlatform: order.onlinePlatform,
    tableName: order.table?.name ?? order.tableLabel ?? null,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    total: numberValue(order.total),
    status: order.status,
    statusLabel: ORDER_STATUS_LABELS[order.status],
    paymentStatus: order.paymentStatus,
    paymentStatusLabel: PAYMENT_STATUS_LABELS[order.paymentStatus],
    paymentMethod: order.paymentMethod,
    paymentMethodLabel: order.paymentMethod ? PAYMENT_METHOD_LABELS[order.paymentMethod] : null,
    itemSummary: order.items.map(itemLine).join(', '),
    pendingItemSummary: pendingItemSummary(order),
    itemCount: order.items.reduce((total, item) => total + item.quantity, 0),
    lineCount: order.items.length,
    createdAt: isoDate(order.createdAt),
  };
}

export function serializeTable(table: TableWithRelations) {
  const activeToken = table.tokens[0]?.token ?? null;
  const session = table.sessions[0] ?? null;
  const pendingRequests = table.serviceRequests;
  const orders = table.orders;
  const unpaidTotal = orders
    .filter((order) => order.paymentStatus !== 'PAID')
    .reduce((total, order) => total + numberValue(order.total), 0);

  // Pesanan yang sedang berjalan di meja: bagian sesi terbuka, atau belum dibayar (open order kasir tanpa sesi).
  const currentOrders = orders.filter(
    (order) =>
      (session !== null && order.tableSessionId === session.id) || order.paymentStatus !== 'PAID',
  );

  let status = { code: 'EMPTY', label: 'Kosong' };

  if (session) {
    if (pendingRequests.some((request) => request.type === 'BILL')) {
      status = { code: 'BILL', label: 'Minta bill' };
    } else if (pendingRequests.some((request) => request.type === 'WAITER')) {
      status = { code: 'CALL', label: 'Panggil pelayan' };
    } else if (orders.some((order) => order.status === 'PENDING_CONFIRMATION')) {
      status = { code: 'PENDING_CONFIRMATION', label: 'Menunggu konfirmasi' };
    } else if (
      orders.length > 0 &&
      orders.every((order) => order.status === 'COMPLETED' && order.paymentStatus === 'PAID')
    ) {
      status = { code: 'READY_TO_CLOSE', label: 'Siap ditutup' };
    } else if (
      orders.some((order) => order.status === 'COMPLETED' && order.paymentStatus !== 'PAID')
    ) {
      status = { code: 'UNPAID', label: 'Menunggu bayar' };
    } else {
      status = { code: 'BUSY', label: 'Terisi' };
    }
  }

  return {
    id: table.id,
    name: table.name,
    area: table.area,
    areaLabel: TABLE_AREA_LABELS[table.area],
    isActive: table.isActive,
    token: activeToken,
    url: activeToken ? buildTableUrl(activeToken) : null,
    session: session
      ? {
          id: session.id,
          status: session.status,
          startedAt: isoDate(session.startedAt),
          endedAt: nullableIsoDate(session.endedAt),
        }
      : null,
    status,
    orderCount: orders.length,
    pendingConfirmationCount: orders.filter((order) => order.status === 'PENDING_CONFIRMATION')
      .length,
    unpaidTotal,
    currentOrderCount: currentOrders.length,
    currentTotal: currentOrders.reduce((total, order) => total + numberValue(order.total), 0),
    requests: pendingRequests.map((request) => ({
      id: request.id,
      type: request.type,
      typeLabel: request.type === 'BILL' ? 'Minta bill' : 'Panggil pelayan',
      createdAt: isoDate(request.createdAt),
    })),
    createdAt: isoDate(table.createdAt),
    updatedAt: isoDate(table.updatedAt),
  };
}
