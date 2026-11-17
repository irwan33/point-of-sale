import {
  OWNER_EQUITY_PAYMENT_METHOD_LABELS,
  OWNER_EQUITY_TYPE_LABELS,
  TIMEZONE_IANA,
  createOwnerEquityEntrySchema,
  ownerEquityIdParamSchema,
  ownerEquityListQuerySchema,
  voidOwnerEquityEntrySchema,
} from '@pos/shared';

import type { Prisma } from '@pos/db';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { paginationMeta, success } from '../../lib/http';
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

const equityInclude = {
  createdBy: { select: { name: true } },
  voidedBy: { select: { name: true } },
} as const;

function serializeEntry(entry: {
  id: string;
  date: Date;
  type: keyof typeof OWNER_EQUITY_TYPE_LABELS;
  amount: Prisma.Decimal;
  paymentMethod: keyof typeof OWNER_EQUITY_PAYMENT_METHOD_LABELS;
  description: string;
  createdById: string | null;
  createdAt: Date;
  voidedAt: Date | null;
  voidedById: string | null;
  voidReason: string | null;
  createdBy?: { name: string } | null;
  voidedBy?: { name: string } | null;
}) {
  return {
    id: entry.id,
    date: dateKey(entry.date),
    type: entry.type,
    typeLabel: OWNER_EQUITY_TYPE_LABELS[entry.type],
    amount: numberValue(entry.amount),
    paymentMethod: entry.paymentMethod,
    paymentMethodLabel: OWNER_EQUITY_PAYMENT_METHOD_LABELS[entry.paymentMethod],
    description: entry.description,
    createdById: entry.createdById,
    createdByName: entry.createdBy?.name ?? null,
    createdAt: entry.createdAt.toISOString(),
    voidedAt: entry.voidedAt?.toISOString() ?? null,
    voidedById: entry.voidedById,
    voidedByName: entry.voidedBy?.name ?? null,
    voidReason: entry.voidReason,
  };
}

async function openingBalanceValue(storeId: string): Promise<number> {
  const movements = await prisma.stockMovement.findMany({
    where: { storeId, type: 'OPENING_BALANCE', isPhysical: true },
    select: { quantity: true, unitCost: true },
  });

  return movements.reduce(
    (total, movement) =>
      total + numberValue(movement.quantity) * numberValue(movement.unitCost),
    0,
  );
}

export async function equityRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/equity',
    {
      preHandler: [app.requirePermission('view_reports')],
      schema: {
        tags: ['Equity'],
        summary: 'Daftar modal pemilik dan prive',
        security: [{ bearerAuth: [] }],
        querystring: ownerEquityListQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const { page, limit, from, to, type } = request.query;
      const where = {
        ...(type ? { type } : {}),
        ...(from || to
          ? {
              date: {
                ...(from ? { gte: dateOnly(from) } : {}),
                ...(to ? { lte: dateOnly(to) } : {}),
              },
            }
          : {}),
      };

      const [total, entries, openingValue, openingEntry] = await Promise.all([
        prisma.ownerEquityEntry.count({ where }),
        prisma.ownerEquityEntry.findMany({
          where,
          include: equityInclude,
          orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        openingBalanceValue(store.id),
        prisma.ownerEquityEntry.findFirst({
          where: { type: 'SETORAN_PERSEDIAAN_AWAL', voidedAt: null },
          select: { id: true, amount: true },
        }),
      ]);

      return success(
        {
          items: entries.map(serializeEntry),
          openingBalanceValue: openingValue,
          openingBalanceApplied: openingEntry
            ? { id: openingEntry.id, amount: numberValue(openingEntry.amount) }
            : null,
        },
        paginationMeta(total, page, limit),
      );
    },
  );

  app.post(
    '/equity',
    {
      preHandler: [app.requirePermission('manage_equity')],
      schema: {
        tags: ['Equity'],
        summary: 'Catat modal pemilik atau prive',
        security: [{ bearerAuth: [] }],
        body: createOwnerEquityEntrySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = todayInTimezone(timezone);

      if (request.body.date > today) {
        throw badRequest('Tanggal tidak boleh di masa depan.');
      }

      let amount = request.body.amount;
      let paymentMethod = request.body.paymentMethod;

      if (request.body.type === 'SETORAN_PERSEDIAAN_AWAL') {
        const openingValue = await openingBalanceValue(store.id);
        if (openingValue <= 0) {
          throw badRequest('Belum ada saldo awal persediaan (OPENING_BALANCE).');
        }

        if (Math.abs(amount - openingValue) > 0.01) {
          throw badRequest(
            `Nominal setoran persediaan awal harus sama dengan total OPENING_BALANCE (${openingValue}).`,
          );
        }

        const existing = await prisma.ownerEquityEntry.findFirst({
          where: { type: 'SETORAN_PERSEDIAAN_AWAL', voidedAt: null },
          select: { id: true },
        });
        if (existing) {
          throw conflict('Setoran persediaan awal sudah diterapkan.');
        }

        amount = openingValue;
        paymentMethod = 'LAINNYA';
      }

      const entry = await prisma.ownerEquityEntry.create({
        data: {
          tenantId: request.user.tenantId,
          date: dateOnly(request.body.date),
          type: request.body.type,
          amount,
          paymentMethod,
          description: request.body.description,
          createdById: request.user.sub,
        },
        include: equityInclude,
      });

      await writeAudit(
        actorFromUser(request.user),
        `Mencatat ${OWNER_EQUITY_TYPE_LABELS[entry.type]}`,
        'owner_equity',
        entry.id,
        { date: dateKey(entry.date), amount: numberValue(entry.amount) },
      );

      return success(serializeEntry(entry));
    },
  );

  app.post(
    '/equity/:id/void',
    {
      preHandler: [app.requirePermission('manage_equity')],
      schema: {
        tags: ['Equity'],
        summary: 'Void modal/prive',
        security: [{ bearerAuth: [] }],
        params: ownerEquityIdParamSchema,
        body: voidOwnerEquityEntrySchema,
      },
    },
    async (request) => {
      const before = await prisma.ownerEquityEntry.findUnique({
        where: { id: request.params.id },
        include: equityInclude,
      });
      if (!before) {
        throw notFound('Entri modal/prive tidak ditemukan.');
      }
      if (before.voidedAt) {
        throw badRequest('Entri sudah di-void.');
      }

      const entry = await prisma.ownerEquityEntry.update({
        where: { id: before.id },
        data: {
          voidedAt: new Date(),
          voidedById: request.user.sub,
          voidReason: request.body.reason,
        },
        include: equityInclude,
      });

      await writeAudit(
        actorFromUser(request.user),
        `Void ${OWNER_EQUITY_TYPE_LABELS[before.type]}`,
        'owner_equity',
        entry.id,
        { reason: request.body.reason, amount: numberValue(before.amount) },
      );

      return success(serializeEntry(entry));
    },
  );
}
