import {
  PURCHASE_PAYMENT_METHOD_LABELS,
  PURCHASE_STATUS_LABELS,
  TIMEZONE_IANA,
  createPurchasePaymentSchema,
  createPurchaseRefundSchema,
  createPurchaseSchema,
  createSupplierSchema,
  purchaseIdParamSchema,
  purchaseListQuerySchema,
  supplierIdParamSchema,
  updateSupplierSchema,
  voidPurchaseSchema,
} from '@pos/shared';
import { writeIngredientCost, type Prisma } from '@pos/db';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { paginationMeta, success } from '../../lib/http';
import { movingAverageCost } from '../../lib/inventory-cost';
import { prisma } from '../../lib/prisma';
import { numberValue } from '../../lib/serialization';
import { getStoreContext, getStoreTimezone } from '../../lib/store';
import { lockIngredients } from '../../lib/transaction';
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

function isFuture(value: string, today: string): boolean {
  return value > today;
}

const purchaseInclude = {
  supplier: true,
  createdBy: { select: { name: true } },
  voidedBy: { select: { name: true } },
  items: {
    include: { ingredient: { select: { name: true, baseUnit: true } } },
    orderBy: { createdAt: 'asc' as const },
  },
  payments: {
    include: { createdBy: { select: { name: true } } },
    orderBy: { date: 'asc' as const },
  },
  refunds: {
    include: { createdBy: { select: { name: true } } },
    orderBy: { date: 'asc' as const },
  },
} as const;

type PurchaseWithRelations = Prisma.PurchaseGetPayload<{ include: typeof purchaseInclude }>;

function serializeSupplier(supplier: {
  id: string;
  name: string;
  contact: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: supplier.id,
    name: supplier.name,
    contact: supplier.contact,
    createdAt: supplier.createdAt.toISOString(),
    updatedAt: supplier.updatedAt.toISOString(),
  };
}

function serializePurchase(purchase: PurchaseWithRelations) {
  const paidAmount = purchase.payments.reduce(
    (total, payment) => total + numberValue(payment.amount),
    0,
  );
  const refundedAmount = purchase.refunds.reduce(
    (total, refund) => total + numberValue(refund.amount),
    0,
  );
  const netPaidAmount = paidAmount - refundedAmount;
  const totalAmount = numberValue(purchase.totalAmount);

  return {
    id: purchase.id,
    date: dateKey(purchase.date),
    reference: purchase.reference,
    status: purchase.status,
    statusLabel: PURCHASE_STATUS_LABELS[purchase.status],
    totalAmount,
    paidAmount,
    refundedAmount,
    netPaidAmount,
    remainingAmount: Math.max(0, totalAmount - netPaidAmount),
    supplier: serializeSupplier(purchase.supplier),
    createdById: purchase.createdById,
    createdByName: purchase.createdBy?.name ?? null,
    createdAt: purchase.createdAt.toISOString(),
    voidedAt: purchase.voidedAt?.toISOString() ?? null,
    voidedById: purchase.voidedById,
    voidedByName: purchase.voidedBy?.name ?? null,
    voidReason: purchase.voidReason,
    items: purchase.items.map((item) => ({
      id: item.id,
      ingredientId: item.ingredientId,
      ingredientName: item.ingredient.name,
      baseUnit: item.ingredient.baseUnit,
      quantity: numberValue(item.quantity),
      unit: item.unit,
      unitCost: numberValue(item.unitCost),
      lineTotal: numberValue(item.lineTotal),
    })),
    payments: purchase.payments.map((payment) => ({
      id: payment.id,
      date: dateKey(payment.date),
      amount: numberValue(payment.amount),
      method: payment.method,
      methodLabel: PURCHASE_PAYMENT_METHOD_LABELS[payment.method],
      createdById: payment.createdById,
      createdByName: payment.createdBy?.name ?? null,
      createdAt: payment.createdAt.toISOString(),
    })),
    refunds: purchase.refunds.map((refund) => ({
      id: refund.id,
      date: dateKey(refund.date),
      amount: numberValue(refund.amount),
      method: refund.method,
      methodLabel: PURCHASE_PAYMENT_METHOD_LABELS[refund.method],
      createdById: refund.createdById,
      createdByName: refund.createdBy?.name ?? null,
      createdAt: refund.createdAt.toISOString(),
    })),
  };
}

