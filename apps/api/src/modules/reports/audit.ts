import { STOCK_MOVEMENT_TYPE_LABELS, TIMEZONE_IANA, type TimezoneCode } from '@pos/shared';
import { z } from 'zod';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { numberValue } from '../../lib/serialization';
import { getStoreContext, getStoreTimezone } from '../../lib/store';
import type { AppInstance } from '../../types';

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[middle] ?? 0);
}

function localDate(value: Date, timezone: TimezoneCode): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: TIMEZONE_IANA[timezone],
  }).format(value);
}

function applyMovement(state: { quantity: number; value: number }, quantity: number, unitCost: number | null, fallbackCost: number) {
  const average = state.quantity > 0 ? state.value / state.quantity : 0;
  if (quantity >= 0) {
    const cost = unitCost ?? fallbackCost;
    state.quantity += quantity;
    state.value += quantity * cost;
  } else {
    const outgoing = Math.abs(quantity);
    const cost = unitCost ?? average;
    state.quantity = Math.max(0, state.quantity - outgoing);
    state.value = Math.max(0, state.value - outgoing * cost);
    if (state.quantity <= 1e-9) {
      state.quantity = 0;
      state.value = 0;
    }
  }
  return state.quantity > 1e-9 ? state.value / state.quantity : 0;
}

