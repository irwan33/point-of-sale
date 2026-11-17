import {
  TIMEZONE_IANA,
  periodCloseIdParamSchema,
  periodCloseSchema,
  reopenPeriodSchema,
} from '@pos/shared';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { badRequest, internalError, notFound, rateLimited, unauthorized } from '../../lib/errors';
import { success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { getStoreContext, getStoreTimezone } from '../../lib/store';
import { verifyPinWithLockout } from '../../lib/pin-lockout';
import { endOfLocalDateExclusive, startOfLocalDate } from '../../lib/time';
import type { AppInstance } from '../../types';

function monthRange(yearMonth: string): { from: string; to: string } {
  const [yearPart, monthPart] = yearMonth.split('-');
  const year = Number(yearPart);
  const month = Number(monthPart);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${yearMonth}-01`, to: `${yearMonth}-${String(lastDay).padStart(2, '0')}` };
}

function todayInTimezone(timezone: ReturnType<typeof getStoreTimezone>): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: TIMEZONE_IANA[timezone],
  }).format(new Date());
}

const include = {
  closedBy: { select: { name: true } },
  reopenedBy: { select: { name: true } },
} as const;

function serialize(close: {
  id: string;
  yearMonth: string;
  closedAt: Date;
  note: string;
  reopenedAt: Date | null;
  reopenReason: string | null;
  closedBy?: { name: string } | null;
  reopenedBy?: { name: string } | null;
}) {
  return {
    id: close.id,
    yearMonth: close.yearMonth,
    closedAt: close.closedAt.toISOString(),
    closedByName: close.closedBy?.name ?? null,
    note: close.note,
    isClosed: close.reopenedAt === null,
    reopenedAt: close.reopenedAt?.toISOString() ?? null,
    reopenedByName: close.reopenedBy?.name ?? null,
    reopenReason: close.reopenReason,
  };
}

export async function periodCloseRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/period-closes',
    {
      preHandler: [app.requirePermission('view_reports')],
      schema: {
        tags: ['Period Close'],
        summary: 'Daftar penutupan periode',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const closes = await prisma.periodClose.findMany({
        include,
        orderBy: { yearMonth: 'desc' },
      });
      return success(closes.map(serialize));
    },
  );

  app.post(
    '/period-closes',
    {
      preHandler: [app.requirePermission('manage_period_close')],
      schema: {
        tags: ['Period Close'],
        summary: 'Tutup periode',
        security: [{ bearerAuth: [] }],
        body: periodCloseSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = todayInTimezone(timezone);
      const { from, to } = monthRange(request.body.yearMonth);

      if (from > today) {
        throw badRequest('Periode masa depan tidak dapat ditutup.');
      }

      const financial = await app.inject({
        method: 'GET',
        url: `/api/v1/reports/financial?from=${from}&to=${to}&asOf=${to}`,
        headers: {
          authorization: request.headers.authorization ?? '',
          host: request.headers.host ?? '',
        },
      });

      if (financial.statusCode !== 200) {
        throw internalError('Gagal menghitung laporan keuangan untuk validasi penutupan.');
      }

      const report = financial.json().data as {
        balance: {
          isBalanced: boolean;
          difference: number;
          assets: { current: { cash: number } };
        };
      };

      if (!report.balance.isBalanced) {
        throw badRequest(
          `Neraca belum seimbang (selisih ${report.balance.difference}). Perbaiki data terlebih dahulu.`,
        );
      }

      if (report.balance.assets.current.cash < 0) {
        throw badRequest('Kas negatif pada akhir periode. Periksa setoran modal atau data pembayaran.');
      }

      const cashCount = await prisma.cashCount.count({
        where: { date: new Date(`${to}T00:00:00.000Z`), voidedAt: null },
      });

      if (cashCount === 0 && !request.body.skipCashCountReason) {
        throw badRequest(
          'Belum ada CashCount pada akhir periode. Isi alasan pelewatan jika tetap ingin menutup.',
        );
      }

      const pendingOrders = await prisma.order.findMany({
        where: {
          storeId: store.id,
          status: 'PENDING_CONFIRMATION',
          createdAt: {
            gte: startOfLocalDate(from, timezone),
            lt: endOfLocalDateExclusive(to, timezone),
          },
        },
        select: { orderNo: true },
        orderBy: { createdAt: 'asc' },
      });
      if (pendingOrders.length > 0 && !request.body.skipPendingOrdersReason) {
        throw badRequest(
          `Masih ada pesanan PENDING_CONFIRMATION: ${pendingOrders
            .map((order) => order.orderNo)
            .join(', ')}. Selesaikan pesanan atau isi alasan pelewatan OWNER.`,
          { pendingOrderNos: pendingOrders.map((order) => order.orderNo) },
        );
      }

      const existing = await prisma.periodClose.findUnique({
        where: { tenantId_yearMonth: { tenantId: store.tenantId, yearMonth: request.body.yearMonth } },
      });

      if (existing && existing.reopenedAt === null) {
        throw badRequest('Periode ini sudah ditutup.');
      }

      const close = existing
        ? await prisma.periodClose.update({
            where: { id: existing.id },
            data: {
              closedAt: new Date(),
              closedById: request.user.sub,
              note: request.body.note,
              reopenedAt: null,
              reopenedById: null,
              reopenReason: null,
            },
            include,
          })
        : await prisma.periodClose.create({
            data: {
              tenantId: store.tenantId,
              yearMonth: request.body.yearMonth,
              closedById: request.user.sub,
              note: request.body.note,
            },
            include,
          });

      await writeAudit(
        actorFromUser(request.user),
        `Menutup periode ${request.body.yearMonth}`,
        'period_close',
        close.id,
        {
          yearMonth: request.body.yearMonth,
          skippedCashCountReason: request.body.skipCashCountReason ?? null,
          skippedPendingOrdersReason: request.body.skipPendingOrdersReason ?? null,
          pendingOrderNos: pendingOrders.map((order) => order.orderNo),
        },
      );

      return success(serialize(close));
    },
  );

  app.post(
    '/period-closes/:id/reopen',
    {
      preHandler: [app.requirePermission('manage_period_close')],
      schema: {
        tags: ['Period Close'],
        summary: 'Buka kembali periode',
        security: [{ bearerAuth: [] }],
        params: periodCloseIdParamSchema,
        body: reopenPeriodSchema,
      },
    },
    async (request) => {
      const before = await prisma.periodClose.findUnique({ where: { id: request.params.id } });
      if (!before) throw notFound('Penutupan periode tidak ditemukan.');
      if (before.reopenedAt) throw badRequest('Periode sudah dibuka kembali.');

      const owner = await prisma.staff.findUnique({
        where: { id: request.user.sub },
        select: {
          id: true,
          tenantId: true,
          storeId: true,
          name: true,
          pinHash: true,
          failedPinAttempts: true,
          lockedUntil: true,
        },
      });
      if (!owner) throw unauthorized('Akun OWNER tidak ditemukan.');

      const pinCheck = await verifyPinWithLockout({
        client: prisma,
        staff: owner,
        pin: request.body.pin,
        ip: request.ip,
        source: 'REOPEN_PERIOD',
      });
      if (pinCheck.ipLimited) {
        throw rateLimited('Terlalu banyak percobaan PIN dari alamat ini.');
      }
      if (pinCheck.locked) {
        throw unauthorized('Akun terkunci sementara karena percobaan PIN gagal.');
      }
      if (!pinCheck.valid) {
        throw unauthorized('PIN OWNER tidak valid.');
      }

      const close = await prisma.periodClose.update({
        where: { id: before.id },
        data: {
          reopenedAt: new Date(),
          reopenedById: request.user.sub,
          reopenReason: request.body.reason,
        },
        include,
      });

      await writeAudit(
        actorFromUser(request.user),
        `Membuka kembali periode ${before.yearMonth}`,
        'period_close',
        close.id,
        { reason: request.body.reason },
      );

      return success(serialize(close));
    },
  );
}
