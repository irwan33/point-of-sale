import {
  CASH_COUNT_SOURCE_LABELS,
  TIMEZONE_IANA,
  cashCountAdjustmentSchema,
  cashCountIdParamSchema,
  createCashCountSchema,
  voidCashCountSchema,
} from '@pos/shared';

import type { Prisma } from '@pos/db';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { computeSystemCash } from '../../lib/cash-balance';
import { badRequest, forbidden, notFound } from '../../lib/errors';
import { success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { numberValue } from '../../lib/serialization';
import { getStoreContext, getStoreTimezone } from '../../lib/store';
import type { AppInstance } from '../../types';

function dateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function todayInTimezone(timezone: ReturnType<typeof getStoreTimezone>): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: TIMEZONE_IANA[timezone],
  }).format(new Date());
}

const cashCountInclude = {
  createdBy: { select: { name: true } },
  voidedBy: { select: { name: true } },
} as const;

function serializeCount(count: {
  id: string;
  date: Date;
  source: keyof typeof CASH_COUNT_SOURCE_LABELS;
  countedAmount: Prisma.Decimal;
  systemAmount: Prisma.Decimal;
  difference: Prisma.Decimal;
  note: string;
  adjustmentExpenseId: string | null;
  adjustmentOtherIncomeId: string | null;
  createdAt: Date;
  voidedAt: Date | null;
  voidReason: string | null;
  createdBy?: { name: string } | null;
  voidedBy?: { name: string } | null;
}) {
  return {
    id: count.id,
    date: dateKey(count.date),
    source: count.source,
    sourceLabel: CASH_COUNT_SOURCE_LABELS[count.source],
    countedAmount: numberValue(count.countedAmount),
    systemAmount: numberValue(count.systemAmount),
    difference: numberValue(count.difference),
    status: Math.abs(numberValue(count.difference)) < 0.01 ? 'MATCH' : 'DIFF',
    note: count.note,
    adjustmentExpenseId: count.adjustmentExpenseId,
    adjustmentOtherIncomeId: count.adjustmentOtherIncomeId,
    createdByName: count.createdBy?.name ?? null,
    createdAt: count.createdAt.toISOString(),
    voidedAt: count.voidedAt?.toISOString() ?? null,
    voidedByName: count.voidedBy?.name ?? null,
    voidReason: count.voidReason,
  };
}

