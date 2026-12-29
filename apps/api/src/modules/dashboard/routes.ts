import { ACTIVE_ORDER_STATUSES, PAYMENT_METHOD_LABELS, TIMEZONE_IANA } from '@pos/shared';

import { whyProductNotReady } from '../../lib/catalog';
import { getEntitlements } from '../../lib/entitlements';
import { forbidden } from '../../lib/errors';
import { success } from '../../lib/http';
import { prisma, prismaAdmin } from '../../lib/prisma';
import { orderInclude, productInclude } from '../../lib/query-types';
import {
  serializeIngredient,
  serializeOrder,
  serializeOrderSummary,
} from '../../lib/serialization';
import { getStoreContext, getStoreTimezone } from '../../lib/store';
import { addDays, startOfLocalDay, timezoneOffsetMinutes, todayRange, toTimezoneCode } from '../../lib/time';
import type { AppInstance } from '../../types';
import { loadOwnedTenantIds } from '../auth/tenant-picker';


function startOfLocalMonth(
  year: number,
  monthIndex: number,
  timezone: ReturnType<typeof getStoreTimezone>,
): Date {
  const offset = timezoneOffsetMinutes(timezone);
  return new Date(Date.UTC(year, monthIndex, 1) - offset * 60_000);
}

function localDateKey(date: Date, timezone: ReturnType<typeof getStoreTimezone>): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: TIMEZONE_IANA[timezone],
  }).format(date);
}

function dailyLabel(date: Date, timezone: ReturnType<typeof getStoreTimezone>): string {
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    timeZone: TIMEZONE_IANA[timezone],
  }).format(date);
}

function monthlyLabel(year: number, monthIndex: number): string {
  return new Intl.DateTimeFormat('id-ID', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, monthIndex, 1)));
}

