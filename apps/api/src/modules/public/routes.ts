import {
  STAFF_ROLE_LABELS,
  TABLE_AREA_LABELS,
  publicCreateOrderSchema,
  publicOrderLookupQuerySchema,
  publicOrderPaySchema,
  publicServiceRequestSchema,
  publicSessionSchema,
} from '@pos/shared';
import { z } from 'zod';

import { badRequest, conflict, notFound } from '../../lib/errors';
import { assertFeature, assertTenantWritable, getEntitlements } from '../../lib/entitlements';
import { success } from '../../lib/http';
import { cancelOrder, createOrder, recordPayment } from '../../lib/order-service';
import { prisma } from '../../lib/prisma';
import { notifyServiceRequest } from '../../lib/push';
import { orderInclude, productInclude } from '../../lib/query-types';
import { serializeProductPublic } from '../../lib/catalog';
import { serializeOrderPublic, serializePublicStore } from '../../lib/serialization';
import { assertChannelEnabled, assertStoreOpen, getStoreContext } from '../../lib/store';
import { getTenantContext, setTenantContext } from '../../lib/tenant-context';
import type { AppInstance } from '../../types';

const tableTokenParamSchema = z.object({
  token: z.string().trim().min(8).max(128),
});

const publicMenuQuerySchema = z.object({
  channel: z.enum(['QR', 'WEB']).default('WEB'),
  token: z.string().trim().min(8).max(128).optional(),
});

async function resolveTableByToken(token: string) {
  const tableToken = await prisma.tableToken.findUnique({
    where: { token },
    include: { table: true },
  });

  if (!tableToken || tableToken.revokedAt || !tableToken.table.isActive) {
    throw notFound('Kode QR tidak aktif atau sudah diganti.');
  }

  setTenantContext({
    tenantId: tableToken.table.tenantId,
    source: 'table',
  });

  return tableToken.table;
}

async function ensureOpenSession(tableId: string, tenantId: string) {
  const existing = await prisma.tableSession.findFirst({
    where: { tableId, status: 'OPEN' },
    orderBy: { startedAt: 'desc' },
  });

  if (existing) {
    return existing;
  }

  return prisma.tableSession.create({
    data: { tenantId, tableId, status: 'OPEN' },
  });
}

async function findLatestSession(tableId: string) {
  return prisma.tableSession.findFirst({
    where: { tableId },
    orderBy: { startedAt: 'desc' },
  });
}

async function assertOrderAccess(
  order: { tableId: string | null; tableSessionId: string | null },
  query: { token?: string; sessionId?: string },
): Promise<void> {
  if (query.sessionId && order.tableSessionId === query.sessionId) {
    return;
  }

  if (query.token) {
    const table = await resolveTableByToken(query.token);
    if (order.tableId === table.id) {
      return;
    }
  }

  throw notFound('Pesanan tidak ditemukan.');
}