export async function auditReportRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/reports/ingredient-cost-audit',
    {
      preHandler: [app.requirePermission('view_reports')],
      schema: {
        tags: ['Reports'],
        summary: 'Audit biaya bahan dan pergerakan stok',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const [ingredients, movements, purchaseItems] = await Promise.all([
        prisma.ingredient.findMany({
          where: { storeId: store.id },
          include: { units: true },
          orderBy: { name: 'asc' },
        }),
        prisma.stockMovement.findMany({
          where: {
            storeId: store.id,
            isPhysical: true,
            type: {
              in: [
                'OPENING',
                'OPENING_BALANCE',
                'PURCHASE',
                'CONSUMPTION',
                'WASTE',
                'ADJUSTMENT',
                'REVERSAL',
              ],
            },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.purchaseItem.findMany({
          where: { tenantId: store.tenantId, purchase: { status: { not: 'VOID' } } },
          select: {
            purchaseId: true,
            ingredientId: true,
            quantity: true,
            unit: true,
            unitCost: true,
            lineTotal: true,
          },
        }),
      ]);

      const purchaseItemMap = new Map(
        purchaseItems.map((item) => [`${item.purchaseId}:${item.ingredientId}`, item]),
      );
      const movementMap = new Map<string, typeof movements>();
      for (const movement of movements) {
        const list = movementMap.get(movement.ingredientId) ?? [];
        list.push(movement);
        movementMap.set(movement.ingredientId, list);
      }

      const byBaseUnit = new Map<string, number[]>();
      for (const ingredient of ingredients) {
        const cost = numberValue(ingredient.costPerBaseUnit);
        const list = byBaseUnit.get(ingredient.baseUnit) ?? [];
        list.push(cost);
        byBaseUnit.set(ingredient.baseUnit, list);
      }

      const auditIngredients = ingredients.map((ingredient) => {
        const state = { quantity: 0, value: 0 };
        const fallbackCost = numberValue(ingredient.costPerBaseUnit);
        const rows = (movementMap.get(ingredient.id) ?? []).map((movement) => {
          const quantity = numberValue(movement.quantity);
          const unitCost =
            movement.unitCost !== null ? numberValue(movement.unitCost) : null;
          const runningAverage = applyMovement(state, quantity, unitCost, fallbackCost);
          const purchase =
            movement.type === 'PURCHASE' && movement.purchaseId
              ? purchaseItemMap.get(`${movement.purchaseId}:${ingredient.id}`)
              : undefined;

          return {
            id: movement.id,
            date: localDate(movement.createdAt, timezone),
            createdAt: movement.createdAt.toISOString(),
            type: movement.type,
            typeLabel: STOCK_MOVEMENT_TYPE_LABELS[movement.type],
            quantity,
            unit: ingredient.baseUnit,
            unitCost,
            value: unitCost === null ? null : quantity * unitCost,
            runningAverage,
            reference: movement.reference,
            reason: movement.reason,
            inputUnit: purchase?.unit ?? null,
            inputQuantity: purchase ? numberValue(purchase.quantity) : null,
            inputUnitCost: purchase ? numberValue(purchase.unitCost) : null,
            inputLineTotal: purchase ? numberValue(purchase.lineTotal) : null,
          };
        });

        const medianCost = median(byBaseUnit.get(ingredient.baseUnit) ?? []);
        const ratio = medianCost > 0 ? numberValue(ingredient.costPerBaseUnit) / medianCost : 0;
        const replayedCost =
          rows.length > 0 ? (rows[rows.length - 1]?.runningAverage ?? fallbackCost) : fallbackCost;
        const costDifference = fallbackCost - replayedCost;
        const minBound =
          ingredient.minCostPerBaseUnit === null
            ? null
            : numberValue(ingredient.minCostPerBaseUnit);
        const maxBound =
          ingredient.maxCostPerBaseUnit === null
            ? null
            : numberValue(ingredient.maxCostPerBaseUnit);
        const outsideBounds =
          (minBound !== null && fallbackCost < minBound - 0.0001) ||
          (maxBound !== null && fallbackCost > maxBound + 0.0001);
        const purchaseSpikes = rows
          .map((row, index) => ({ row, previous: rows[index - 1] }))
          .filter(
            (entry) =>
              entry.row.type === 'PURCHASE' &&
              entry.previous?.type === 'PURCHASE' &&
              entry.row.unitCost !== null &&
              entry.previous.unitCost !== null &&
              entry.previous.unitCost > 0,
          )
          .map((entry) => ({
            date: entry.row.date,
            reference: entry.row.reference,
            previousUnitCost: entry.previous?.unitCost ?? 0,
            unitCost: entry.row.unitCost ?? 0,
            ratio: (entry.row.unitCost ?? 0) / (entry.previous?.unitCost ?? 1),
          }))
          .filter(
            (spike) =>
              (minBound !== null && spike.unitCost < minBound - 0.0001) ||
              (maxBound !== null && spike.unitCost > maxBound + 0.0001) ||
              spike.ratio > 3 ||
              spike.ratio < 1 / 3,
          );

        return {
          id: ingredient.id,
          name: ingredient.name,
          baseUnit: ingredient.baseUnit,
          currentCost: fallbackCost,
          currentStock: numberValue(ingredient.currentStock),
          minCostPerBaseUnit: minBound,
          maxCostPerBaseUnit: maxBound,
          outsideCostBounds: outsideBounds,
          units: ingredient.units.map((unit) => ({
            name: unit.name,
            conversionFactor: numberValue(unit.conversionFactor),
          })),
          medianCost,
          costRatioToMedian: ratio,
          anomaly: ratio > 10 || outsideBounds,
          replayedCost,
          costDifference,
          costMismatch: Math.abs(costDifference) > 0.01,
          purchaseSpikes,
          movements: rows,
        };
      });

      const productsWithoutRecipe = await prisma.product.findMany({
        where: { storeId: store.id, isTracked: true, isActive: true, recipeItems: { none: {} } },
        select: {
          id: true,
          name: true,
          orderItems: { select: { quantity: true, lineTotal: true } },
        },
      });
      const zeroHppOrders = await prisma.order.findMany({
        where: { storeId: store.id, status: { not: 'CANCELLED' }, hppAmount: 0 },
        select: { id: true, orderNo: true, total: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });

      return success({
        generatedAt: new Date().toISOString(),
        timezone,
        ingredients: auditIngredients,
        anomalies: auditIngredients.filter((ingredient) => ingredient.anomaly),
        highestRatio: auditIngredients
          .slice()
          .sort((a, b) => b.costRatioToMedian - a.costRatioToMedian)
          .slice(0, 5)
          .map((ingredient) => ({
            name: ingredient.name,
            baseUnit: ingredient.baseUnit,
            currentCost: ingredient.currentCost,
            medianCost: ingredient.medianCost,
            ratio: ingredient.costRatioToMedian,
          })),
        costMismatches: auditIngredients.filter((ingredient) => ingredient.costMismatch),
        productsWithoutRecipe: productsWithoutRecipe.map((product) => ({
          id: product.id,
          name: product.name,
          orderCount: product.orderItems.reduce((total, item) => total + item.quantity, 0),
          affectedRevenue: product.orderItems.reduce(
            (total, item) => total + numberValue(item.lineTotal),
            0,
          ),
        })),
        zeroHppOrders: zeroHppOrders.map((order) => ({
          id: order.id,
          orderNo: order.orderNo,
          total: numberValue(order.total),
          createdAt: order.createdAt.toISOString(),
        })),
      });
    },
  );

  app.get(
    '/reports/hpp-backfill/dry-run',
    {
      preHandler: [app.requirePermission('view_reports')],
      schema: {
        tags: ['Reports'],
        summary: 'Dry-run backfill HPP historis (tidak menulis data)',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const store = await getStoreContext();
      const [orders, movements, ingredients] = await Promise.all([
        prisma.order.findMany({
          where: { storeId: store.id, status: { not: 'CANCELLED' }, confirmedAt: { not: null } },
          include: {
            ingredientLines: {
              where: { status: 'CONSUMED' },
              select: { ingredientId: true, consumedQuantity: true },
            },
          },
          orderBy: { confirmedAt: 'asc' },
        }),
        prisma.stockMovement.findMany({
          where: {
            storeId: store.id,
            isPhysical: true,
            type: {
              in: [
                'OPENING',
                'OPENING_BALANCE',
                'PURCHASE',
                'CONSUMPTION',
                'WASTE',
                'ADJUSTMENT',
                'REVERSAL',
              ],
            },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.ingredient.findMany({
          where: { storeId: store.id },
          select: { id: true, costPerBaseUnit: true },
        }),
      ]);

      const fallbackCosts = new Map(
        ingredients.map((ingredient) => [ingredient.id, numberValue(ingredient.costPerBaseUnit)]),
      );
      const movementByIngredient = new Map<string, typeof movements>();
      for (const movement of movements) {
        const list = movementByIngredient.get(movement.ingredientId) ?? [];
        list.push(movement);
        movementByIngredient.set(movement.ingredientId, list);
      }

      function averageCostAt(ingredientId: string, date: Date): number {
        const state = { quantity: 0, value: 0 };
        let average = 0;
        for (const movement of movementByIngredient.get(ingredientId) ?? []) {
          if (movement.createdAt > date) break;
          average = applyMovement(
            state,
            numberValue(movement.quantity),
            movement.unitCost !== null ? numberValue(movement.unitCost) : null,
            fallbackCosts.get(ingredientId) ?? 0,
          );
        }
        return average;
      }

      const rows = orders.map((order) => {
        const oldHpp = numberValue(order.hppAmount);
        const newHpp = order.ingredientLines.reduce(
          (total, line) =>
            total +
            numberValue(line.consumedQuantity) *
              averageCostAt(line.ingredientId, order.confirmedAt ?? order.createdAt),
          0,
        );

        return {
          orderId: order.id,
          orderNo: order.orderNo,
          confirmedAt: order.confirmedAt?.toISOString() ?? null,
          oldHpp,
          newHpp,
          difference: newHpp - oldHpp,
        };
      });

      const totalOld = rows.reduce((total, row) => total + row.oldHpp, 0);
      const totalNew = rows.reduce((total, row) => total + row.newHpp, 0);

      return success({
        generatedAt: new Date().toISOString(),
        dryRun: true,
        orders: rows,
        summary: {
          orderCount: rows.length,
          oldHpp: totalOld,
          newHpp: totalNew,
          difference: totalNew - totalOld,
          grossProfitImpact: -(totalNew - totalOld),
          inventoryImpact: 0,
          note: 'Dry-run tidak mengubah data. Eksekusi backfill memerlukan konfirmasi OWNER dan kolom audit HPP lama.',
        },
      });
    },
  );

  app.post(
    '/reports/export-audit',
    {
      preHandler: [app.requirePermission('view_reports')],
      schema: {
        tags: ['Reports'],
        summary: 'Catat ekspor laporan ke audit log',
        security: [{ bearerAuth: [] }],
        body: z.object({
          reportType: z.enum(['income', 'balance', 'cashflow']),
          period: z.string().trim().min(1).max(40),
          asOf: z.string().trim().min(1).max(10),
          format: z.enum(['PDF', 'EXCEL']),
        }),
      },
    },
    async (request) => {
      await writeAudit(
        actorFromUser(request.user),
        `Ekspor laporan ${request.body.reportType} (${request.body.format})`,
        'report_export',
        undefined,
        {
          reportType: request.body.reportType,
          period: request.body.period,
          asOf: request.body.asOf,
          format: request.body.format,
        },
      );
      return success({ logged: true });
    },
  );
}
