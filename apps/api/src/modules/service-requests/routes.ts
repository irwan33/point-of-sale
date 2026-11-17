import { idParamSchema, paginationQuerySchema } from '@pos/shared';
import { z } from 'zod';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { notFound } from '../../lib/errors';
import { success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { getStoreContext } from '../../lib/store';
import type { AppInstance } from '../../types';

const serviceRequestQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['PENDING', 'DONE']).default('PENDING'),
});

function serializeServiceRequest(request: {
  id: string;
  tableId: string;
  tableSessionId: string | null;
  type: 'WAITER' | 'BILL';
  status: 'PENDING' | 'DONE';
  createdAt: Date;
  handledAt: Date | null;
  table: { name: string };
}) {
  return {
    id: request.id,
    tableId: request.tableId,
    tableName: request.table.name,
    tableSessionId: request.tableSessionId,
    type: request.type,
    typeLabel: request.type === 'BILL' ? 'Minta bill' : 'Panggil pelayan',
    status: request.status,
    createdAt: request.createdAt.toISOString(),
    handledAt: request.handledAt?.toISOString() ?? null,
  };
}

export async function serviceRequestRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/service-requests',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Tables'],
        summary: 'Daftar permintaan meja',
        security: [{ bearerAuth: [] }],
        querystring: serviceRequestQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const { page, limit, status } = request.query;

      const where = {
        status,
        table: { storeId: store.id },
      };

      const [total, requests] = await Promise.all([
        prisma.serviceRequest.count({ where }),
        prisma.serviceRequest.findMany({
          where,
          include: { table: true },
          orderBy: { createdAt: 'asc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);

      return success(requests.map(serializeServiceRequest), {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      });
    },
  );

  app.post(
    '/service-requests/:id/serve',
    {
      preHandler: [app.requirePermission('manage_table_sessions')],
      schema: {
        tags: ['Tables'],
        summary: 'Tandai permintaan meja selesai',
        security: [{ bearerAuth: [] }],
        params: idParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await prisma.serviceRequest.findFirst({
        where: {
          id: request.params.id,
          table: { storeId: store.id },
        },
        include: { table: true },
      });

      if (!existing) {
        throw notFound('Permintaan meja tidak ditemukan.');
      }

      const updated = await prisma.serviceRequest.update({
        where: { id: existing.id },
        data: {
          status: 'DONE',
          handledAt: new Date(),
          handledByStaffId: request.user.sub,
        },
        include: { table: true },
      });

      await writeAudit(
        actorFromUser(request.user),
        `Permintaan ${updated.table.name} dilayani`,
        'service_request',
        updated.id,
      );

      return success(serializeServiceRequest(updated));
    },
  );
}
