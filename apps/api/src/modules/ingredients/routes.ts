import { createIngredientWithCost, writeIngredientCost, type Prisma } from '@pos/db';
import {
  STOCK_MOVEMENT_TYPE_LABELS,
  adjustmentIngredientSchema,
  createIngredientSchema,
  createIngredientUnitSchema,
  ingredientIdParamSchema,
  ingredientListQuerySchema,
  ingredientUnitParamSchema,
  restockIngredientSchema,
  stockMovementListQuerySchema,
  updateIngredientSchema,
  wasteIngredientSchema,
} from '@pos/shared';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { movingAverageCost } from '../../lib/inventory-cost';
import { paginateArray, success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import type { IngredientWithUnits } from '../../lib/query-types';
import { getStoreContext, getStoreTimezone } from '../../lib/store';
import { numberValue, serializeIngredient } from '../../lib/serialization';
import { localDateRange, localDateString } from '../../lib/time';
import { lockIngredients } from '../../lib/transaction';
import type { AppInstance } from '../../types';

type MovementWithIngredient = Prisma.StockMovementGetPayload<{
  include: { ingredient: true };
}>;

function serializeMovement(movement: MovementWithIngredient) {
  return {
    id: movement.id,
    ingredientId: movement.ingredientId,
    ingredientName: movement.ingredient.name,
    baseUnit: movement.ingredient.baseUnit,
    type: movement.type,
    typeLabel: STOCK_MOVEMENT_TYPE_LABELS[movement.type],
    quantity: numberValue(movement.quantity),
    isPhysical: movement.isPhysical,
    reference: movement.reference,
    reason: movement.reason,
    actorName: movement.actorName,
    orderId: movement.orderId,
    createdAt: movement.createdAt.toISOString(),
  };
}

async function loadIngredient(storeId: string, ingredientId: string): Promise<IngredientWithUnits> {
  const ingredient = await prisma.ingredient.findFirst({
    where: { id: ingredientId, storeId },
    include: { units: { orderBy: { name: 'asc' } } },
  });

  if (!ingredient) {
    throw notFound('Bahan tidak ditemukan.');
  }

  return ingredient;
}

export async function ingredientRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/ingredients',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Ingredients'],
        summary: 'Daftar bahan baku',
        security: [{ bearerAuth: [] }],
        querystring: ingredientListQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const { page, limit, q, status, active } = request.query;

      const ingredients = await prisma.ingredient.findMany({
        where: {
          storeId: store.id,
          ...(active === undefined ? {} : { isActive: active }),
          ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}),
        },
        include: { units: { orderBy: { name: 'asc' } } },
        orderBy: { name: 'asc' },
      });

      const serialized = ingredients
        .map(serializeIngredient)
        .filter((ingredient) => status === 'ALL' || ingredient.status === status);

      const result = paginateArray(serialized, page, limit);
      return success(result.items, result.meta);
    },
  );

  app.get(
    '/ingredients/:id',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Ingredients'],
        summary: 'Detail bahan baku',
        security: [{ bearerAuth: [] }],
        params: ingredientIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const ingredient = await loadIngredient(store.id, request.params.id);
      return success(serializeIngredient(ingredient));
    },
  );

  app.post(
    '/ingredients',
    {
      preHandler: [app.requirePermission('manage_stock')],
      schema: {
        tags: ['Ingredients'],
        summary: 'Tambah bahan baku',
        security: [{ bearerAuth: [] }],
        body: createIngredientSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const actor = actorFromUser(request.user);

      const ingredient = await prisma.$transaction(async (tx) => {
        const created = await createIngredientWithCost({
          client: tx,
          costPerBaseUnit: request.body.costPerBaseUnit,
          data: {
            tenantId: store.tenantId,
            storeId: store.id,
            name: request.body.name,
            baseUnit: request.body.baseUnit,
            minCostPerBaseUnit: request.body.minCostPerBaseUnit ?? null,
            maxCostPerBaseUnit: request.body.maxCostPerBaseUnit ?? null,
            minStock: request.body.minStock,
            currentStock: request.body.initialStock,
            reservedStock: 0,
            isActive: true,
            ...(request.body.purchaseUnits.length > 0
              ? {
                  units: {
                    create: request.body.purchaseUnits.map((unit) => ({
                      tenantId: store.tenantId,
                      name: unit.name,
                      conversionFactor: unit.conversionFactor,
                    })),
                  },
                }
              : {}),
          },
          source: 'INGREDIENT_CREATE',
          reason: 'Membuat bahan baku baru',
          actor: { staffId: actor.id ?? null, name: actor.name },
        });

        if (request.body.initialStock > 0) {
          await tx.stockMovement.create({
            data: {
              tenantId: store.tenantId,
              storeId: store.id,
              ingredientId: created.id,
              type: 'OPENING_BALANCE',
              quantity: request.body.initialStock,
              unitCost: request.body.costPerBaseUnit,
              isPhysical: true,
              reference: '-',
              reason: 'Saldo awal berbasis nilai',
              actorStaffId: actor.id ?? null,
              actorName: actor.name,
            },
          });
        }

        return tx.ingredient.findUniqueOrThrow({
          where: { id: created.id },
          include: { units: { orderBy: { name: 'asc' } } },
        });
      });

      await writeAudit(
        actor,
        `Bahan baru ${ingredient.name} ditambahkan`,
        'ingredient',
        ingredient.id,
      );
      return success(serializeIngredient(ingredient));
    },
  );

  app.patch(
    '/ingredients/:id',
    {
      preHandler: [app.requirePermission('manage_stock')],
      schema: {
        tags: ['Ingredients'],
        summary: 'Ubah bahan baku',
        security: [{ bearerAuth: [] }],
        params: ingredientIdParamSchema,
        body: updateIngredientSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadIngredient(store.id, request.params.id);

      const ingredient = await prisma.ingredient.update({
        where: { id: existing.id },
        data: request.body,
        include: { units: { orderBy: { name: 'asc' } } },
      });

      await writeAudit(
        actorFromUser(request.user),
        `Bahan ${ingredient.name} diubah`,
        'ingredient',
        ingredient.id,
      );

      return success(serializeIngredient(ingredient));
    },
  );

  app.delete(
    '/ingredients/:id',
    {
      preHandler: [app.requirePermission('manage_stock')],
      schema: {
        tags: ['Ingredients'],
        summary: 'Nonaktifkan bahan baku',
        security: [{ bearerAuth: [] }],
        params: ingredientIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadIngredient(store.id, request.params.id);
      const ingredient = await prisma.ingredient.update({
        where: { id: existing.id },
        data: { isActive: false },
        include: { units: { orderBy: { name: 'asc' } } },
      });

      await writeAudit(
        actorFromUser(request.user),
        `Bahan ${ingredient.name} dinonaktifkan`,
        'ingredient',
        ingredient.id,
      );

      return success(serializeIngredient(ingredient));
    },
  );

  app.post(
    '/ingredients/:id/restock',
    {
      preHandler: [app.requirePermission('manage_stock')],
      schema: {
        tags: ['Ingredients'],
        summary: 'Catat stok masuk',
        security: [{ bearerAuth: [] }],
        params: ingredientIdParamSchema,
        body: restockIngredientSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const actor = actorFromUser(request.user);
      const existing = await loadIngredient(store.id, request.params.id);

      const unit = request.body.unitId
        ? existing.units.find((item) => item.id === request.body.unitId)
        : undefined;

      if (request.body.unitId && !unit) {
        throw badRequest('Satuan pembelian tidak ditemukan.');
      }

      const factor = unit ? numberValue(unit.conversionFactor) : (request.body.unitFactor ?? 1);
      const baseQuantity = request.body.quantity * factor;
      const purchasePrice = request.body.purchasePrice;

      if (purchasePrice === undefined || purchasePrice <= 0) {
        throw badRequest('Harga beli wajib diisi. Gunakan modul Pembelian untuk stok bernilai.');
      }

      const baseUnitCost = purchasePrice / factor;
      const lineTotal = Math.round(request.body.quantity * purchasePrice * 100) / 100;
      const timezone = getStoreTimezone(store);
      const purchaseDate = new Date(`${localDateString(new Date(), timezone)}T00:00:00.000Z`);

      const ingredient = await prisma.$transaction(async (tx) => {
        await lockIngredients(tx, [existing.id]);
        const current = await tx.ingredient.findUniqueOrThrow({ where: { id: existing.id } });
        if (
          numberValue(current.currentStock) > 0 &&
          numberValue(current.costPerBaseUnit) <= 0
        ) {
          throw badRequest(
            `Biaya rata-rata ${existing.name} masih 0 padahal stok > 0. Jalankan rekonsiliasi biaya bahan terlebih dahulu.`,
          );
        }

        const supplier =
          (await tx.supplier.findFirst({
            where: { tenantId: store.tenantId, name: 'Pembelian Stok (Restock)' },
          })) ??
          (await tx.supplier.create({
            data: {
              tenantId: store.tenantId,
              name: 'Pembelian Stok (Restock)',
              contact: '',
            },
          }));

        const purchase = await tx.purchase.create({
          data: {
            tenantId: store.tenantId,
            supplierId: supplier.id,
            date: purchaseDate,
            reference: `RESTOCK-${Date.now().toString(36).toUpperCase()}`,
            status: 'UNPAID',
            totalAmount: lineTotal,
            createdById: actor.id ?? null,
            items: {
              create: {
                tenantId: store.tenantId,
                ingredientId: existing.id,
                quantity: request.body.quantity,
                unit: unit?.name ?? existing.baseUnit,
                unitCost: purchasePrice,
                lineTotal,
              },
            },
          },
        });

        const nextCost = movingAverageCost({
          currentStock: numberValue(current.currentStock),
          currentCost: numberValue(current.costPerBaseUnit),
          incomingQuantity: baseQuantity,
          incomingUnitCost: baseUnitCost,
        });

        await writeIngredientCost({
          client: tx,
          ingredient: {
            id: existing.id,
            tenantId: store.tenantId,
            storeId: store.id,
            name: existing.name,
          },
          oldCost: numberValue(current.costPerBaseUnit),
          newCost: nextCost,
          data: { currentStock: { increment: baseQuantity } },
          source: 'RESTOCK',
          reason: `Restock ${purchase.reference}`,
          actor: { staffId: actor.id ?? null, name: actor.name },
        });

        await tx.stockMovement.create({
          data: {
            tenantId: store.tenantId,
            storeId: store.id,
            ingredientId: existing.id,
            purchaseId: purchase.id,
            type: 'PURCHASE',
            quantity: baseQuantity,
            unitCost: baseUnitCost,
            isPhysical: true,
            reference: purchase.reference ?? '-',
            reason: request.body.note,
            actorStaffId: actor.id ?? null,
            actorName: actor.name,
          },
        });

        return tx.ingredient.findUniqueOrThrow({
          where: { id: existing.id },
          include: { units: { orderBy: { name: 'asc' } } },
        });
      });

      await writeAudit(
        actor,
        `Stok masuk ${ingredient.name} +${baseQuantity} ${ingredient.baseUnit}`,
        'ingredient',
        ingredient.id,
      );

      return success(serializeIngredient(ingredient));
    },
  );

  app.post(
    '/ingredients/:id/adjustment',
    {
      preHandler: [app.requirePermission('manage_stock')],
      schema: {
        tags: ['Ingredients'],
        summary: 'Penyesuaian stok fisik',
        security: [{ bearerAuth: [] }],
        params: ingredientIdParamSchema,
        body: adjustmentIngredientSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const actor = actorFromUser(request.user);
      const existing = await loadIngredient(store.id, request.params.id);
      const reserved = numberValue(existing.reservedStock);

      if (request.body.newPhysicalStock < reserved) {
        throw badRequest(
          `Hitungan fisik tidak boleh di bawah stok yang sedang dicadangkan (${reserved} ${existing.baseUnit}).`,
        );
      }

      const current = numberValue(existing.currentStock);
      const delta = request.body.newPhysicalStock - current;

      if (Math.abs(delta) < 1e-9) {
        throw conflict('Tidak ada selisih dari stok saat ini.');
      }

      const ingredient = await prisma.$transaction(async (tx) => {
        await tx.ingredient.update({
          where: { id: existing.id },
          data: { currentStock: request.body.newPhysicalStock },
        });

        await tx.stockMovement.create({
          data: {
            tenantId: store.tenantId,
            storeId: store.id,
            ingredientId: existing.id,
            type: 'ADJUSTMENT',
            quantity: delta,
            isPhysical: true,
            reference: '-',
            reason: request.body.reason,
            actorStaffId: actor.id ?? null,
            actorName: actor.name,
          },
        });

        return tx.ingredient.findUniqueOrThrow({
          where: { id: existing.id },
          include: { units: { orderBy: { name: 'asc' } } },
        });
      });

      await writeAudit(
        actor,
        `Penyesuaian ${ingredient.name} ${delta > 0 ? '+' : ''}${delta} ${ingredient.baseUnit}`,
        'ingredient',
        ingredient.id,
      );

      return success(serializeIngredient(ingredient));
    },
  );

  app.post(
    '/ingredients/:id/waste',
    {
      preHandler: [app.requirePermission('manage_stock')],
      schema: {
        tags: ['Ingredients'],
        summary: 'Catat waste',
        security: [{ bearerAuth: [] }],
        params: ingredientIdParamSchema,
        body: wasteIngredientSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const actor = actorFromUser(request.user);
      const existing = await loadIngredient(store.id, request.params.id);
      const available = numberValue(existing.currentStock) - numberValue(existing.reservedStock);

      if (request.body.quantity > available + 1e-9) {
        throw badRequest(
          `Jumlah melebihi stok tersedia (${Math.max(0, available)} ${existing.baseUnit}).`,
        );
      }

      const ingredient = await prisma.$transaction(async (tx) => {
        await tx.ingredient.update({
          where: { id: existing.id },
          data: { currentStock: { decrement: request.body.quantity } },
        });

        await tx.stockMovement.create({
          data: {
            tenantId: store.tenantId,
            storeId: store.id,
            ingredientId: existing.id,
            type: 'WASTE',
            quantity: -request.body.quantity,
            isPhysical: true,
            reference: '-',
            reason: request.body.note
              ? `${request.body.reason}: ${request.body.note}`
              : request.body.reason,
            actorStaffId: actor.id ?? null,
            actorName: actor.name,
          },
        });

        return tx.ingredient.findUniqueOrThrow({
          where: { id: existing.id },
          include: { units: { orderBy: { name: 'asc' } } },
        });
      });

      await writeAudit(
        actor,
        `Waste ${ingredient.name} -${request.body.quantity} ${ingredient.baseUnit}`,
        'ingredient',
        ingredient.id,
      );

      return success(serializeIngredient(ingredient));
    },
  );

  app.get(
    '/ingredients/:id/units',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Ingredients'],
        summary: 'Daftar satuan pembelian bahan',
        security: [{ bearerAuth: [] }],
        params: ingredientIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const ingredient = await loadIngredient(store.id, request.params.id);
      return success(
        ingredient.units.map((unit) => ({
          id: unit.id,
          name: unit.name,
          conversionFactor: numberValue(unit.conversionFactor),
        })),
      );
    },
  );

  app.post(
    '/ingredients/:id/units',
    {
      preHandler: [app.requirePermission('manage_stock')],
      schema: {
        tags: ['Ingredients'],
        summary: 'Tambah satuan pembelian bahan',
        security: [{ bearerAuth: [] }],
        params: ingredientIdParamSchema,
        body: createIngredientUnitSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const ingredient = await loadIngredient(store.id, request.params.id);
      const unit = await prisma.ingredientUnit.create({
        data: {
          tenantId: store.tenantId,
          ingredientId: ingredient.id,
          name: request.body.name,
          conversionFactor: request.body.conversionFactor,
        },
      });

      return success({
        id: unit.id,
        name: unit.name,
        conversionFactor: numberValue(unit.conversionFactor),
      });
    },
  );

  app.delete(
    '/ingredients/:id/units/:unitId',
    {
      preHandler: [app.requirePermission('manage_stock')],
      schema: {
        tags: ['Ingredients'],
        summary: 'Hapus satuan pembelian bahan',
        security: [{ bearerAuth: [] }],
        params: ingredientUnitParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const ingredient = await loadIngredient(store.id, request.params.id);
      const unit = ingredient.units.find((item) => item.id === request.params.unitId);

      if (!unit) {
        throw notFound('Satuan pembelian tidak ditemukan.');
      }

      await prisma.ingredientUnit.delete({ where: { id: unit.id } });
      return success({ id: unit.id });
    },
  );

  app.get(
    '/stock-movements',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Ingredients'],
        summary: 'Riwayat mutasi stok',
        security: [{ bearerAuth: [] }],
        querystring: stockMovementListQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const { page, limit, ingredientId, type, from, to } = request.query;
      const range = localDateRange(from, to, timezone);

      const where = {
        storeId: store.id,
        ...(ingredientId ? { ingredientId } : {}),
        ...(type ? { type } : {}),
        ...(range.gte || range.lt
          ? {
              createdAt: {
                ...(range.gte ? { gte: range.gte } : {}),
                ...(range.lt ? { lt: range.lt } : {}),
              },
            }
          : {}),
      };

      const [total, movements] = await Promise.all([
        prisma.stockMovement.count({ where }),
        prisma.stockMovement.findMany({
          where,
          include: { ingredient: true },
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);

      return success(movements.map(serializeMovement), {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      });
    },
  );
}