export async function publicRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/public/staff',
    {
      schema: {
        tags: ['Public'],
        summary: 'Daftar staf aktif untuk gate login',
      },
    },
    async () => {
      const tenantSlug = getTenantContext()?.tenantSlug;
      if (!tenantSlug) {
        throw badRequest('Akses publik harus melalui subdomain tenant.');
      }

      const tenant = await prisma.tenant.findUnique({
        where: { slug: tenantSlug },
        select: { id: true },
      });

      if (!tenant) {
        return success([]);
      }

      const staff = await prisma.staff.findMany({
        where: { tenantId: tenant.id, isActive: true },
        select: { id: true, name: true, role: true },
        orderBy: { name: 'asc' },
      });

      return success(
        staff.map((member) => ({
          id: member.id,
          name: member.name,
          role: member.role,
          roleLabel: STAFF_ROLE_LABELS[member.role],
        })),
      );
    },
  );

  app.get(
    '/public/store',
    {
      schema: {
        tags: ['Public'],
        summary: 'Profil toko dan meja aktif untuk pelanggan',
      },
    },
    async () => {
      const store = await getStoreContext();
      const tables = await prisma.table.findMany({
        where: { storeId: store.id, isActive: true },
        select: { id: true, name: true, area: true },
        orderBy: { name: 'asc' },
      });

      return success({
        store: serializePublicStore(store),
        tables: tables.map((table) => ({
          id: table.id,
          name: table.name,
          area: table.area,
          areaLabel: TABLE_AREA_LABELS[table.area],
        })),
      });
    },
  );

  app.get(
    '/public/table-context/:token',
    {
      schema: {
        tags: ['Public'],
        summary: 'Validasi token QR meja',
        params: tableTokenParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const entitlements = await getEntitlements(store.tenantId);
      assertFeature(entitlements, 'qr');
      const table = await resolveTableByToken(request.params.token);
      const session = await prisma.tableSession.findFirst({
        where: { tableId: table.id, status: 'OPEN' },
        orderBy: { startedAt: 'desc' },
      });

      return success({
        store: serializePublicStore(store),
        table: {
          id: table.id,
          name: table.name,
          area: table.area,
          areaLabel: TABLE_AREA_LABELS[table.area],
        },
        session: session
          ? {
              id: session.id,
              startedAt: session.startedAt.toISOString(),
            }
          : null,
      });
    },
  );

  app.get(
    '/public/menu',
    {
      schema: {
        tags: ['Public'],
        summary: 'Menu untuk QR meja atau website',
        querystring: publicMenuQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const channel = request.query.channel;
      const entitlements = await getEntitlements(store.tenantId);

      assertFeature(entitlements, channel === 'QR' ? 'qr' : 'web');
      assertChannelEnabled(store, channel);
      assertStoreOpen(store);

      let table: {
        id: string;
        name: string;
        area: 'INDOOR' | 'OUTDOOR';
      } | null = null;
      let session: { id: string; startedAt: Date } | null = null;

      if (channel === 'QR') {
        if (!request.query.token) {
          throw badRequest('Token QR meja wajib diisi.');
        }

        const resolved = await resolveTableByToken(request.query.token);
        table = {
          id: resolved.id,
          name: resolved.name,
          area: resolved.area,
        };
        session = await prisma.tableSession.findFirst({
          where: { tableId: resolved.id, status: 'OPEN' },
          orderBy: { startedAt: 'desc' },
          select: { id: true, startedAt: true },
        });
      }

      const productChannel = channel === 'QR' ? 'QR' : 'WEB';
      const products = await prisma.product.findMany({
        where: {
          storeId: store.id,
          isActive: true,
          channels: {
            some: {
              channel: productChannel,
              isPublished: true,
            },
          },
        },
        include: productInclude,
        orderBy: [{ category: { sortOrder: 'asc' } }, { name: 'asc' }],
      });

      const serialized = products
        .map((product) => serializeProductPublic(product, entitlements.features))
        .filter((product) => product.stockStatus !== 'SETUP');

      const categoryMap = new Map<string, { id: string; name: string; productCount: number }>();

      for (const product of serialized) {
        const existing = categoryMap.get(product.category.id);
        if (existing) {
          existing.productCount += 1;
        } else {
          categoryMap.set(product.category.id, {
            id: product.category.id,
            name: product.category.name,
            productCount: 1,
          });
        }
      }

      return success({
        store: serializePublicStore(store),
        channel,
        table: table
          ? {
              ...table,
              areaLabel: TABLE_AREA_LABELS[table.area],
            }
          : null,
        session: session
          ? {
              id: session.id,
              startedAt: session.startedAt.toISOString(),
            }
          : null,
        categories: [...categoryMap.values()],
        products: serialized,
      });
    },
  );

  app.post(
    '/public/sessions',
    {
      schema: {
        tags: ['Public'],
        summary: 'Buat atau ambil sesi meja',
        body: publicSessionSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const entitlements = await getEntitlements(store.tenantId);
      assertFeature(entitlements, 'qr');
      assertTenantWritable(entitlements);
      assertChannelEnabled(store, 'QR');
      assertStoreOpen(store);

      const table = await resolveTableByToken(request.body.tableToken);
      const session = await ensureOpenSession(table.id, table.tenantId);

      return success({
        id: session.id,
        tableId: table.id,
        tableName: table.name,
        status: session.status,
        startedAt: session.startedAt.toISOString(),
      });
    },
  );

  app.post(
    '/public/orders',
    {
      schema: {
        tags: ['Public'],
        summary: 'Buat pesanan pelanggan',
        body: publicCreateOrderSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const entitlements = await getEntitlements(store.tenantId);
      assertFeature(entitlements, request.body.channel === 'TABLE_QR' ? 'qr' : 'web');
      assertTenantWritable(entitlements);
      assertStoreOpen(store);

      let tableId: string;
      let tableSessionId: string;

      if (request.body.channel === 'TABLE_QR') {
        assertChannelEnabled(store, 'QR');
        const token = request.body.tableToken;
        if (!token) {
          throw badRequest('Token QR meja wajib diisi.');
        }

        const table = await resolveTableByToken(token);
        const session = await ensureOpenSession(table.id, table.tenantId);
        tableId = table.id;
        tableSessionId = session.id;
      } else {
        assertChannelEnabled(store, 'WEB');
        if (!request.body.tableId) {
          throw badRequest('Nomor meja wajib dipilih.');
        }

        const table = await prisma.table.findFirst({
          where: {
            id: request.body.tableId,
            storeId: store.id,
            isActive: true,
          },
        });

        if (!table) {
          throw badRequest('Nomor meja tidak valid.');
        }

        const session = await ensureOpenSession(table.id, table.tenantId);
        tableId = table.id;
        tableSessionId = session.id;
      }

      const pendingCount = await prisma.order.count({
        where: {
          tableSessionId,
          status: 'PENDING_CONFIRMATION',
        },
      });

      if (pendingCount >= (store.settings?.maxPendingPerTable ?? 3)) {
        throw conflict('Terlalu banyak pesanan menunggu konfirmasi. Mohon tunggu konfirmasi staf.');
      }

      const requestedMode = request.body.paymentMode;
      const effectiveMode =
        store.settings?.qrPaymentMode === 'NOW'
          ? 'NOW'
          : store.settings?.qrPaymentMode === 'CASHIER'
            ? 'CASHIER'
            : requestedMode;

      const result = await createOrder({
        store,
        channel: request.body.channel,
        type: 'DINE_IN',
        tableId,
        tableSessionId,
        customer: request.body.customer ?? null,
        note: request.body.note,
        discountPercent: 0,
        paymentMethod: effectiveMode === 'NOW' ? 'QRIS' : 'UNPAID',
        paymentStatus: effectiveMode === 'NOW' ? 'PENDING' : 'UNPAID',
        idempotencyKey: request.body.idempotencyKey,
        lines: request.body.lines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          modifierIds: line.modifierIds,
          note: line.note,
        })),
        actor: {
          name: request.body.customer?.name ?? 'Pelanggan',
        },
      });

      return success({
        order: serializeOrderPublic(result.order, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
        sessionId: tableSessionId,
        duplicate: result.duplicate,
      });
    },
  );

  app.get(
    '/public/orders',
    {
      schema: {
        tags: ['Public'],
        summary: 'Daftar pesanan pada sesi pelanggan',
        querystring: publicOrderLookupQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      let sessionId = request.query.sessionId ?? null;

      if (!sessionId && request.query.token) {
        const table = await resolveTableByToken(request.query.token);
        const session = await findLatestSession(table.id);
        sessionId = session?.id ?? null;
      }

      if (!sessionId) {
        throw badRequest('Token meja atau sesi wajib diisi.');
      }

      const orders = await prisma.order.findMany({
        where: {
          tableSessionId: sessionId,
          status: { not: 'CANCELLED' },
        },
        include: orderInclude,
        orderBy: { createdAt: 'desc' },
      });

      return success(
        orders.map((order) =>
          serializeOrderPublic(order, {
            reservationMinutes: store.settings?.reservationMinutes,
          }),
        ),
      );
    },
  );

  app.get(
    '/public/orders/:orderNo',
    {
      schema: {
        tags: ['Public'],
        summary: 'Detail pesanan pelanggan',
        params: z.object({ orderNo: z.string().trim().min(3).max(32) }),
        querystring: publicOrderLookupQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const order = await prisma.order.findUnique({
        where: { storeId_orderNo: { storeId: store.id, orderNo: request.params.orderNo } },
        include: orderInclude,
      });

      if (!order) {
        throw notFound('Pesanan tidak ditemukan.');
      }

      await assertOrderAccess(order, request.query);

      return success(
        serializeOrderPublic(order, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
      );
    },
  );

  app.post(
    '/public/orders/:orderNo/cancel',
    {
      schema: {
        tags: ['Public'],
        summary: 'Batalkan pesanan pelanggan',
        params: z.object({ orderNo: z.string().trim().min(3).max(32) }),
        querystring: publicOrderLookupQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const entitlements = await getEntitlements(store.tenantId);
      assertTenantWritable(entitlements);
      const order = await prisma.order.findUnique({
        where: { storeId_orderNo: { storeId: store.id, orderNo: request.params.orderNo } },
        include: orderInclude,
      });

      if (!order) {
        throw notFound('Pesanan tidak ditemukan.');
      }

      await assertOrderAccess(order, request.query);

      if (order.status !== 'PENDING_CONFIRMATION') {
        throw conflict('Pesanan sudah dikonfirmasi dan tidak dapat dibatalkan.');
      }

      const cancelled = await cancelOrder(
        order.id,
        {
          reason: 'Dibatalkan pelanggan',
          returnStock: false,
        },
        { name: 'Pelanggan' },
      );

      return success(
        serializeOrderPublic(cancelled, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
      );
    },
  );

  app.post(
    '/public/orders/:orderNo/pay',
    {
      schema: {
        tags: ['Public'],
        summary: 'Simulasi pembayaran QRIS pelanggan',
        params: z.object({ orderNo: z.string().trim().min(3).max(32) }),
        querystring: publicOrderLookupQuerySchema,
        body: publicOrderPaySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const entitlements = await getEntitlements(store.tenantId);
      assertTenantWritable(entitlements);
      const order = await prisma.order.findUnique({
        where: { storeId_orderNo: { storeId: store.id, orderNo: request.params.orderNo } },
        include: orderInclude,
      });

      if (!order) {
        throw notFound('Pesanan tidak ditemukan.');
      }

      await assertOrderAccess(order, request.query);

      if (order.paymentStatus === 'PAID') {
        throw conflict('Pesanan sudah lunas.');
      }

      const paid = await recordPayment(
        order.id,
        { method: request.body.method },
        { name: 'Pelanggan' },
      );

      return success(
        serializeOrderPublic(paid, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
      );
    },
  );

  app.post(
    '/public/service-requests',
    {
      schema: {
        tags: ['Public'],
        summary: 'Panggil pelayan atau minta bill',
        body: publicServiceRequestSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const entitlements = await getEntitlements(store.tenantId);
      assertFeature(entitlements, 'qr');
      assertTenantWritable(entitlements);
      assertChannelEnabled(store, 'QR');
      assertStoreOpen(store);

      const table = await resolveTableByToken(request.body.tableToken);
      const session = request.body.sessionId
        ? await prisma.tableSession.findFirst({
            where: { id: request.body.sessionId, tableId: table.id, status: 'OPEN' },
          })
        : await ensureOpenSession(table.id, table.tenantId);

      if (!session) {
        throw badRequest('Sesi meja tidak valid.');
      }

      const duplicate = await prisma.serviceRequest.findFirst({
        where: {
          tableId: table.id,
          tableSessionId: session.id,
          type: request.body.type,
          status: 'PENDING',
        },
      });

      if (duplicate) {
        throw conflict('Permintaan sudah dikirim. Mohon tunggu staf.');
      }

      const serviceRequest = await prisma.serviceRequest.create({
        data: {
          tenantId: table.tenantId,
          tableId: table.id,
          tableSessionId: session.id,
          type: request.body.type,
          status: 'PENDING',
        },
      });
      // Tidak ditunggu: pelanggan tidak boleh menunggu atau gagal karena FCM.
      void notifyServiceRequest({ storeName: store.name, tableName: table.name, type: serviceRequest.type }).catch((error) =>
        request.log.warn({ err: error }, 'push panggilan pelayan gagal'),
      );

      return success({
        id: serviceRequest.id,
        type: serviceRequest.type,
        status: serviceRequest.status,
        createdAt: serviceRequest.createdAt.toISOString(),
      });
    },
  );
}