export async function dashboardRoutes(app: AppInstance): Promise<void> {
  // Omset hari ini dan bulan ini untuk semua usaha milik pemilik: usaha tempat akun yang sama (tautan identitas) menjadi OWNER aktif.
  app.get(
    '/dashboard/businesses',
    {
      preHandler: [app.authenticate],
      schema: { tags: ['Dashboard'], summary: 'Omset semua usaha milik pemilik', security: [{ bearerAuth: [] }] },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const { tenantId, role } = request.user;
      if (role !== 'OWNER') throw forbidden('Ringkasan semua usaha hanya untuk pemilik.');
      const tenantIds = await loadOwnedTenantIds(request.user);
      const tenants = await prismaAdmin.tenant.findMany({
        where: { id: { in: tenantIds } },
        select: { id: true, slug: true, name: true, stores: { where: { isActive: true }, select: { id: true, timezone: true } } },
      });
      const now = new Date();
      const businesses = await Promise.all(
        tenants.map(async (tenant) => {
          let revenueToday = 0;
          let revenueMonth = 0;
          let paidToday = 0;
          for (const store of tenant.stores) {
            const timezone = toTimezoneCode(store.timezone);
            const today = todayRange(timezone, now);
            const shifted = new Date(now.getTime() + timezoneOffsetMinutes(timezone) * 60_000);
            const monthStart = startOfLocalMonth(shifted.getUTCFullYear(), shifted.getUTCMonth(), timezone);
            const paid = { storeId: store.id, paymentStatus: 'PAID', status: { not: 'CANCELLED' } } as const;
            const [day, month] = await Promise.all([
              prismaAdmin.order.aggregate({ where: { ...paid, createdAt: today }, _sum: { total: true, shippingAmount: true }, _count: true }),
              prismaAdmin.order.aggregate({ where: { ...paid, createdAt: { gte: monthStart, lt: today.lt } }, _sum: { total: true, shippingAmount: true } }),
            ]);
            // Ongkir titipan kurir bukan penjualan.
            revenueToday += Number(day._sum.total ?? 0) - Number(day._sum.shippingAmount ?? 0);
            paidToday += day._count;
            revenueMonth += Number(month._sum.total ?? 0) - Number(month._sum.shippingAmount ?? 0);
          }
          return { slug: tenant.slug, name: tenant.name, current: tenant.id === tenantId, outlets: tenant.stores.length, revenueToday, revenueMonth, paidToday };
        }),
      );
      businesses.sort((a, b) => Number(b.current) - Number(a.current) || a.name.localeCompare(b.name, 'id'));
      return success({
        totalToday: businesses.reduce((sum, item) => sum + item.revenueToday, 0),
        totalMonth: businesses.reduce((sum, item) => sum + item.revenueMonth, 0),
        businesses,
      });
    },
  );

  app.get(
    '/dashboard',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Dashboard'],
        summary: 'Ringkasan beranda staf',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const range = todayRange(timezone);

      const [activeOrders, paidToday, ingredients, products, serviceRequests] = await Promise.all([
        prisma.order.findMany({
          where: {
            storeId: store.id,
            status: { in: [...ACTIVE_ORDER_STATUSES] },
          },
          include: orderInclude,
          orderBy: { createdAt: 'asc' },
        }),
        prisma.order.findMany({
          where: {
            storeId: store.id,
            paymentStatus: 'PAID',
            status: { not: 'CANCELLED' },
            createdAt: range,
          },
          select: { total: true, shippingAmount: true, paymentMethod: true },
        }),
        prisma.ingredient.findMany({
          where: { storeId: store.id, isActive: true },
          include: { units: { orderBy: { name: 'asc' } } },
          orderBy: { name: 'asc' },
        }),
        prisma.product.findMany({
          where: { storeId: store.id, isActive: true },
          include: productInclude,
          orderBy: { name: 'asc' },
        }),
        prisma.serviceRequest.findMany({
          where: {
            status: 'PENDING',
            table: { storeId: store.id },
          },
          include: { table: true },
          orderBy: { createdAt: 'asc' },
        }),
      ]);

      // Tanpa Inventori (BASIC): tidak ada stok menipis; "produk tidak siap" = produk tanpa HPP manual.
      const inventory = (await getEntitlements(store.tenantId)).features.inv;
      const lowIngredients = inventory
        ? ingredients
            .map(serializeIngredient)
            .filter((ingredient) => ingredient.available <= ingredient.minStock)
        : [];

      const badProducts = products
        .map((product) => {
          const reason = inventory
            ? whyProductNotReady(product)
            : product.costPrice === null
              ? 'HPP belum diisi.'
              : '';
          return reason
            ? {
                id: product.id,
                name: product.name,
                categoryName: product.category.name,
                reason,
              }
            : null;
        })
        .filter((product): product is NonNullable<typeof product> => product !== null);

      const pendingOrders = activeOrders.filter((order) => order.status === 'PENDING_CONFIRMATION');

      const revenueToday = paidToday.reduce((total, order) => total + Number(order.total) - Number(order.shippingAmount), 0);
      const methodCounts = new Map<string, number>();
      for (const order of paidToday) {
        const method = order.paymentMethod ?? 'UNPAID';
        methodCounts.set(method, (methodCounts.get(method) ?? 0) + 1);
      }
      const paymentMethods = [...methodCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([method, count]) => ({
          method,
          label: PAYMENT_METHOD_LABELS[method as keyof typeof PAYMENT_METHOD_LABELS],
          count,
        }));

      return success({
        kpis: {
          revenueToday,
          paidCount: paidToday.length,
          activeOrders: activeOrders.length,
          badProducts: badProducts.length,
          paymentMethods,
        },
        activeOrders: activeOrders.map(serializeOrderSummary),
        pendingOrders: pendingOrders.map((order) =>
          serializeOrder(order, {
            reservationMinutes: store.settings?.reservationMinutes,
          }),
        ),
        lowIngredients,
        badProducts,
        serviceRequests: serviceRequests.map((request) => ({
          id: request.id,
          tableId: request.tableId,
          tableName: request.table.name,
          type: request.type,
          typeLabel: request.type === 'BILL' ? 'Minta bill' : 'Panggil pelayan',
          createdAt: request.createdAt.toISOString(),
        })),
      });
    },
  );
  app.get(
    '/dashboard/revenue',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Dashboard'],
        summary: 'Tren omset harian dan bulanan',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const now = new Date();
      const offset = timezoneOffsetMinutes(timezone);
      const shiftedNow = new Date(now.getTime() + offset * 60_000);
      const today = startOfLocalDay(now, timezone);
      const dailyStart = addDays(today, -13);
      const tomorrow = addDays(today, 1);

      const currentYear = shiftedNow.getUTCFullYear();
      const currentMonth = shiftedNow.getUTCMonth();
      const monthlyStart = startOfLocalMonth(currentYear, currentMonth - 5, timezone);
      const monthlyEnd = startOfLocalMonth(currentYear, currentMonth + 1, timezone);

      const [dailyOrders, monthlyOrders] = await Promise.all([
        prisma.order.findMany({
          where: {
            storeId: store.id,
            paymentStatus: 'PAID',
            status: { not: 'CANCELLED' },
            createdAt: { gte: dailyStart, lt: tomorrow },
          },
          select: { total: true, shippingAmount: true, createdAt: true },
        }),
        prisma.order.findMany({
          where: {
            storeId: store.id,
            paymentStatus: 'PAID',
            status: { not: 'CANCELLED' },
            createdAt: { gte: monthlyStart, lt: monthlyEnd },
          },
          select: { total: true, shippingAmount: true, createdAt: true },
        }),
      ]);

      const dailyBuckets = new Map<string, { revenue: number; orderCount: number }>();
      for (let index = 0; index < 14; index += 1) {
        const day = addDays(dailyStart, index);
        dailyBuckets.set(localDateKey(day, timezone), { revenue: 0, orderCount: 0 });
      }
      for (const order of dailyOrders) {
        const key = localDateKey(order.createdAt, timezone);
        const bucket = dailyBuckets.get(key);
        if (bucket) {
          bucket.revenue += Number(order.total) - Number(order.shippingAmount);
          bucket.orderCount += 1;
        }
      }

      const daily = Array.from({ length: 14 }, (_, index) => {
        const day = addDays(dailyStart, index);
        const key = localDateKey(day, timezone);
        const bucket = dailyBuckets.get(key) ?? { revenue: 0, orderCount: 0 };
        return {
          key,
          label: dailyLabel(day, timezone),
          revenue: bucket.revenue,
          orderCount: bucket.orderCount,
        };
      });

      const monthlyBuckets = new Map<string, { revenue: number; orderCount: number }>();
      const monthKeys: Array<{ key: string; year: number; month: number }> = [];
      for (let index = 5; index >= 0; index -= 1) {
        const normalized = new Date(Date.UTC(currentYear, currentMonth - index, 1));
        const year = normalized.getUTCFullYear();
        const month = normalized.getUTCMonth();
        const key = `${year}-${String(month + 1).padStart(2, '0')}`;
        monthlyBuckets.set(key, { revenue: 0, orderCount: 0 });
        monthKeys.push({ key, year, month });
      }
      for (const order of monthlyOrders) {
        const shifted = new Date(order.createdAt.getTime() + offset * 60_000);
        const key = `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
        const bucket = monthlyBuckets.get(key);
        if (bucket) {
          bucket.revenue += Number(order.total) - Number(order.shippingAmount);
          bucket.orderCount += 1;
        }
      }

      const monthly = monthKeys.map(({ key, year, month }) => {
        const bucket = monthlyBuckets.get(key) ?? { revenue: 0, orderCount: 0 };
        return {
          key,
          label: monthlyLabel(year, month),
          revenue: bucket.revenue,
          orderCount: bucket.orderCount,
        };
      });

      return success({
        daily,
        monthly,
        totalToday: daily[daily.length - 1]?.revenue ?? 0,
        totalMonth: monthly[monthly.length - 1]?.revenue ?? 0,
        paidToday: daily[daily.length - 1]?.orderCount ?? 0,
      });
    },
  );

}
