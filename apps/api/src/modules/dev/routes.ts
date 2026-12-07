import { createIdempotencyKey } from '@pos/shared';

import { getEnv } from '../../env';
import { computeProductMetrics } from '../../lib/catalog';
import { fakeOutbox, usesFakeEmail } from '../../lib/email';
import { badRequest } from '../../lib/errors';
import { success } from '../../lib/http';
import { createOrder } from '../../lib/order-service';
import { prisma } from '../../lib/prisma';
import { productInclude } from '../../lib/query-types';
import { serializeOrderSummary } from '../../lib/serialization';
import { getStoreContext } from '../../lib/store';
import type { AppInstance } from '../../types';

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

export async function devRoutes(app: AppInstance): Promise<void> {
  // Kotak keluar pengirim email palsu (dev/E2E); kosong bila memakai SMTP.
  app.get('/dev/outbox', async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return success({ messages: usesFakeEmail(getEnv()) ? fakeOutbox() : [] });
  });

  app.post(
    '/dev/simulate/qr-order',
    {
      schema: {
        tags: ['Dev'],
        summary: 'Simulasikan pesanan QR masuk',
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
      const activeTables = tables.filter((table) => table.tokens.length > 0);

      const products = await prisma.product.findMany({
        where: {
          storeId: store.id,
          isActive: true,
          channels: {
            some: { channel: 'QR', isPublished: true },
          },
        },
        include: productInclude,
      });
      const availableProducts = products.filter((product) => {
        const metrics = computeProductMetrics(product);
        return metrics.stockStatus === 'AVAILABLE' || metrics.stockStatus === 'LOW';
      });

      if (activeTables.length === 0 || availableProducts.length === 0) {
        throw badRequest('Tidak ada meja aktif atau produk tersedia untuk simulasi.');
      }

      const table = activeTables[Math.floor(Math.random() * activeTables.length)];
      const product = availableProducts[Math.floor(Math.random() * availableProducts.length)];

      if (!table || !product) {
        throw badRequest('Simulasi tidak dapat dijalankan.');
      }

      const session = await ensureOpenSession(table.id, store.tenantId);

      const result = await createOrder({
        store,
        channel: 'TABLE_QR',
        type: 'DINE_IN',
        tableId: table.id,
        tableSessionId: session.id,
        customer: null,
        note: '',
        discountPercent: 0,
        paymentMethod: 'UNPAID',
        paymentStatus: 'UNPAID',
        idempotencyKey: createIdempotencyKey('sim-qr'),
        lines: [
          {
            productId: product.id,
            quantity: 1,
            modifierIds: [],
            note: '',
          },
        ],
        actor: { name: 'Pelanggan' },
      });

      return success({
        tableName: table.name,
        productName: product.name,
        order: serializeOrderSummary(result.order),
      });
    },
  );

  app.post(
    '/dev/simulate/race-order',
    {
      schema: {
        tags: ['Dev'],
        summary: 'Simulasikan dua pesanan bersamaan untuk menguji reservasi stok',
      },
    },
    async () => {
      const store = await getStoreContext();
      const products = await prisma.product.findMany({
        where: {
          storeId: store.id,
          isActive: true,
        },
        include: productInclude,
      });

      const candidates = products
        .map((product) => ({
          product,
          metrics: computeProductMetrics(product),
          publishedQr: product.channels.some(
            (channel) => channel.channel === 'QR' && channel.isPublished,
          ),
          publishedWeb: product.channels.some(
            (channel) => channel.channel === 'WEB' && channel.isPublished,
          ),
        }))
        .filter(
          (candidate) =>
            candidate.publishedQr &&
            candidate.publishedWeb &&
            candidate.metrics.capacity !== null &&
            candidate.metrics.capacity > 0,
        )
        .sort((a, b) => (a.metrics.capacity ?? 0) - (b.metrics.capacity ?? 0));

      const candidate = candidates[0];
      if (!candidate) {
        throw badRequest('Tidak ada produk yang dapat dipakai untuk simulasi race.');
      }

      const tables = await prisma.table.findMany({
        where: { storeId: store.id, isActive: true },
        orderBy: { name: 'asc' },
        take: 2,
      });

      if (tables.length < 2) {
        throw badRequest('Butuh minimal dua meja aktif untuk simulasi race.');
      }

      const [tableOne, tableTwo] = tables;
      if (!tableOne || !tableTwo) {
        throw badRequest('Meja simulasi tidak tersedia.');
      }

      const [sessionOne, sessionTwo] = await Promise.all([
        ensureOpenSession(tableOne.id, store.tenantId),
        ensureOpenSession(tableTwo.id, store.tenantId),
      ]);
      const capacity = candidate.metrics.capacity ?? 1;

      const results = await Promise.allSettled([
        createOrder({
          store,
          channel: 'TABLE_QR',
          type: 'DINE_IN',
          tableId: tableOne.id,
          tableSessionId: sessionOne.id,
          customer: null,
          note: '',
          discountPercent: 0,
          paymentMethod: 'UNPAID',
          paymentStatus: 'UNPAID',
          idempotencyKey: createIdempotencyKey('race-qr'),
          lines: [
            {
              productId: candidate.product.id,
              quantity: capacity,
              modifierIds: [],
              note: '',
            },
          ],
          actor: { name: 'Pelanggan' },
        }),
        createOrder({
          store,
          channel: 'WEBSITE',
          type: 'DINE_IN',
          tableId: tableTwo.id,
          tableSessionId: sessionTwo.id,
          customer: { name: 'Tes', phone: '0812000000' },
          note: '',
          discountPercent: 0,
          paymentMethod: 'UNPAID',
          paymentStatus: 'UNPAID',
          idempotencyKey: createIdempotencyKey('race-web'),
          lines: [
            {
              productId: candidate.product.id,
              quantity: 1,
              modifierIds: [],
              note: '',
            },
          ],
          actor: { name: 'Pelanggan' },
        }),
      ]);

      return success({
        productName: candidate.product.name,
        capacity,
        results: results.map((result) => {
          if (result.status === 'fulfilled') {
            return {
              ok: true,
              channel: result.value.order.channel,
              orderNo: result.value.order.orderNo,
            };
          }

          return {
            ok: false,
            message: result.reason instanceof Error ? result.reason.message : 'Pesanan ditolak.',
          };
        }),
      });
    },
  );
}
