import {
  ACTIVE_ORDER_STATUSES,
  addOrderItemsSchema,
  cancelOrderSchema,
  createOrderSchema,
  orderListQuerySchema,
  orderNoParamSchema,
  recordPaymentSchema,
  orderItemParamSchema,
  refundOrderSchema,
  roleCan,
  updateOrderItemSchema,
  updateOrderStatusSchema,
} from '@pos/shared';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { badRequest } from '../../lib/errors';
import { success } from '../../lib/http';
import {
  addOrderItems,
  cancelOrder,
  confirmOrder,
  createOrder,
  getOrderByNo,
  recordPayment,
  refundOrder,
  updateOrderItem,
  updateOrderStatus,
} from '../../lib/order-service';
import { prisma } from '../../lib/prisma';
import { orderInclude } from '../../lib/query-types';
import { serializeOrder, serializeOrderSummary } from '../../lib/serialization';
import { getStoreContext, getStoreTimezone } from '../../lib/store';
import { localDateRange, localDateString } from '../../lib/time';
import type { AppInstance } from '../../types';

/** Jam penjualan offline: diganti jam server bila lebih dari 5 menit di depan atau bulannya sudah tutup buku. */
async function offlineSaleTime(value: string, store: Awaited<ReturnType<typeof getStoreContext>>): Promise<Date | null> {
  const at = new Date(value);
  if (at.getTime() > Date.now() + 5 * 60_000) return null;
  const yearMonth = localDateString(at, getStoreTimezone(store)).slice(0, 7);
  const closed = await prisma.periodClose.findFirst({ where: { yearMonth, reopenedAt: null }, select: { id: true } });
  return closed ? null : at;
}

