import {
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_OLD_EDIT_DAYS,
  EXPENSE_PAYMENT_METHOD_LABELS,
  TIMEZONE_IANA,
  createExpenseSchema,
  expenseIdParamSchema,
  expenseListQuerySchema,
  updateExpenseSchema,
  voidExpenseSchema,
  RAW_MATERIAL_EXPENSE_CATEGORY,
} from '@pos/shared';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { getEntitlements } from '../../lib/entitlements';
import { badRequest, forbidden, notFound } from '../../lib/errors';
import { paginationMeta, success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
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

function shiftDate(value: string, days: number): string {
  const date = dateOnly(value);
  date.setUTCDate(date.getUTCDate() + days);
  return dateKey(date);
}

function isOlderThanDays(value: string, today: string, days: number): boolean {
  return value < shiftDate(today, -days);
}

function isFuture(value: string, today: string): boolean {
  return value > today;
}

function serializeExpense(expense: {
  id: string;
  date: Date;
  category: keyof typeof EXPENSE_CATEGORY_LABELS;
  description: string;
  amount: number;
  paymentMethod: keyof typeof EXPENSE_PAYMENT_METHOD_LABELS;
  createdById: string | null;
  createdAt: Date;
  voidedAt: Date | null;
  voidedById: string | null;
  voidReason: string | null;
  createdBy?: { name: string } | null;
  voidedBy?: { name: string } | null;
}) {
  return {
    id: expense.id,
    date: dateKey(expense.date),
    category: expense.category,
    categoryLabel: EXPENSE_CATEGORY_LABELS[expense.category],
    description: expense.description,
    amount: expense.amount,
    paymentMethod: expense.paymentMethod,
    paymentMethodLabel: EXPENSE_PAYMENT_METHOD_LABELS[expense.paymentMethod],
    createdById: expense.createdById,
    createdByName: expense.createdBy?.name ?? null,
    createdAt: expense.createdAt.toISOString(),
    voidedAt: expense.voidedAt?.toISOString() ?? null,
    voidedById: expense.voidedById,
    voidedByName: expense.voidedBy?.name ?? null,
    voidReason: expense.voidReason,
  };
}

const expenseInclude = {
  createdBy: { select: { name: true } },
  voidedBy: { select: { name: true } },
} as const;

export async function expenseRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/expenses',
    {
      preHandler: [app.requirePermission('manage_expenses')],
      schema: {
        tags: ['Expenses'],
        summary: 'Daftar beban operasional',
        security: [{ bearerAuth: [] }],
        querystring: expenseListQuerySchema,
      },
    },
    async (request) => {
      const { page, limit, from, to, category } = request.query;
      const where = {
        ...(category ? { category } : {}),
        ...(from || to
          ? {
              date: {
                ...(from ? { gte: dateOnly(from) } : {}),
                ...(to ? { lte: dateOnly(to) } : {}),
              },
            }
          : {}),
      };

      const [total, items, grouped] = await Promise.all([
        prisma.expense.count({ where }),
        prisma.expense.findMany({
          where,
          include: expenseInclude,
          orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.expense.groupBy({
          by: ['category'],
          where: { ...where, voidedAt: null },
          _count: { _all: true },
          _sum: { amount: true },
        }),
      ]);

      return success(
        {
          items: items.map(serializeExpense),
          totals: grouped.map((row) => ({
            category: row.category,
            categoryLabel: EXPENSE_CATEGORY_LABELS[row.category],
            count: row._count._all,
            amount: row._sum.amount ?? 0,
          })),
        },
        paginationMeta(total, page, limit),
      );
    },
  );

  app.post(
    '/expenses',
    {
      preHandler: [app.requirePermission('manage_expenses')],
      schema: {
        tags: ['Expenses'],
        summary: 'Catat beban operasional',
        security: [{ bearerAuth: [] }],
        body: createExpenseSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = todayInTimezone(timezone);

      if (isFuture(request.body.date, today)) {
        throw badRequest('Tanggal beban tidak boleh di masa depan.');
      }

      if (request.body.category === 'PENYUSUTAN') {
        throw badRequest(
          'Penyusutan dihitung otomatis dari modul Aset Tetap. Input beban penyusutan manual ditutup.',
        );
      }

      if (
        request.body.category === RAW_MATERIAL_EXPENSE_CATEGORY &&
        (await getEntitlements(request.user.tenantId)).features.buy
      ) {
        throw badRequest('Belanja bahan dicatat lewat modul Pembelian pada paket ini.');
      }

      const expense = await prisma.expense.create({
        data: {
          tenantId: request.user.tenantId,
          date: dateOnly(request.body.date),
          category: request.body.category,
          description: request.body.description,
          amount: request.body.amount,
          paymentMethod: request.body.paymentMethod,
          createdById: request.user.sub,
        },
        include: expenseInclude,
      });

      await writeAudit(
        actorFromUser(request.user),
        `Mencatat beban ${expense.category}`,
        'expense',
        expense.id,
        {
          date: dateKey(expense.date),
          category: expense.category,
          amount: expense.amount,
        },
      );

      return success(serializeExpense(expense));
    },
  );

  app.patch(
    '/expenses/:id',
    {
      preHandler: [app.requirePermission('manage_expenses')],
      schema: {
        tags: ['Expenses'],
        summary: 'Ubah beban operasional',
        security: [{ bearerAuth: [] }],
        params: expenseIdParamSchema,
        body: updateExpenseSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = todayInTimezone(timezone);
      const before = await prisma.expense.findUnique({
        where: { id: request.params.id },
        include: expenseInclude,
      });

      if (!before) {
        throw notFound('Beban tidak ditemukan.');
      }

      if (before.voidedAt) {
        throw badRequest('Beban yang sudah di-void tidak dapat diubah.');
      }

      if (request.body.date && isFuture(request.body.date, today)) {
        throw badRequest('Tanggal beban tidak boleh di masa depan.');
      }

      if (request.body.category === 'PENYUSUTAN') {
        throw badRequest(
          'Penyusutan dihitung otomatis dari modul Aset Tetap. Input beban penyusutan manual ditutup.',
        );
      }

      if (
        request.body.category === RAW_MATERIAL_EXPENSE_CATEGORY &&
        (await getEntitlements(request.user.tenantId)).features.buy
      ) {
        throw badRequest('Belanja bahan dicatat lewat modul Pembelian pada paket ini.');
      }

      if (
        request.user.role !== 'OWNER' &&
        (isOlderThanDays(dateKey(before.date), today, EXPENSE_OLD_EDIT_DAYS) ||
          (request.body.date
            ? isOlderThanDays(request.body.date, today, EXPENSE_OLD_EDIT_DAYS)
            : false))
      ) {
        throw forbidden('Hanya Pemilik yang dapat mengubah beban lebih dari 7 hari lalu.');
      }

      const expense = await prisma.expense.update({
        where: { id: before.id },
        data: {
          ...(request.body.date ? { date: dateOnly(request.body.date) } : {}),
          ...(request.body.category ? { category: request.body.category } : {}),
          ...(request.body.description !== undefined
            ? { description: request.body.description }
            : {}),
          ...(request.body.amount !== undefined ? { amount: request.body.amount } : {}),
          ...(request.body.paymentMethod ? { paymentMethod: request.body.paymentMethod } : {}),
        },
        include: expenseInclude,
      });

      await writeAudit(
        actorFromUser(request.user),
        `Mengubah beban ${expense.category}`,
        'expense',
        expense.id,
        {
          before: {
            date: dateKey(before.date),
            category: before.category,
            amount: before.amount,
          },
          after: {
            date: dateKey(expense.date),
            category: expense.category,
            amount: expense.amount,
          },
        },
      );

      return success(serializeExpense(expense));
    },
  );

  app.post(
    '/expenses/:id/void',
    {
      preHandler: [app.requirePermission('manage_expenses')],
      schema: {
        tags: ['Expenses'],
        summary: 'Void beban operasional',
        security: [{ bearerAuth: [] }],
        params: expenseIdParamSchema,
        body: voidExpenseSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = todayInTimezone(timezone);
      const before = await prisma.expense.findUnique({
        where: { id: request.params.id },
        include: expenseInclude,
      });

      if (!before) {
        throw notFound('Beban tidak ditemukan.');
      }

      if (before.voidedAt) {
        throw badRequest('Beban sudah di-void.');
      }

      if (
        request.user.role !== 'OWNER' &&
        isOlderThanDays(dateKey(before.date), today, EXPENSE_OLD_EDIT_DAYS)
      ) {
        throw forbidden('Hanya Pemilik yang dapat mem-void beban lebih dari 7 hari lalu.');
      }

      const voidedAt = new Date();
      const expense = await prisma.expense.update({
        where: { id: before.id },
        data: {
          voidedAt,
          voidedById: request.user.sub,
          voidReason: request.body.reason,
        },
        include: expenseInclude,
      });

      await writeAudit(
        actorFromUser(request.user),
        `Void beban ${before.category}`,
        'expense',
        expense.id,
        {
          reason: request.body.reason,
          amount: before.amount,
          date: dateKey(before.date),
        },
      );

      return success(serializeExpense(expense));
    },
  );
}
