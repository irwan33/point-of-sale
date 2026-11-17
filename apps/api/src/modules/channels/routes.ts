import {
  CHANNEL_SYNC_STATUSES,
  CHANNEL_SYNC_STATUS_LABELS,
  PRODUCT_CHANNEL_LABELS,
  productChannelSchema,
} from '@pos/shared';
import { z } from 'zod';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { getStoreContext } from '../../lib/store';
import type { AppInstance } from '../../types';

const channelParamSchema = z.object({
  channel: productChannelSchema,
});

const channelStatusSchema = z.object({
  status: z.enum(CHANNEL_SYNC_STATUSES),
});

function serializeSync(sync: {
  id: string;
  channel: 'POS' | 'QR' | 'WEB';
  status: 'OK' | 'FAIL';
  lastSyncedAt: Date | null;
  updatedAt: Date;
}) {
  return {
    id: sync.id,
    channel: sync.channel,
    channelLabel: PRODUCT_CHANNEL_LABELS[sync.channel],
    status: sync.status,
    statusLabel: CHANNEL_SYNC_STATUS_LABELS[sync.status],
    lastSyncedAt: sync.lastSyncedAt?.toISOString() ?? null,
    updatedAt: sync.updatedAt.toISOString(),
  };
}

export async function channelRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/channels/sync',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Channels'],
        summary: 'Status sinkronisasi kanal',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const store = await getStoreContext();
      const syncs = await prisma.channelSync.findMany({
        where: { storeId: store.id },
        orderBy: { channel: 'asc' },
      });

      return success(syncs.map(serializeSync));
    },
  );

  app.post(
    '/channels/:channel/resync',
    {
      preHandler: [app.requirePermission('manage_settings')],
      schema: {
        tags: ['Channels'],
        summary: 'Sinkronkan ulang kanal',
        security: [{ bearerAuth: [] }],
        params: channelParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const now = new Date();
      const sync = await prisma.channelSync.upsert({
        where: {
          storeId_channel: {
            storeId: store.id,
            channel: request.params.channel,
          },
        },
        update: {
          tenantId: store.tenantId,
          status: 'OK',
          lastSyncedAt: now,
        },
        create: {
          tenantId: store.tenantId,
          storeId: store.id,
          channel: request.params.channel,
          status: 'OK',
          lastSyncedAt: now,
        },
      });

      await writeAudit(
        actorFromUser(request.user),
        `Kanal ${request.params.channel} disinkronkan`,
        'channel_sync',
        sync.id,
      );

      return success(serializeSync(sync));
    },
  );

  app.post(
    '/channels/:channel/status',
    {
      preHandler: [app.requirePermission('manage_settings')],
      schema: {
        tags: ['Channels'],
        summary: 'Simulasikan status sinkronisasi kanal',
        security: [{ bearerAuth: [] }],
        params: channelParamSchema,
        body: channelStatusSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const now = new Date();
      const sync = await prisma.channelSync.upsert({
        where: {
          storeId_channel: {
            storeId: store.id,
            channel: request.params.channel,
          },
        },
        update: {
          tenantId: store.tenantId,
          status: request.body.status,
          lastSyncedAt: request.body.status === 'OK' ? now : undefined,
        },
        create: {
          tenantId: store.tenantId,
          storeId: store.id,
          channel: request.params.channel,
          status: request.body.status,
          lastSyncedAt: request.body.status === 'OK' ? now : null,
        },
      });

      await writeAudit(
        actorFromUser(request.user),
        `Status sinkronisasi ${request.params.channel}: ${request.body.status}`,
        'channel_sync',
        sync.id,
      );

      return success(serializeSync(sync));
    },
  );
}