export async function orderRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/orders',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Orders'],
        summary: 'Daftar pesanan',
        security: [{ bearerAuth: [] }],
        querystring: orderListQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const {
        page,
        limit,
        channel,
        status,
        paymentStatus,
        tableId,
        tableLabel,
        tableSessionId,
        q,
        from,
        to,
        activeOnly,
      } = request.query;
      const range = localDateRange(from, to, timezone);

      const where = {
        storeId: store.id,
        ...(channel ? { channel } : {}),
        ...(status ? { status } : activeOnly ? { status: { in: [...ACTIVE_ORDER_STATUSES] } } : {}),
        ...(paymentStatus ? { paymentStatus } : {}),
        ...(tableId ? { tableId } : {}),
        ...(tableLabel ? { tableLabel } : {}),
        ...(tableSessionId ? { tableSessionId } : {}),
        ...(q
          ? {
              OR: [
                { orderNo: { contains: q } },
                // Nomor sementara pesanan offline (OFF-xxxx) ada di idempotencyKey.
                { idempotencyKey: { contains: q } },
                { customerName: { contains: q } },
                { customerPhone: { contains: q } },
              ],
            }
          : {}),
        ...(range.gte || range.lt
          ? {
              createdAt: {
                ...(range.gte ? { gte: range.gte } : {}),
                ...(range.lt ? { lt: range.lt } : {}),
              },
            }
          : {}),
      };

      const [total, orders] = await Promise.all([
        prisma.order.count({ where }),
        prisma.order.findMany({
          where,
          include: orderInclude,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);

      return success(orders.map(serializeOrderSummary), {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      });
    },
  );

  app.get(
    '/orders/:orderNo',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Orders'],
        summary: 'Detail pesanan',
        security: [{ bearerAuth: [] }],
        params: orderNoParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const order = await getOrderByNo(request.params.orderNo);
      return success(
        serializeOrder(order, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
      );
    },
  );

  app.post(
    '/orders',
    {
      preHandler: [app.requirePermission('manage_orders')],
      schema: {
        tags: ['Orders'],
        summary: 'Buat pesanan dari kasir',
        security: [{ bearerAuth: [] }],
        body: createOrderSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const actor = actorFromUser(request.user);
      let tableSessionId = request.body.tableSessionId ?? null;

      if (request.body.channel !== 'POS' && request.body.tableId && !tableSessionId) {
        const openSession = await prisma.tableSession.findFirst({
          where: {
            tableId: request.body.tableId,
            status: 'OPEN',
          },
          orderBy: { startedAt: 'desc' },
        });

        tableSessionId =
          openSession?.id ??
          (
            await prisma.tableSession.create({
              data: {
                tenantId: store.tenantId,
                tableId: request.body.tableId,
                status: 'OPEN',
              },
            })
          ).id;
      }

      if (!tableSessionId && request.body.channel === 'TABLE_QR') {
        throw badRequest('Sesi meja tidak ditemukan untuk pesanan QR.');
      }

      const result = await createOrder({
        store,
        channel: request.body.channel,
        type: request.body.type,
        tableId: request.body.tableId ?? null,
        tableLabel: request.body.tableLabel ?? null,
        tableSessionId,
        onlinePlatform: request.body.onlinePlatform ?? null,
        customer: request.body.customer ?? null,
        note: request.body.note,
        discountPercent: request.body.discountPercent,
        paymentMethod: request.body.paymentMethod,
        complimentReason: request.body.complimentReason,
        serviceFee: request.body.serviceFee,
        serviceRate: request.body.serviceRate,
        shippingAmount: request.body.shippingAmount,
        offline: request.body.offlineAt ? { at: await offlineSaleTime(request.body.offlineAt, store) } : undefined,
        idempotencyKey: request.body.idempotencyKey,
        lines: request.body.lines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          modifierIds: line.modifierIds,
          note: line.note,
        })),
        actor,
      });

      if (!result.duplicate) {
        if (request.body.paymentMethod === 'COMPLIMENT') {
          await writeAudit(
            actor,
            `Pesanan ${result.order.orderNo} dibuat sebagai komplimen`,
            'order',
            result.order.id,
            { complimentReason: request.body.complimentReason ?? '' },
          );
        } else {
          await writeAudit(actor, `Pesanan ${result.order.orderNo} dibuat`, 'order', result.order.id);
        }
        if (result.groupShortfalls) {
          await writeAudit(
            actor,
            `Pesanan offline ${result.order.orderNo} tidak memenuhi pilihan menu: ${result.groupShortfalls.join('; ')}`,
            'order',
            result.order.id,
            { groupShortfalls: result.groupShortfalls },
          );
        }
      }

      return success({
        order: serializeOrder(result.order, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
        duplicate: result.duplicate,
      });
    },
  );

  app.patch(
    '/orders/:orderNo/status',
    {
      preHandler: [app.requirePermission('advance_order')],
      schema: {
        tags: ['Orders'],
        summary: 'Ubah status pesanan',
        security: [{ bearerAuth: [] }],
        params: orderNoParamSchema,
        body: updateOrderStatusSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const actor = actorFromUser(request.user);
      const order = await getOrderByNo(request.params.orderNo);
      const updated = await updateOrderStatus(
        order.id,
        request.body.status,
        actor,
        request.body.note,
      );

      await writeAudit(
        actor,
        `Status ${order.orderNo} diubah menjadi ${request.body.status}`,
        'order',
        order.id,
      );

      return success(
        serializeOrder(updated, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
      );
    },
  );

  app.post(
    '/orders/:orderNo/confirm',
    {
      preHandler: [app.requirePermission('confirm_order')],
      schema: {
        tags: ['Orders'],
        summary: 'Konfirmasi pesanan dan konsumsi stok',
        security: [{ bearerAuth: [] }],
        params: orderNoParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const actor = actorFromUser(request.user);
      const order = await getOrderByNo(request.params.orderNo);
      const updated = await confirmOrder(order.id, actor);

      await writeAudit(actor, `Pesanan ${order.orderNo} dikonfirmasi`, 'order', order.id);

      return success(
        serializeOrder(updated, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
      );
    },
  );

  app.post(
    '/orders/:orderNo/cancel',
    {
      preHandler: [app.requirePermission('cancel_order')],
      schema: {
        tags: ['Orders'],
        summary: 'Batalkan pesanan',
        security: [{ bearerAuth: [] }],
        params: orderNoParamSchema,
        body: cancelOrderSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const actor = actorFromUser(request.user);
      const order = await getOrderByNo(request.params.orderNo);
      const updated = await cancelOrder(
        order.id,
        {
          reason: request.body.reason,
          returnStock: request.body.returnStock,
        },
        actor,
      );

      await writeAudit(
        actor,
        `Pesanan ${order.orderNo} dibatalkan: ${request.body.reason}${
          order.paymentStatus === 'PAID' && updated.paymentStatus === 'REFUNDED' ? ' (refund otomatis)' : ''
        }`,
        'order',
        order.id,
      );

      return success(
        serializeOrder(updated, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
      );
    },
  );

  app.post(
    '/orders/:orderNo/items',
    {
      preHandler: [app.requirePermission('manage_orders')],
      schema: {
        tags: ['Orders'],
        summary: 'Tambah item ke pesanan dine-in yang belum dibayar',
        security: [{ bearerAuth: [] }],
        params: orderNoParamSchema,
        body: addOrderItemsSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const actor = actorFromUser(request.user);
      const order = await getOrderByNo(request.params.orderNo);
      const updated = await addOrderItems({
        store,
        orderId: order.id,
        lines: request.body.lines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          modifierIds: line.modifierIds,
          note: line.note,
        })),
        actor,
      });

      await writeAudit(actor, `Item ditambahkan ke pesanan ${order.orderNo}`, 'order', order.id);

      return success(
        serializeOrder(updated, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
      );
    },
  );

  app.patch(
    '/orders/:orderNo/items/:itemId',
    {
      preHandler: [app.requirePermission('manage_orders')],
      schema: {
        tags: ['Orders'],
        summary: 'Ubah jumlah/catatan item atau hapus item (quantity 0); pesanan lunas direfund sebagian',
        security: [{ bearerAuth: [] }],
        params: orderItemParamSchema,
        body: updateOrderItemSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const actor = actorFromUser(request.user);
      const order = await getOrderByNo(request.params.orderNo);
      const result = await updateOrderItem({
        store,
        orderId: order.id,
        itemId: request.params.itemId,
        quantity: request.body.quantity,
        note: request.body.note,
        reason: request.body.reason,
        canRefund: roleCan(request.user.role, 'refund_order'),
        actor,
      });

      await writeAudit(
        actor,
        request.body.quantity === 0
          ? `Item dihapus dari pesanan ${order.orderNo}`
          : `Item pesanan ${order.orderNo} diubah`,
        'order',
        order.id,
        {
          itemId: request.params.itemId,
          quantity: request.body.quantity,
          reason: request.body.reason,
          refundAmount: result.refundAmount,
        },
      );

      return success(
        serializeOrder(result.order, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
      );
    },
  );

  app.post(
    '/orders/:orderNo/payments',
    {
      preHandler: [app.requirePermission('manage_payments')],
      schema: {
        tags: ['Orders'],
        summary: 'Catat pembayaran pesanan',
        security: [{ bearerAuth: [] }],
        params: orderNoParamSchema,
        body: recordPaymentSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const actor = actorFromUser(request.user);
      const order = await getOrderByNo(request.params.orderNo);
      const updated = await recordPayment(
        order.id,
        {
          method: request.body.method,
          amount: request.body.amount,
          reference: request.body.reference,
        },
        actor,
      );

      await writeAudit(actor, `Pembayaran ${order.orderNo} diterima`, 'order', order.id);

      return success(
        serializeOrder(updated, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
      );
    },
  );

  app.post(
    '/orders/:orderNo/refund',
    {
      preHandler: [app.requirePermission('refund_order')],
      schema: {
        tags: ['Orders'],
        summary: 'Refund pesanan',
        security: [{ bearerAuth: [] }],
        params: orderNoParamSchema,
        body: refundOrderSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const actor = actorFromUser(request.user);
      const order = await getOrderByNo(request.params.orderNo);
      const updated = await refundOrder(order.id, request.body.reason, actor);

      await writeAudit(actor, `Refund ${order.orderNo}: ${request.body.reason}`, 'order', order.id);

      return success(
        serializeOrder(updated, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
      );
    },
  );

  app.get(
    '/orders/:orderNo/history',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Orders'],
        summary: 'Riwayat status pesanan',
        security: [{ bearerAuth: [] }],
        params: orderNoParamSchema,
      },
    },
    async (request) => {
      const order = await getOrderByNo(request.params.orderNo);
      return success(
        order.statusHistory.map((history) => ({
          id: history.id,
          fromStatus: history.fromStatus,
          toStatus: history.toStatus,
          actorName: history.actorName,
          note: history.note,
          createdAt: history.createdAt.toISOString(),
        })),
      );
    },
  );

  app.get(
    '/orders/:orderNo/receipt',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Orders'],
        summary: 'Data struk pesanan',
        security: [{ bearerAuth: [] }],
        params: orderNoParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const order = await getOrderByNo(request.params.orderNo);

      return success({
        order: serializeOrder(order, {
          reservationMinutes: store.settings?.reservationMinutes,
        }),
        store: {
          name: store.name,
          address: store.address,
          city: store.city,
          phone: store.phone,
          email: store.email,
          logoUrl: store.logoUrl,
        },
        receipt: store.receiptSetting
          ? {
              header: store.receiptSetting.header,
              footer: store.receiptSetting.footer,
              showLogo: store.receiptSetting.showLogo,
              showAddress: store.receiptSetting.showAddress,
              showPhone: store.receiptSetting.showPhone,
              paperWidth: store.receiptSetting.paperWidth,
            }
          : null,
        printedAt: new Date().toISOString(),
      });
    },
  );
}
