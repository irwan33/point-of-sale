import { paginationQuerySchema } from '@pos/shared';
import { z } from 'zod';

import { success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { getStoreContext } from '../../lib/store';
import type { AppInstance } from '../../types';

const auditListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(120).optional(),
  entityType: z.string().trim().max(40).optional(),
});

export async function auditRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/audit-logs',
    {
      preHandler: [app.requirePermission('view_reports')],
      schema: {
        tags: ['Audit'],
        summary: 'Audit perubahan sensitif',
        security: [{ bearerAuth: [] }],
        querystring: auditListQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const { page, limit, q, entityType } = request.query;

      const where = {
        storeId: store.id,
        ...(entityType ? { entityType } : {}),
        ...(q
          ? {
              OR: [
                { action: { contains: q, mode: 'insensitive' as const } },
                { actorName: { contains: q, mode: 'insensitive' as const } },
                { entityType: { contains: q, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      };

      const [total, logs] = await Promise.all([
        prisma.auditLog.count({ where }),
        prisma.auditLog.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);

      return success(
        logs.map((log) => ({
          id: log.id,
          actorStaffId: log.actorStaffId,
          actorName: log.actorName,
          action: log.action,
          entityType: log.entityType,
          entityId: log.entityId,
          metadata: log.metadata,
          createdAt: log.createdAt.toISOString(),
        })),
        {
          page,
          limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / limit),
        },
      );
    },
  );
}