export async function purchaseRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/suppliers',
    {
      preHandler: [app.requirePermission('manage_purchases')],
      schema: {
        tags: ['Purchases'],
        summary: 'Daftar supplier',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const suppliers = await prisma.supplier.findMany({
        orderBy: { name: 'asc' },
      });
      return success(suppliers.map(serializeSupplier));
    },
  );

  app.post(
    '/suppliers',
    {
      preHandler: [app.requirePermission('manage_purchases')],
      schema: {
        tags: ['Purchases'],
        summary: 'Tambah supplier',
        security: [{ bearerAuth: [] }],
        body: createSupplierSchema,
      },
    },
    async (request) => {
      const supplier = await prisma.supplier.create({
        data: {
          tenantId: request.user.tenantId,
          name: request.body.name,
          contact: request.body.contact,
        },
      });

      await writeAudit(
        actorFromUser(request.user),
        `Menambah supplier ${supplier.name}`,
        'supplier',
        supplier.id,
      );

      return success(serializeSupplier(supplier));
    },
  );

  app.patch(
    '/suppliers/:id',
    {
      preHandler: [app.requirePermission('manage_purchases')],
      schema: {
        tags: ['Purchases'],
        summary: 'Ubah supplier',
        security: [{ bearerAuth: [] }],
        params: supplierIdParamSchema,
        body: updateSupplierSchema,
      },
    },
    async (request) => {
      const before = await prisma.supplier.findUnique({ where: { id: request.params.id } });
      if (!before) {
        throw notFound('Supplier tidak ditemukan.');
      }

      const supplier = await prisma.supplier.update({
        where: { id: before.id },
        data: request.body,
      });

      await writeAudit(
        actorFromUser(request.user),
        `Mengubah supplier ${supplier.name}`,
        'supplier',
        supplier.id,
        {
          before: serializeSupplier(before),
          after: serializeSupplier(supplier),
        },
      );

      return success(serializeSupplier(supplier));
    },
  );

  app.delete(
    '/suppliers/:id',
    {
      preHandler: [app.requirePermission('manage_purchases')],
      schema: {
        tags: ['Purchases'],
        summary: 'Hapus supplier',
        security: [{ bearerAuth: [] }],
        params: supplierIdParamSchema,
      },
    },
    async (request) => {
      const supplier = await prisma.supplier.findUnique({ where: { id: request.params.id } });
      if (!supplier) {
        throw notFound('Supplier tidak ditemukan.');
      }

      const purchaseCount = await prisma.purchase.count({ where: { supplierId: supplier.id } });
      if (purchaseCount > 0) {
        throw conflict('Supplier masih memiliki pembelian sehingga tidak dapat dihapus.');
      }

      await prisma.supplier.delete({ where: { id: supplier.id } });
      await writeAudit(
        actorFromUser(request.user),
        `Menghapus supplier ${supplier.name}`,
        'supplier',
        supplier.id,
      );

      return success({ id: supplier.id });
    },
  );

  app.get(
    '/purchases',
    {
      preHandler: [app.requirePermission('manage_purchases')],
      schema: {
        tags: ['Purchases'],
        summary: 'Daftar pembelian stok',
        security: [{ bearerAuth: [] }],
        querystring: purchaseListQuerySchema,
      },
    },
    async (request) => {
      const { page, limit, from, to, supplierId, status } = request.query;
      const where = {
        ...(supplierId ? { supplierId } : {}),
        ...(status ? { status } : {}),
        ...(from || to
          ? {
              date: {
                ...(from ? { gte: dateOnly(from) } : {}),
                ...(to ? { lte: dateOnly(to) } : {}),
              },
            }
          : {}),
      };

      const [total, items, aggregate] = await Promise.all([
        prisma.purchase.count({ where }),
        prisma.purchase.findMany({
          where,
          include: purchaseInclude,
          orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.purchase.findMany({
          where: { ...where, status: { not: 'VOID' } },
          select: {
            totalAmount: true,
            payments: { select: { amount: true } },
            refunds: { select: { amount: true } },
          },
        }),
      ]);

      const summary = aggregate.reduce(
        (result, purchase) => {
          const totalAmount = numberValue(purchase.totalAmount);
          const paid = purchase.payments.reduce(
            (sum, payment) => sum + numberValue(payment.amount),
            0,
          );
          const refunded = purchase.refunds.reduce(
            (sum, refund) => sum + numberValue(refund.amount),
            0,
          );
          return {
            totalAmount: result.totalAmount + totalAmount,
            paidAmount: result.paidAmount + paid - refunded,
            outstanding: result.outstanding + Math.max(0, totalAmount - (paid - refunded)),
          };
        },
        { totalAmount: 0, paidAmount: 0, outstanding: 0 },
      );

      return success(
        {
          items: items.map(serializePurchase),
          summary,
        },
        paginationMeta(total, page, limit),
      );
    },
  );

  app.post(
    '/purchases',
    {
      preHandler: [app.requirePermission('manage_purchases')],
      schema: {
        tags: ['Purchases'],
        summary: 'Buat pembelian stok',
        security: [{ bearerAuth: [] }],
        body: createPurchaseSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = todayInTimezone(timezone);

      if (isFuture(request.body.date, today)) {
        throw badRequest('Tanggal pembelian tidak boleh di masa depan.');
      }

      const supplier = await prisma.supplier.findUnique({
        where: { id: request.body.supplierId },
      });
      if (!supplier) {
        throw notFound('Supplier tidak ditemukan.');
      }

      const ingredientIds = [...new Set(request.body.items.map((item) => item.ingredientId))];
      const ingredients = await prisma.ingredient.findMany({
        where: { id: { in: ingredientIds }, storeId: store.id, isActive: true },
        include: {
          units: true,
          stockMovements: {
            where: { type: { in: ['OPENING', 'OPENING_BALANCE'] } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: 1,
            select: { unitCost: true },
          },
        },
      });

      if (ingredients.length !== ingredientIds.length) {
        throw badRequest('Sebagian bahan tidak ditemukan atau sudah nonaktif.');
      }

      const ingredientMap = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
      const preparedItems = request.body.items.map((item) => {
        const ingredient = ingredientMap.get(item.ingredientId);
        if (!ingredient) {
          throw badRequest('Bahan pembelian tidak ditemukan.');
        }

        const unit =
          item.unit === ingredient.baseUnit
            ? { factor: 1, name: ingredient.baseUnit }
            : ingredient.units.find((candidate) => candidate.name === item.unit);

        if (!unit) {
          throw badRequest(`Satuan ${item.unit} tidak tersedia untuk ${ingredient.name}.`);
        }

        const factor = 'factor' in unit ? unit.factor : numberValue(unit.conversionFactor);
        if (factor <= 0) {
          throw badRequest('Faktor konversi satuan tidak valid.');
        }

        const baseQuantity = item.quantity * factor;
        const baseUnitCost = item.unitCost / factor;
        const lineTotal = Math.round(item.quantity * item.unitCost * 100) / 100;
        const currentCost = numberValue(ingredient.costPerBaseUnit);
        const openingCost = numberValue(ingredient.stockMovements[0]?.unitCost ?? 0);
        const referenceCost = currentCost > 0 ? currentCost : openingCost;
        const deviationRatio = referenceCost > 0 ? baseUnitCost / referenceCost : null;

        return {
          ingredient,
          quantity: item.quantity,
          unit: item.unit,
          unitCost: item.unitCost,
          lineTotal,
          baseQuantity,
          baseUnitCost,
          referenceCost,
          deviationRatio,
        };
      });

      const totalAmount = preparedItems.reduce((total, item) => total + item.lineTotal, 0);
      if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
        throw badRequest('Total pembelian tidak valid.');
      }

      const priceDeviations = preparedItems
        .filter(
          (item) =>
            item.deviationRatio !== null &&
            (item.deviationRatio > 3 || item.deviationRatio < 1 / 3),
        )
        .map((item) => ({
          ingredientId: item.ingredient.id,
          ingredientName: item.ingredient.name,
          baseUnit: item.ingredient.baseUnit,
          referenceCost: item.referenceCost,
          unitCost: item.baseUnitCost,
          ratio: item.deviationRatio,
        }));

      if (priceDeviations.length > 0 && !request.body.confirmPriceDeviation) {
        throw badRequest(
          `Harga pembelian menyimpang >3x atau <1/3 dari biaya rata-rata/saldo awal: ${priceDeviations
            .map(
              (item) =>
                `${item.ingredientName} ${item.unitCost}/${item.baseUnit} vs ${item.referenceCost}/${item.baseUnit}`,
            )
            .join(', ')}. Kirim confirmPriceDeviation=true untuk melanjutkan.`,
          { priceDeviations },
        );
      }

      const actor = actorFromUser(request.user);
      const purchase = await prisma.$transaction(async (tx) => {
        const created = await tx.purchase.create({
          data: {
            tenantId: request.user.tenantId,
            supplierId: supplier.id,
            date: dateOnly(request.body.date),
            reference: request.body.reference ?? null,
            status: 'UNPAID',
            totalAmount,
            createdById: request.user.sub,
            items: {
              create: preparedItems.map((item) => ({
                tenantId: request.user.tenantId,
                ingredientId: item.ingredient.id,
                quantity: item.quantity,
                unit: item.unit,
                unitCost: item.unitCost,
                lineTotal: item.lineTotal,
              })),
            },
          },
        });

        await lockIngredients(
          tx,
          preparedItems.map((item) => item.ingredient.id),
        );

        for (const item of preparedItems) {
          const current = await tx.ingredient.findUniqueOrThrow({
            where: { id: item.ingredient.id },
          });
          const minBound =
            current.minCostPerBaseUnit === null
              ? null
              : numberValue(current.minCostPerBaseUnit);
          const maxBound =
            current.maxCostPerBaseUnit === null
              ? null
              : numberValue(current.maxCostPerBaseUnit);
          if (
            (minBound !== null && item.baseUnitCost < minBound - 0.0001) ||
            (maxBound !== null && item.baseUnitCost > maxBound + 0.0001)
          ) {
            throw badRequest(
              `Harga ${item.ingredient.name} (${item.baseUnitCost}/${item.ingredient.baseUnit}) di luar batas biaya ${minBound ?? '-'} - ${maxBound ?? '-'}. Ubah batas biaya oleh Pemilik bila perlu.`,
            );
          }
          if (
            numberValue(current.currentStock) > 0 &&
            numberValue(current.costPerBaseUnit) <= 0
          ) {
            throw badRequest(
              `Biaya rata-rata ${item.ingredient.name} masih 0 padahal stok > 0. Jalankan rekonsiliasi biaya bahan terlebih dahulu.`,
            );
          }
          const nextCost = movingAverageCost({
            currentStock: numberValue(current.currentStock),
            currentCost: numberValue(current.costPerBaseUnit),
            incomingQuantity: item.baseQuantity,
            incomingUnitCost: item.baseUnitCost,
          });

          await writeIngredientCost({
            client: tx,
            ingredient: {
              id: item.ingredient.id,
              tenantId: item.ingredient.tenantId,
              storeId: item.ingredient.storeId,
              name: item.ingredient.name,
            },
            oldCost: numberValue(current.costPerBaseUnit),
            newCost: nextCost,
            data: { currentStock: { increment: item.baseQuantity } },
            source: 'PURCHASE',
            reason: `Pembelian ${request.body.reference ?? created.id.slice(0, 8)}`,
            actor: { staffId: actor.id ?? null, name: actor.name },
          });

          await tx.stockMovement.create({
            data: {
              tenantId: request.user.tenantId,
              storeId: store.id,
              ingredientId: item.ingredient.id,
              purchaseId: created.id,
              type: 'PURCHASE',
              quantity: item.baseQuantity,
              unitCost: item.baseUnitCost,
              isPhysical: true,
              reference: request.body.reference ?? created.id.slice(0, 8),
              reason: 'Pembelian stok',
              actorStaffId: actor.id ?? null,
              actorName: actor.name,
            },
          });
        }

        return tx.purchase.findUniqueOrThrow({
          where: { id: created.id },
          include: purchaseInclude,
        });
      });

      await writeAudit(
        actor,
        `Membuat pembelian ${purchase.reference ?? purchase.id.slice(0, 8)}`,
        'purchase',
        purchase.id,
        {
          supplier: supplier.name,
          totalAmount,
          itemCount: preparedItems.length,
          priceDeviationConfirmed:
            priceDeviations.length > 0 && request.body.confirmPriceDeviation,
          priceDeviations,
        },
      );

      return success(serializePurchase(purchase));
    },
  );

  app.post(
    '/purchases/:id/payments',
    {
      preHandler: [app.requirePermission('manage_purchases')],
      schema: {
        tags: ['Purchases'],
        summary: 'Catat pembayaran pembelian',
        security: [{ bearerAuth: [] }],
        params: purchaseIdParamSchema,
        body: createPurchasePaymentSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = todayInTimezone(timezone);

      if (isFuture(request.body.date, today)) {
        throw badRequest('Tanggal pembayaran tidak boleh di masa depan.');
      }

      const actor = actorFromUser(request.user);
      const purchase = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "purchases" WHERE "id" = ${request.params.id}::uuid FOR UPDATE`;
        const current = await tx.purchase.findUnique({
          where: { id: request.params.id },
          include: { payments: true },
        });

        if (!current) {
          throw notFound('Pembelian tidak ditemukan.');
        }

        if (current.status === 'VOID' || current.voidedAt) {
          throw badRequest('Pembelian yang di-void tidak dapat dibayar.');
        }

        const paid = current.payments.reduce(
          (total, payment) => total + numberValue(payment.amount),
          0,
        );
        const nextPaid = paid + request.body.amount;

        if (nextPaid > numberValue(current.totalAmount) + 0.0001) {
          throw badRequest('Total pembayaran tidak boleh melebihi total pembelian.');
        }

        await tx.purchasePayment.create({
          data: {
            tenantId: request.user.tenantId,
            purchaseId: current.id,
            date: dateOnly(request.body.date),
            amount: request.body.amount,
            method: request.body.method,
            createdById: request.user.sub,
          },
        });

        const status =
          nextPaid >= numberValue(current.totalAmount) - 0.0001
            ? 'PAID'
            : nextPaid > 0
              ? 'PARTIAL'
              : 'UNPAID';

        return tx.purchase.update({
          where: { id: current.id },
          data: { status },
          include: purchaseInclude,
        });
      });

      await writeAudit(
        actor,
        `Membayar pembelian ${purchase.reference ?? purchase.id.slice(0, 8)}`,
        'purchase',
        purchase.id,
        { amount: request.body.amount, method: request.body.method },
      );

      return success(serializePurchase(purchase));
    },
  );

  app.post(
    '/purchases/:id/refunds',
    {
      preHandler: [app.requirePermission('manage_purchases')],
      schema: {
        tags: ['Purchases'],
        summary: 'Pengembalian dana dari pemasok',
        security: [{ bearerAuth: [] }],
        params: purchaseIdParamSchema,
        body: createPurchaseRefundSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = todayInTimezone(timezone);

      if (isFuture(request.body.date, today)) {
        throw badRequest('Tanggal pengembalian dana tidak boleh di masa depan.');
      }

      const actor = actorFromUser(request.user);
      const purchase = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "purchases" WHERE "id" = ${request.params.id}::uuid FOR UPDATE`;
        const current = await tx.purchase.findUnique({
          where: { id: request.params.id },
          include: { payments: true, refunds: true },
        });

        if (!current) {
          throw notFound('Pembelian tidak ditemukan.');
        }

        if (current.status === 'VOID' || current.voidedAt) {
          throw badRequest('Pembelian yang di-void tidak dapat dikembalikan dananya.');
        }

        const paid = current.payments.reduce(
          (total, payment) => total + numberValue(payment.amount),
          0,
        );
        const refunded = current.refunds.reduce(
          (total, refund) => total + numberValue(refund.amount),
          0,
        );
        const refundable = paid - refunded;

        if (request.body.amount > refundable + 0.0001) {
          throw badRequest(
            `Nominal pengembalian melebihi pembayaran yang dapat dikembalikan (${refundable}).`,
          );
        }

        await tx.purchaseRefund.create({
          data: {
            tenantId: request.user.tenantId,
            purchaseId: current.id,
            date: dateOnly(request.body.date),
            amount: request.body.amount,
            method: request.body.method,
            createdById: request.user.sub,
          },
        });

        const netPaid = paid - refunded - request.body.amount;
        const status =
          netPaid >= numberValue(current.totalAmount) - 0.0001
            ? 'PAID'
            : netPaid > 0
              ? 'PARTIAL'
              : 'UNPAID';

        return tx.purchase.update({
          where: { id: current.id },
          data: { status },
          include: purchaseInclude,
        });
      });

      await writeAudit(
        actor,
        `Pengembalian dana pemasok ${purchase.reference ?? purchase.id.slice(0, 8)}`,
        'purchase',
        purchase.id,
        { amount: request.body.amount, method: request.body.method },
      );

      return success(serializePurchase(purchase));
    },
  );

  app.post(
    '/purchases/:id/void',
    {
      preHandler: [app.requirePermission('manage_purchases')],
      schema: {
        tags: ['Purchases'],
        summary: 'Void pembelian',
        security: [{ bearerAuth: [] }],
        params: purchaseIdParamSchema,
        body: voidPurchaseSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const actor = actorFromUser(request.user);
      const purchase = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "purchases" WHERE "id" = ${request.params.id}::uuid FOR UPDATE`;
        const current = await tx.purchase.findUnique({
          where: { id: request.params.id },
          include: {
            items: { include: { ingredient: { include: { units: true } } } },
            payments: true,
            refunds: true,
          },
        });

        if (!current) {
          throw notFound('Pembelian tidak ditemukan.');
        }

        if (current.status === 'VOID' || current.voidedAt) {
          throw badRequest('Pembelian sudah di-void.');
        }

        const paid = current.payments.reduce(
          (total, payment) => total + numberValue(payment.amount),
          0,
        );
        const refunded = current.refunds.reduce(
          (total, refund) => total + numberValue(refund.amount),
          0,
        );

        if (paid - refunded > 0.0001) {
          throw badRequest(
            'Pembelian sudah dibayar. Lakukan pengembalian dana dari pemasok sampai lunas sebelum void.',
          );
        }

        for (const item of current.items) {
          const unit =
            item.unit === item.ingredient.baseUnit
              ? { factor: 1 }
              : item.ingredient.units.find((candidate) => candidate.name === item.unit);

          const factor = unit ? ('factor' in unit ? unit.factor : numberValue(unit.conversionFactor)) : 1;
          const baseQuantity = numberValue(item.quantity) * factor;
          const baseUnitCost = numberValue(item.unitCost) / factor;

          await tx.ingredient.update({
            where: { id: item.ingredientId },
            data: { currentStock: { decrement: baseQuantity } },
          });

          await tx.stockMovement.create({
            data: {
              tenantId: request.user.tenantId,
              storeId: store.id,
              ingredientId: item.ingredientId,
              purchaseId: current.id,
              type: 'REVERSAL',
              quantity: -baseQuantity,
              unitCost: baseUnitCost,
              isPhysical: true,
              reference: current.reference ?? current.id.slice(0, 8),
              reason: `Void pembelian: ${request.body.reason}`,
              actorStaffId: actor.id ?? null,
              actorName: actor.name,
            },
          });
        }

        return tx.purchase.update({
          where: { id: current.id },
          data: {
            status: 'VOID',
            voidedAt: new Date(),
            voidedById: request.user.sub,
            voidReason: request.body.reason,
          },
          include: purchaseInclude,
        });
      });

      await writeAudit(
        actor,
        `Void pembelian ${purchase.reference ?? purchase.id.slice(0, 8)}`,
        'purchase',
        purchase.id,
        { reason: request.body.reason },
      );

      return success(serializePurchase(purchase));
    },
  );
}
