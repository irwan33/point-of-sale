import {
  createRandomToken,
  createTableSchema,
  serveTableRequestsSchema,
  tableIdParamSchema,
  tableListQuerySchema,
  updateTableSchema,
} from '@pos/shared';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { conflict, notFound } from '../../lib/errors';
import { paginateArray, success } from '../../lib/http';
import { recordPayment } from '../../lib/order-service';
import { prisma } from '../../lib/prisma';
import { buildTableUrl, renderQrDataUrl } from '../../lib/qr';
import { orderInclude, tableInclude, type TableWithRelations } from '../../lib/query-types';
import { serializeOrder, serializeTable } from '../../lib/serialization';
import { getStoreContext } from '../../lib/store';
import type { AppInstance } from '../../types';

async function loadTable(storeId: string, tableId: string): Promise<TableWithRelations> {
  const table = await prisma.table.findFirst({
    where: { id: tableId, storeId },
    include: tableInclude,
  });

  if (!table) {
    throw notFound('Meja tidak ditemukan.');
  }

  return table;
}

export async function tableRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/tables',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Tables'],
        summary: 'Daftar meja dan status sesi',
        security: [{ bearerAuth: [] }],
        querystring: tableListQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const { page, limit, active, area, q } = request.query;

      const tables = await prisma.table.findMany({
        where: {
          storeId: store.id,
          ...(active === undefined ? {} : { isActive: active }),
          ...(area ? { area } : {}),
          ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}),
        },
        include: tableInclude,
        orderBy: { name: 'asc' },
      });

      const result = paginateArray(tables.map(serializeTable), page, limit);
      return success(result.items, result.meta);
    },
  );

  app.get(
    '/tables/qr-sheet',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Tables'],
        summary: 'Data QR untuk semua meja aktif',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const store = await getStoreContext();
      const tables = await prisma.table.findMany({
        where: { storeId: store.id, isActive: true },
        include: {
          tokens: {
            where: { revokedAt: null },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
        orderBy: { name: 'asc' },
      });

      const items = await Promise.all(
        tables.map(async (table) => {
          const token = table.tokens[0]?.token ?? null;
          if (!token) {
            return {
              id: table.id,
              name: table.name,
              url: null,
              dataUrl: null,
            };
          }

          const url = buildTableUrl(token);
          return {
            id: table.id,
            name: table.name,
            url,
            dataUrl: await renderQrDataUrl(url),
          };
        }),
      );

      return success(items);
    },
  );

  app.get(
    '/tables/:id',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Tables'],
        summary: 'Detail meja',
        security: [{ bearerAuth: [] }],
        params: tableIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const table = await loadTable(store.id, request.params.id);
      return success(serializeTable(table));
    },
  );

  app.get(
    '/tables/:id/qr',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Tables'],
        summary: 'QR meja',
        security: [{ bearerAuth: [] }],
        params: tableIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const table = await loadTable(store.id, request.params.id);
      const token = table.tokens[0]?.token;

      if (!token) {
        throw notFound('QR meja tidak aktif.');
      }

      const url = buildTableUrl(token);
      return success({
        tableId: table.id,
        name: table.name,
        token,
        url,
        dataUrl: await renderQrDataUrl(url),
      });
    },
  );

  app.post(
    '/tables',
    {
      preHandler: [app.requirePermission('manage_tables')],
      schema: {
        tags: ['Tables'],
        summary: 'Tambah meja',
        security: [{ bearerAuth: [] }],
        body: createTableSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const table = await prisma.$transaction(async (tx) => {
        const created = await tx.table.create({
          data: {
            tenantId: store.tenantId,
            storeId: store.id,
            name: request.body.name,
            area: request.body.area,
            isActive: request.body.isActive,
          },
        });

        await tx.tableToken.create({
          data: {
            tenantId: store.tenantId,
            tableId: created.id,
            token: createRandomToken(16),
          },
        });

        return tx.table.findUniqueOrThrow({
          where: { id: created.id },
          include: tableInclude,
        });
      });

      await writeAudit(
        actorFromUser(request.user),
        `Meja ${table.name} ditambahkan`,
        'table',
        table.id,
      );

      return success(serializeTable(table));
    },
  );

  app.patch(
    '/tables/:id',
    {
      preHandler: [app.requirePermission('manage_tables')],
      schema: {
        tags: ['Tables'],
        summary: 'Ubah meja',
        security: [{ bearerAuth: [] }],
        params: tableIdParamSchema,
        body: updateTableSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadTable(store.id, request.params.id);
      const table = await prisma.table.update({
        where: { id: existing.id },
        data: request.body,
        include: tableInclude,
      });

      await writeAudit(actorFromUser(request.user), `Meja ${table.name} diubah`, 'table', table.id);

      return success(serializeTable(table));
    },
  );

  app.delete(
    '/tables/:id',
    {
      preHandler: [app.requirePermission('manage_tables')],
      schema: {
        tags: ['Tables'],
        summary: 'Nonaktifkan meja',
        security: [{ bearerAuth: [] }],
        params: tableIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadTable(store.id, request.params.id);
      const table = await prisma.table.update({
        where: { id: existing.id },
        data: { isActive: false },
        include: tableInclude,
      });

      await writeAudit(
        actorFromUser(request.user),
        `Meja ${table.name} dinonaktifkan`,
        'table',
        table.id,
      );

      return success(serializeTable(table));
    },
  );

  app.patch(
    '/tables/:id/toggle',
    {
      preHandler: [app.requirePermission('manage_tables')],
      schema: {
        tags: ['Tables'],
        summary: 'Aktifkan atau nonaktifkan meja',
        security: [{ bearerAuth: [] }],
        params: tableIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadTable(store.id, request.params.id);
      const table = await prisma.table.update({
        where: { id: existing.id },
        data: { isActive: !existing.isActive },
        include: tableInclude,
      });

      await writeAudit(
        actorFromUser(request.user),
        `Meja ${table.name} ${table.isActive ? 'diaktifkan' : 'dinonaktifkan'}`,
        'table',
        table.id,
      );

      return success(serializeTable(table));
    },
  );

  app.post(
    '/tables/:id/regenerate-qr',
    {
      preHandler: [app.requirePermission('manage_tables')],
      schema: {
        tags: ['Tables'],
        summary: 'Ganti token QR meja',
        security: [{ bearerAuth: [] }],
        params: tableIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadTable(store.id, request.params.id);
      const now = new Date();

      const token = await prisma.$transaction(async (tx) => {
        await tx.tableToken.updateMany({
          where: { tableId: existing.id, revokedAt: null },
          data: { revokedAt: now },
        });

        return tx.tableToken.create({
          data: {
            tenantId: store.tenantId,
            tableId: existing.id,
            token: createRandomToken(16),
          },
        });
      });

      const url = buildTableUrl(token.token);
      await writeAudit(
        actorFromUser(request.user),
        `QR ${existing.name} diganti`,
        'table',
        existing.id,
      );

      return success({
        tableId: existing.id,
        token: token.token,
        url,
        dataUrl: await renderQrDataUrl(url),
      });
    },
  );

  app.get(
    '/tables/:id/orders',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Tables'],
        summary: 'Pesanan pada meja',
        security: [{ bearerAuth: [] }],
        params: tableIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const table = await loadTable(store.id, request.params.id);
      const orders = await prisma.order.findMany({
        where: {
          storeId: store.id,
          tableId: table.id,
          status: { not: 'CANCELLED' },
        },
        include: orderInclude,
        orderBy: { createdAt: 'asc' },
      });

      return success(
        orders.map((order) =>
          serializeOrder(order, {
            reservationMinutes: store.settings?.reservationMinutes,
          }),
        ),
      );
    },
  );

  app.get(
    '/tables/:id/session',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Tables'],
        summary: 'Sesi meja yang sedang aktif',
        security: [{ bearerAuth: [] }],
        params: tableIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const table = await loadTable(store.id, request.params.id);
      const session = table.sessions[0] ?? null;
      return success(
        session
          ? {
              id: session.id,
              status: session.status,
              startedAt: session.startedAt.toISOString(),
              endedAt: session.endedAt?.toISOString() ?? null,
            }
          : null,
      );
    },
  );

  app.post(
    '/tables/:id/serve-requests',
    {
      preHandler: [app.requirePermission('manage_table_sessions')],
      schema: {
        tags: ['Tables'],
        summary: 'Tandai permintaan meja sudah dilayani',
        security: [{ bearerAuth: [] }],
        params: tableIdParamSchema,
        body: serveTableRequestsSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const table = await loadTable(store.id, request.params.id);
      const result = await prisma.serviceRequest.updateMany({
        where: {
          tableId: table.id,
          status: 'PENDING',
          ...(request.body.requestIds && request.body.requestIds.length > 0
            ? { id: { in: request.body.requestIds } }
            : {}),
        },
        data: {
          status: 'DONE',
          handledAt: new Date(),
          handledByStaffId: request.user.sub,
        },
      });

      await writeAudit(
        actorFromUser(request.user),
        `Permintaan meja ${table.name} dilayani`,
        'table',
        table.id,
      );

      return success({ updated: result.count });
    },
  );

  app.post(
    '/tables/:id/session/close',
    {
      preHandler: [app.requirePermission('manage_table_sessions')],
      schema: {
        tags: ['Tables'],
        summary: 'Tutup sesi meja',
        security: [{ bearerAuth: [] }],
        params: tableIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const table = await loadTable(store.id, request.params.id);
      const session = table.sessions[0];

      if (!session) {
        throw conflict('Meja belum memiliki sesi aktif.');
      }

      const orders = await prisma.order.findMany({
        where: { tableSessionId: session.id, status: { not: 'CANCELLED' } },
        select: { status: true, paymentStatus: true },
      });

      const unfinished = orders.some(
        (order) => order.status !== 'COMPLETED' || order.paymentStatus !== 'PAID',
      );

      if (unfinished) {
        throw conflict('Masih ada pesanan yang belum selesai atau belum dibayar.');
      }

      const now = new Date();
      const closed = await prisma.$transaction(async (tx) => {
        await tx.serviceRequest.updateMany({
          where: { tableId: table.id, status: 'PENDING' },
          data: { status: 'DONE', handledAt: now, handledByStaffId: request.user.sub },
        });

        return tx.tableSession.update({
          where: { id: session.id },
          data: { status: 'CLOSED', endedAt: now },
        });
      });

      await writeAudit(
        actorFromUser(request.user),
        `Sesi ${table.name} ditutup`,
        'table_session',
        closed.id,
      );

      return success({
        id: closed.id,
        status: closed.status,
        startedAt: closed.startedAt.toISOString(),
        endedAt: closed.endedAt?.toISOString() ?? null,
      });
    },
  );

  app.post(
    '/tables/:id/pay',
    {
      preHandler: [app.requirePermission('manage_table_sessions')],
      schema: {
        tags: ['Tables'],
        summary: 'Lunasi semua pesanan meja',
        security: [{ bearerAuth: [] }],
        params: tableIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const table = await loadTable(store.id, request.params.id);
      const session = table.sessions[0];

      if (!session) {
        throw conflict('Meja belum memiliki sesi aktif.');
      }

      const orders = await prisma.order.findMany({
        where: {
          tableSessionId: session.id,
          status: { not: 'CANCELLED' },
          paymentStatus: { not: 'PAID' },
        },
        select: { id: true },
      });

      const actor = actorFromUser(request.user);
      const paid = [];

      for (const order of orders) {
        paid.push(await recordPayment(order.id, { method: 'CASH' }, actor));
      }

      await writeAudit(actor, `Semua pesanan ${table.name} dilunasi`, 'table', table.id);

      return success(
        paid.map((order) =>
          serializeOrder(order, {
            reservationMinutes: store.settings?.reservationMinutes,
          }),
        ),
      );
    },
  );
}