export async function cashCountRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/cash-counts',
    {
      preHandler: [app.requirePermission('view_reports')],
      schema: {
        tags: ['Cash Counts'],
        summary: 'Daftar pencocokan kas fisik',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const counts = await prisma.cashCount.findMany({
        include: cashCountInclude,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        take: 100,
      });
      return success(counts.map(serializeCount));
    },
  );

  app.post(
    '/cash-counts',
    {
      preHandler: [app.requirePermission('manage_cash_counts')],
      schema: {
        tags: ['Cash Counts'],
        summary: 'Catat kas fisik',
        security: [{ bearerAuth: [] }],
        body: createCashCountSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = todayInTimezone(timezone);
      if (request.body.date > today) {
        throw badRequest('Tanggal pencocokan tidak boleh di masa depan.');
      }

      const systemAmount = await computeSystemCash({
        storeId: store.id,
        tenantId: store.tenantId,
        date: request.body.date,
        timezone,
      });
      const difference = Math.round((request.body.countedAmount - systemAmount) * 100) / 100;

      const count = await prisma.cashCount.create({
        data: {
          tenantId: store.tenantId,
          date: dateOnly(request.body.date),
          source: request.body.source,
          countedAmount: request.body.countedAmount,
          systemAmount,
          difference,
          note: request.body.note,
          createdById: request.user.sub,
        },
        include: cashCountInclude,
      });

      await writeAudit(
        actorFromUser(request.user),
        `Mencatat kas fisik ${CASH_COUNT_SOURCE_LABELS[count.source]}`,
        'cash_count',
        count.id,
        { date: dateKey(count.date), difference },
      );

      return success(serializeCount(count));
    },
  );

  app.post(
    '/cash-counts/:id/void',
    {
      preHandler: [app.requirePermission('manage_cash_counts')],
      schema: {
        tags: ['Cash Counts'],
        summary: 'Void pencocokan kas',
        security: [{ bearerAuth: [] }],
        params: cashCountIdParamSchema,
        body: voidCashCountSchema,
      },
    },
    async (request) => {
      const before = await prisma.cashCount.findUnique({ where: { id: request.params.id } });
      if (!before) throw notFound('Pencocokan kas tidak ditemukan.');
      if (before.voidedAt) throw badRequest('Pencocokan kas sudah di-void.');
      if (before.adjustmentExpenseId || before.adjustmentOtherIncomeId) {
        throw badRequest('Void penyesuaian terlebih dahulu sebelum void pencocokan kas.');
      }

      const count = await prisma.cashCount.update({
        where: { id: before.id },
        data: {
          voidedAt: new Date(),
          voidedById: request.user.sub,
          voidReason: request.body.reason,
        },
        include: cashCountInclude,
      });
      await writeAudit(
        actorFromUser(request.user),
        'Void pencocokan kas',
        'cash_count',
        count.id,
        { reason: request.body.reason },
      );
      return success(serializeCount(count));
    },
  );

  app.post(
    '/cash-counts/:id/adjustment',
    {
      preHandler: [app.requirePermission('manage_equity')],
      schema: {
        tags: ['Cash Counts'],
        summary: 'Catat penyesuaian selisih kas (OWNER)',
        security: [{ bearerAuth: [] }],
        params: cashCountIdParamSchema,
        body: cashCountAdjustmentSchema,
      },
    },
    async (request) => {
      if (request.user.role !== 'OWNER') {
        throw forbidden('Penyesuaian kas hanya dapat dilakukan Pemilik.');
      }
      const count = await prisma.cashCount.findUnique({ where: { id: request.params.id } });
      if (!count) throw notFound('Pencocokan kas tidak ditemukan.');
      if (count.voidedAt) throw badRequest('Pencocokan kas sudah di-void.');
      if (count.adjustmentExpenseId || count.adjustmentOtherIncomeId) {
        throw badRequest('Penyesuaian untuk pencocokan ini sudah dibuat.');
      }
      const difference = numberValue(count.difference);
      if (Math.abs(difference) < 0.01) {
        throw badRequest('Tidak ada selisih untuk disesuaikan.');
      }

      if (difference < 0) {
        const expense = await prisma.expense.create({
          data: {
            tenantId: count.tenantId,
            date: count.date,
            category: 'LAINNYA',
            description: `Penyesuaian kas: ${request.body.note}`,
            amount: Math.abs(difference),
            paymentMethod: 'CASH',
            createdById: request.user.sub,
          },
        });
        const updated = await prisma.cashCount.update({
          where: { id: count.id },
          data: { adjustmentExpenseId: expense.id },
          include: cashCountInclude,
        });
        await writeAudit(
          actorFromUser(request.user),
          'Penyesuaian kas kurang',
          'cash_count',
          count.id,
          { expenseId: expense.id, amount: Math.abs(difference) },
        );
        return success(serializeCount(updated));
      }

      const income = await prisma.otherIncome.create({
        data: {
          tenantId: count.tenantId,
          date: count.date,
          amount: difference,
          description: `Penyesuaian kas: ${request.body.note}`,
          createdById: request.user.sub,
        },
      });
      const updated = await prisma.cashCount.update({
        where: { id: count.id },
        data: { adjustmentOtherIncomeId: income.id },
        include: cashCountInclude,
      });
      await writeAudit(
        actorFromUser(request.user),
        'Penyesuaian kas lebih',
        'cash_count',
        count.id,
        { otherIncomeId: income.id, amount: difference },
      );
      return success(serializeCount(updated));
    },
  );

  app.post(
    '/cash-counts/:id/void-adjustment',
    {
      preHandler: [app.requirePermission('manage_equity')],
      schema: {
        tags: ['Cash Counts'],
        summary: 'Void penyesuaian kas (OWNER)',
        security: [{ bearerAuth: [] }],
        params: cashCountIdParamSchema,
        body: voidCashCountSchema,
      },
    },
    async (request) => {
      if (request.user.role !== 'OWNER') {
        throw forbidden('Void penyesuaian kas hanya dapat dilakukan Pemilik.');
      }
      const count = await prisma.cashCount.findUnique({ where: { id: request.params.id } });
      if (!count) throw notFound('Pencocokan kas tidak ditemukan.');
      if (count.voidedAt) throw badRequest('Pencocokan kas sudah di-void.');

      const voidedAt = new Date();
      if (count.adjustmentExpenseId) {
        await prisma.expense.update({
          where: { id: count.adjustmentExpenseId },
          data: {
            voidedAt,
            voidedById: request.user.sub,
            voidReason: request.body.reason,
          },
        });
      }
      if (count.adjustmentOtherIncomeId) {
        await prisma.otherIncome.update({
          where: { id: count.adjustmentOtherIncomeId },
          data: {
            voidedAt,
            voidedById: request.user.sub,
            voidReason: request.body.reason,
          },
        });
      }
      const updated = await prisma.cashCount.update({
        where: { id: count.id },
        data: {
          adjustmentExpenseId: null,
          adjustmentOtherIncomeId: null,
        },
        include: cashCountInclude,
      });
      await writeAudit(
        actorFromUser(request.user),
        'Void penyesuaian kas',
        'cash_count',
        count.id,
        { reason: request.body.reason },
      );
      return success(serializeCount(updated));
    },
  );
}
