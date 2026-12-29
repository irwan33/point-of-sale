import {
  ORDER_CHANNEL_LABELS,
  PAYMENT_METHOD_LABELS,
  dailyClosingQuerySchema,
  STOCK_MOVEMENT_TYPE_LABELS,
  dateRangeQuerySchema,
  topProductsQuerySchema,
  type OrderChannel,
} from '@pos/shared';

import { success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { numberValue } from '../../lib/serialization';
import { salesValue } from '../../lib/shipping';
import { getStoreContext, getStoreTimezone } from '../../lib/store';
import { localDateRange, localDateString } from '../../lib/time';
import type { AppInstance } from '../../types';

function dateRangeFilter(
  from: string | undefined,
  to: string | undefined,
  timezone: ReturnType<typeof getStoreTimezone>,
) {
  const range = localDateRange(from, to, timezone);

  if (!range.gte && !range.lt) {
    return {};
  }

  return {
    createdAt: {
      ...(range.gte ? { gte: range.gte } : {}),
      ...(range.lt ? { lt: range.lt } : {}),
    },
  };
}

export async function reportRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/reports/summary',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Reports'],
        summary: 'Ringkasan penjualan dan HPP',
        security: [{ bearerAuth: [] }],
        querystring: dateRangeQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const channel = request.query.channel;
      const orders = await prisma.order.findMany({
        where: {
          storeId: store.id,
          status: { not: 'CANCELLED' },
          ...(channel ? { channel } : {}),
          ...dateRangeFilter(request.query.from, request.query.to, timezone),
        },
        select: {
          total: true,
          shippingAmount: true,
          hppAmount: true,
          confirmedAt: true,
        },
      });

      const confirmed = orders.filter((order) => order.confirmedAt !== null);
      // Ongkir titipan kurir bukan penjualan.
      const revenue = confirmed.reduce((total, order) => total + salesValue(order), 0);
      const hpp = confirmed.reduce((total, order) => total + numberValue(order.hppAmount), 0);

      return success({
        orderCount: orders.length,
        confirmedCount: confirmed.length,
        revenue,
        hpp,
        grossProfit: revenue - hpp,
      });
    },
  );

  app.get(
    '/reports/sales-by-channel',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Reports'],
        summary: 'Penjualan per kanal',
        security: [{ bearerAuth: [] }],
        querystring: dateRangeQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const orders = await prisma.order.findMany({
        where: {
          storeId: store.id,
          status: { not: 'CANCELLED' },
          ...(request.query.channel ? { channel: request.query.channel } : {}),
          ...dateRangeFilter(request.query.from, request.query.to, timezone),
        },
        select: {
          channel: true,
          total: true,
          shippingAmount: true,
          paymentStatus: true,
        },
      });

      const channels: OrderChannel[] = ['POS', 'TABLE_QR', 'WEBSITE'];
      return success(
        channels.map((channel) => {
          const channelOrders = orders.filter((order) => order.channel === channel);
          return {
            channel,
            channelLabel: ORDER_CHANNEL_LABELS[channel],
            orderCount: channelOrders.length,
            total: channelOrders.reduce((total, order) => total + salesValue(order), 0),
            paidTotal: channelOrders
              .filter((order) => order.paymentStatus === 'PAID')
              .reduce((total, order) => total + salesValue(order), 0),
          };
        }),
      );
    },
  );

  app.get(
    '/reports/daily-closing',
    {
      preHandler: [app.requirePermission('view_daily_closing')],
      schema: {
        tags: ['Reports'],
        summary: 'Closing harian: penjualan per item per metode bayar',
        security: [{ bearerAuth: [] }],
        querystring: dailyClosingQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const date = request.query.date ?? localDateString(new Date(), timezone);
      // Sama dengan omzet Beranda: pesanan lunas yang dibuat pada tanggal itu.
      const orders = await prisma.order.findMany({
        where: {
          storeId: store.id,
          paymentStatus: 'PAID',
          status: { not: 'CANCELLED' },
          ...dateRangeFilter(date, date, timezone),
        },
        select: {
          total: true,
          shippingAmount: true,
          paymentMethod: true,
          items: {
            select: {
              nameSnapshot: true,
              unitPrice: true,
              quantity: true,
              lineTotal: true,
              product: { select: { imageUrl: true, category: { select: { name: true } } } },
            },
          },
        },
      });

      const dayOrders = { storeId: store.id, status: { not: 'CANCELLED' as const }, ...dateRangeFilter(date, date, timezone) };
      const [unpaidCount, firstOrder] = await Promise.all([
        prisma.order.count({ where: { ...dayOrders, paymentStatus: 'UNPAID' } }),
        prisma.order.findFirst({ where: dayOrders, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
      ]);

      const methodKeys = ['QRIS', 'CASH', 'CARD', 'COMPLIMENT'] as const;
      type MethodKey = (typeof methodKeys)[number];
      const emptyCells = () =>
        Object.fromEntries(methodKeys.map((key) => [key, { amount: 0, quantity: 0 }])) as Record<
          MethodKey,
          { amount: number; quantity: number }
        >;
      const methods = Object.fromEntries(
        methodKeys.map((key) => [key, { amount: 0, items: 0, transactions: 0 }]),
      ) as Record<MethodKey, { amount: number; items: number; transactions: number }>;
      let shippingAmount = 0;
      const items = new Map<
        string,
        { name: string; category: string; unitPrice: number; imageUrl: string; cells: ReturnType<typeof emptyCells> }
      >();

      for (const order of orders) {
        // Pesanan lunas tanpa metode tercatat dihitung tunai, karena kasir menerimanya di laci.
        const method: MethodKey =
          order.paymentMethod && order.paymentMethod !== 'UNPAID' ? order.paymentMethod : 'CASH';
        // amount = penjualan; ongkir (titipan kurir) dijumlah terpisah, bukan penjualan.
        methods[method].amount += salesValue(order);
        shippingAmount += numberValue(order.shippingAmount);
        methods[method].transactions += 1;
        for (const item of order.items) {
          const row = items.get(item.nameSnapshot) ?? {
            name: item.nameSnapshot,
            unitPrice: numberValue(item.unitPrice),
            category: item.product?.category.name ?? 'Lainnya',
            imageUrl: item.product?.imageUrl ?? '',
            cells: emptyCells(),
          };
          row.cells[method].amount += numberValue(item.lineTotal);
          row.cells[method].quantity += item.quantity;
          methods[method].items += item.quantity;
          items.set(item.nameSnapshot, row);
        }
      }

      const rows = [...items.values()]
        .map((row) => {
          const cells = Object.values(row.cells);
          return {
            ...row,
            quantity: cells.reduce((sum, cell) => sum + cell.quantity, 0),
            subtotal: cells.reduce((sum, cell) => sum + cell.amount, 0),
          };
        })
        .sort((a, b) => b.subtotal - a.subtotal);
      const totalAmount = methodKeys.reduce((sum, key) => sum + methods[key].amount, 0);

      return success({
        date,
        totalAmount,
        shippingAmount,
        transactions: orders.length,
        unpaidCount,
        firstOrderAt: firstOrder?.createdAt.toISOString() ?? null,
        items: rows.reduce((sum, row) => sum + row.quantity, 0),
        // Selisih total pesanan dan jumlah baris item: diskon pesanan.
        adjustment: totalAmount - rows.reduce((sum, row) => sum + row.subtotal, 0),
        methods: methodKeys.map((key) => ({ method: key, label: PAYMENT_METHOD_LABELS[key], ...methods[key] })),
        rows,
      });
    },
  );

  app.get(
    '/reports/top-products',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Reports'],
        summary: 'Produk terlaris',
        security: [{ bearerAuth: [] }],
        querystring: topProductsQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const orders = await prisma.order.findMany({
        where: {
          storeId: store.id,
          status: { not: 'CANCELLED' },
          ...(request.query.channel ? { channel: request.query.channel } : {}),
          ...dateRangeFilter(request.query.from, request.query.to, timezone),
        },
        select: {
          items: {
            select: {
              nameSnapshot: true,
              quantity: true,
              lineTotal: true,
              product: { select: { imageUrl: true } },
            },
          },
        },
      });

      const totals = new Map<string, { quantity: number; revenue: number; imageUrl: string }>();
      for (const order of orders) {
        for (const item of order.items) {
          const current = totals.get(item.nameSnapshot) ?? { quantity: 0, revenue: 0, imageUrl: '' };
          current.quantity += item.quantity;
          current.revenue += numberValue(item.lineTotal);
          current.imageUrl ||= item.product?.imageUrl ?? '';
          totals.set(item.nameSnapshot, current);
        }
      }

      return success(
        [...totals.entries()]
          .sort((a, b) => b[1].quantity - a[1].quantity)
          .slice(0, request.query.limit)
          .map(([name, total]) => ({ name, ...total })),
      );
    },
  );

  app.get(
    '/reports/waste',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Reports'],
        summary: 'Waste dan penyesuaian stok',
        security: [{ bearerAuth: [] }],
        querystring: dateRangeQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const movements = await prisma.stockMovement.findMany({
        where: {
          storeId: store.id,
          type: { in: ['WASTE', 'ADJUSTMENT', 'REVERSAL'] },
          ...dateRangeFilter(request.query.from, request.query.to, timezone),
        },
        include: { ingredient: true },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });

      return success(
        movements.map((movement) => ({
          id: movement.id,
          ingredientId: movement.ingredientId,
          ingredientName: movement.ingredient.name,
          baseUnit: movement.ingredient.baseUnit,
          type: movement.type,
          typeLabel: STOCK_MOVEMENT_TYPE_LABELS[movement.type],
          quantity: numberValue(movement.quantity),
          reason: movement.reason,
          actorName: movement.actorName,
          createdAt: movement.createdAt.toISOString(),
        })),
      );
    },
  );

  app.get(
    '/reports/ingredient-usage',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Reports'],
        summary: 'Pemakaian bahan',
        security: [{ bearerAuth: [] }],
        querystring: dateRangeQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const grouped = await prisma.stockMovement.groupBy({
        by: ['ingredientId'],
        where: {
          storeId: store.id,
          type: 'CONSUMPTION',
          ...dateRangeFilter(request.query.from, request.query.to, timezone),
        },
        _sum: { quantity: true },
      });

      const ingredients = await prisma.ingredient.findMany({
        where: { storeId: store.id, id: { in: grouped.map((row) => row.ingredientId) } },
        select: { id: true, name: true, baseUnit: true },
      });
      const ingredientMap = new Map(ingredients.map((item) => [item.id, item]));

      return success(
        grouped.map((row) => {
          const ingredient = ingredientMap.get(row.ingredientId);
          return {
            ingredientId: row.ingredientId,
            ingredientName: ingredient?.name ?? 'Tidak diketahui',
            baseUnit: ingredient?.baseUnit ?? '',
            used: Math.abs(numberValue(row._sum.quantity)),
          };
        }),
      );
    },
  );

  app.get(
    '/reports/stock-reconciliation',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Reports'],
        summary: 'Rekonsiliasi stok buku dan fisik',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const store = await getStoreContext();
      const [ingredients, grouped] = await Promise.all([
        prisma.ingredient.findMany({
          where: { storeId: store.id },
          select: { id: true, name: true, baseUnit: true, currentStock: true },
          orderBy: { name: 'asc' },
        }),
        prisma.stockMovement.groupBy({
          by: ['ingredientId'],
          where: {
            storeId: store.id,
            isPhysical: true,
          },
          _sum: { quantity: true },
        }),
      ]);

      const bookMap = new Map(
        grouped.map((row) => [row.ingredientId, numberValue(row._sum.quantity)]),
      );

      return success(
        ingredients.map((ingredient) => {
          const book = bookMap.get(ingredient.id) ?? 0;
          const physical = numberValue(ingredient.currentStock);
          return {
            ingredientId: ingredient.id,
            ingredientName: ingredient.name,
            baseUnit: ingredient.baseUnit,
            book,
            physical,
            status: Math.abs(book - physical) < 1e-6 ? 'OK' : 'DIFF',
          };
        }),
      );
    },
  );
}
