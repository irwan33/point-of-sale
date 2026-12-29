import {
  createShippingHandoverSchema,
  idParamSchema,
  shippingHandoverListQuerySchema,
  shippingReportQuerySchema,
  voidShippingHandoverSchema,
  type ShippingHandover,
  type ShippingReport,
} from '@pos/shared';

import { Prisma } from '@pos/db';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { badRequest, notFound } from '../../lib/errors';
import { paginationMeta, success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { numberValue } from '../../lib/serialization';
import { loadShippingFlows, shippingBalance, sumHandovers, sumShippingFlows } from '../../lib/shipping';
import { getStoreContext, getStoreTimezone } from '../../lib/store';
import { addDays, endOfLocalDateExclusive, localDateString, startOfLocalDate } from '../../lib/time';
import type { AppInstance } from '../../types';

const MAX_REPORT_DAYS = 366;

function dateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

const handoverInclude = {
  createdBy: { select: { name: true } },
  voidedBy: { select: { name: true } },
} as const;

function serializeHandover(row: {
  id: string;
  date: Date;
  amount: Prisma.Decimal;
  note: string;
  createdAt: Date;
  voidedAt: Date | null;
  voidReason: string | null;
  createdBy: { name: string } | null;
  voidedBy: { name: string } | null;
}): ShippingHandover {
  return {
    id: row.id,
    date: dateKey(row.date),
    amount: numberValue(row.amount),
    note: row.note,
    createdByName: row.createdBy?.name ?? null,
    createdAt: row.createdAt.toISOString(),
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
    voidedByName: row.voidedBy?.name ?? null,
  };
}

export async function shippingRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/shipping-handovers',
    {
      preHandler: [app.requirePermission('view_reports')],
      schema: {
        tags: ['Shipping'],
        summary: 'Daftar serah ongkir ke kurir (outlet aktif)',
        security: [{ bearerAuth: [] }],
        querystring: shippingHandoverListQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const { page, limit, from, to } = request.query;
      const where = {
        storeId: store.id,
        ...(from || to
          ? { date: { ...(from ? { gte: dateOnly(from) } : {}), ...(to ? { lte: dateOnly(to) } : {}) } }
          : {}),
      };
      const [total, rows] = await Promise.all([
        prisma.shippingHandover.count({ where }),
        prisma.shippingHandover.findMany({
          where,
          include: handoverInclude,
          orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);
      return success(rows.map(serializeHandover), paginationMeta(total, page, limit));
    },
  );

  app.post(
    '/shipping-handovers',
    {
      preHandler: [app.requirePermission('record_shipping_handover')],
      schema: {
        tags: ['Shipping'],
        summary: 'Catat serah ongkir ke kurir',
        security: [{ bearerAuth: [] }],
        body: createShippingHandoverSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = localDateString(new Date(), timezone);
      const { date, amount, note } = request.body;
      if (date > today) {
        throw badRequest('Tanggal serah ongkir tidak boleh di masa depan.');
      }

      const row = await prisma.$transaction(
        async (tx) => {
          // Kunci baris outlet: pencatatan serah bersamaan di outlet ini antre agar tidak menembus saldo.
          await tx.$queryRaw`SELECT id FROM stores WHERE id = ${store.id} AND tenant_id = ${store.tenantId} FOR UPDATE`;
          // Saldo pada tanggal serah dan saldo hari ini (serah mundur tidak boleh membuat saldo kini negatif).
          const [balanceOnDate, balanceToday] = await Promise.all([
            shippingBalance({ storeId: store.id, date, timezone }, tx),
            shippingBalance({ storeId: store.id, date: today, timezone }, tx),
          ]);
          if (amount > Math.min(balanceOnDate, balanceToday)) {
            throw badRequest('Jumlah serah melebihi saldo titipan ongkir.');
          }
          return tx.shippingHandover.create({
            data: {
              tenantId: store.tenantId,
              storeId: store.id,
              date: dateOnly(date),
              amount,
              note,
              createdById: request.user.sub,
            },
            include: handoverInclude,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15_000, maxWait: 5_000 },
      );

      await writeAudit(actorFromUser(request.user), 'Mencatat serah ongkir ke kurir', 'shipping_handover', row.id, {
        date,
        amount,
        note,
      });
      return success(serializeHandover(row));
    },
  );

  app.post(
    '/shipping-handovers/:id/void',
    {
      preHandler: [app.requirePermission('manage_cash_counts')],
      schema: {
        tags: ['Shipping'],
        summary: 'Batalkan serah ongkir',
        security: [{ bearerAuth: [] }],
        params: idParamSchema,
        body: voidShippingHandoverSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const before = await prisma.shippingHandover.findFirst({
        where: { id: request.params.id, storeId: store.id },
      });
      if (!before) throw notFound('Serah ongkir tidak ditemukan.');
      if (before.voidedAt) throw badRequest('Serah ongkir sudah dibatalkan.');

      // updateMany bersyarat voidedAt null: dua pembatalan bersamaan hanya satu yang berlaku.
      const voided = await prisma.shippingHandover.updateMany({
        where: { id: before.id, voidedAt: null },
        data: { voidedAt: new Date(), voidedById: request.user.sub, voidReason: request.body.reason },
      });
      if (voided.count === 0) throw badRequest('Serah ongkir sudah dibatalkan.');
      const row = await prisma.shippingHandover.findUniqueOrThrow({ where: { id: before.id }, include: handoverInclude });

      await writeAudit(actorFromUser(request.user), 'Membatalkan serah ongkir', 'shipping_handover', row.id, {
        date: dateKey(row.date),
        amount: numberValue(row.amount),
        reason: request.body.reason,
      });
      return success(serializeHandover(row));
    },
  );

  app.get(
    '/reports/shipping',
    {
      preHandler: [app.requirePermission('view_reports')],
      schema: {
        tags: ['Reports'],
        summary: 'Laporan ongkir: diterima, dikembalikan, diserahkan, saldo titipan per hari',
        security: [{ bearerAuth: [] }],
        querystring: shippingReportQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = localDateString(new Date(), timezone);
      const from = request.query.from ?? `${today.slice(0, 7)}-01`;
      const to = request.query.to ?? today;
      if (from > to) throw badRequest('Rentang tanggal tidak valid');
      const dates: string[] = [];
      for (let day = dateOnly(from); day <= dateOnly(to); day = addDays(day, 1)) dates.push(dateKey(day));
      if (dates.length > MAX_REPORT_DAYS) {
        throw badRequest(`Rentang laporan ongkir maksimal ${MAX_REPORT_DAYS} hari.`);
      }

      const [flows, handoverBefore, handovers] = await Promise.all([
        loadShippingFlows(store.id),
        sumHandovers(store.id, { lt: from }),
        prisma.shippingHandover.groupBy({
          by: ['date'],
          where: { storeId: store.id, voidedAt: null, date: { gte: dateOnly(from), lte: dateOnly(to) } },
          _sum: { amount: true },
        }),
      ]);
      const handedByDate = new Map(handovers.map((row) => [dateKey(row.date), numberValue(row._sum.amount)]));
      const before = sumShippingFlows(flows, { to: startOfLocalDate(from, timezone) });
      const openingBalance = before.received - before.returned - handoverBefore;

      const days = dates.map((date) => {
        const day = sumShippingFlows(flows, {
          from: startOfLocalDate(date, timezone),
          to: endOfLocalDateExclusive(date, timezone),
        });
        return {
          date,
          received: day.received,
          returned: day.returned,
          handedOver: handedByDate.get(date) ?? 0,
          orderCount: day.orderCount,
        };
      });
      const sum = (key: 'received' | 'returned' | 'handedOver' | 'orderCount') =>
        days.reduce((total, day) => total + day[key], 0);
      const received = sum('received');
      const returned = sum('returned');
      const handedOver = sum('handedOver');

      const report: ShippingReport = {
        from,
        to,
        openingBalance,
        received,
        returned,
        handedOver,
        closingBalance: openingBalance + received - returned - handedOver,
        orderCount: sum('orderCount'),
        days,
      };
      return success(report);
    },
  );
}
