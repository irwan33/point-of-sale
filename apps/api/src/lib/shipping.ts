import type { Prisma } from '@pos/db';
import type { TimezoneCode } from '@pos/shared';

import { prisma } from './prisma';
import { numberValue } from './serialization';
import { endOfLocalDateExclusive } from './time';

type Db = Pick<Prisma.TransactionClient, 'payment' | 'shippingHandover'>;

export interface ShippingFlow {
  paymentId: string;
  at: Date;
  /** Ongkir pesanan yang ikut di pembayaran lunas. */
  received: number;
  /** Ongkir yang ikut dikembalikan pada refund penuh (batal/refund pesanan lunas). */
  returned: number;
}

function dateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Penjualan pesanan tanpa ongkir (ongkir titipan kurir bukan pendapatan). */
export function salesValue(order: { total: Prisma.Decimal | number; shippingAmount: Prisma.Decimal | number }): number {
  return numberValue(order.total) - numberValue(order.shippingAmount);
}

/**
 * Ongkir per baris pembayaran pesanan berongkir di outlet. PAID membawa ongkir pesanan; refund penuh
 * (REFUNDED terakhir pada pesanan berstatus REFUNDED) mengembalikannya; refund sebagian dari ubah item
 * tidak menyentuh ongkir karena ongkir tetap di total. Refund terakhir dicari tanpa batas waktu agar
 * refund sebagian sebelum batas tidak terbaca sebagai refund penuh.
 */
export async function loadShippingFlows(storeId: string, db: Db = prisma): Promise<ShippingFlow[]> {
  const payments = await db.payment.findMany({
    where: { order: { storeId, shippingAmount: { gt: 0 } }, status: { in: ['PAID', 'REFUNDED'] } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      orderId: true,
      status: true,
      createdAt: true,
      order: { select: { shippingAmount: true, paymentStatus: true } },
    },
  });
  const fullRefund = new Map<string, string>();
  for (const payment of payments) {
    if (payment.status === 'REFUNDED' && payment.order.paymentStatus === 'REFUNDED') {
      fullRefund.set(payment.orderId, payment.id);
    }
  }
  return payments.flatMap((payment) => {
    const shipping = numberValue(payment.order.shippingAmount);
    if (payment.status === 'PAID') {
      return [{ paymentId: payment.id, at: payment.createdAt, received: shipping, returned: 0 }];
    }
    return fullRefund.get(payment.orderId) === payment.id
      ? [{ paymentId: payment.id, at: payment.createdAt, received: 0, returned: shipping }]
      : [];
  });
}

/** Jumlah ongkir diterima/dikembalikan dalam [from, to); `orderCount` = pesanan berongkir yang lunas. */
export function sumShippingFlows(
  flows: readonly ShippingFlow[],
  range: { from?: Date; to?: Date },
): { received: number; returned: number; orderCount: number } {
  let received = 0;
  let returned = 0;
  let orderCount = 0;
  for (const flow of flows) {
    if ((range.from && flow.at < range.from) || (range.to && flow.at >= range.to)) continue;
    received += flow.received;
    returned += flow.returned;
    if (flow.received > 0) orderCount += 1;
  }
  return { received, returned, orderCount };
}

/** Total serah ongkir yang tidak dibatalkan pada rentang tanggal (inklusif). */
export async function sumHandovers(
  storeId: string,
  range: { gte?: string; lte?: string; lt?: string },
  db: Db = prisma,
): Promise<number> {
  const result = await db.shippingHandover.aggregate({
    where: {
      storeId,
      voidedAt: null,
      date: {
        ...(range.gte ? { gte: dateOnly(range.gte) } : {}),
        ...(range.lte ? { lte: dateOnly(range.lte) } : {}),
        ...(range.lt ? { lt: dateOnly(range.lt) } : {}),
      },
    },
    _sum: { amount: true },
  });
  return numberValue(result._sum.amount);
}

/** Saldo titipan ongkir outlet sampai akhir tanggal lokal `date`; boleh negatif. */
export async function shippingBalance(
  input: { storeId: string; date: string; timezone: TimezoneCode },
  db: Db = prisma,
): Promise<number> {
  const [flows, handedOver] = await Promise.all([
    loadShippingFlows(input.storeId, db),
    sumHandovers(input.storeId, { lte: input.date }, db),
  ]);
  const { received, returned } = sumShippingFlows(flows, { to: endOfLocalDateExclusive(input.date, input.timezone) });
  return received - returned - handedOver;
}
