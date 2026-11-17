'use client';

import { useQuery } from '@tanstack/react-query';
import {
  ORDER_CHANNELS,
  ORDER_CHANNEL_LABELS,
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABELS,
  formatIDR,
  type OrderChannel,
  type OrderStatus,
  type PaymentStatus,
} from '@pos/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Select,
  Table,
  Td,
  Th,
  Tr,
} from '@pos/ui';
import { useState } from 'react';

import { OrderDetailModal } from '@/components/staff/order-detail-modal';
import { apiFetch, buildQuery, getApiErrorMessage } from '@/lib/api';
import { formatDateTime, orderStatusTone } from '@/lib/format';
import type { OrderSummaryDto } from '@/lib/types';

type ChannelFilter = '' | OrderChannel;
type StatusFilter = '' | OrderStatus;
type PaymentFilter = '' | PaymentStatus;

export default function OrdersPage() {
  const [channel, setChannel] = useState<ChannelFilter>('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [payment, setPayment] = useState<PaymentFilter>('');
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null);

  const query = buildQuery({
    page: 1,
    limit: 100,
    channel: channel || undefined,
    status: status || undefined,
    paymentStatus: payment || undefined,
  });

  const ordersQuery = useQuery({
    queryKey: ['orders', query],
    queryFn: () => apiFetch<OrderSummaryDto[]>(`/orders${query}`),
    refetchInterval: 15_000,
  });

  const orders = ordersQuery.data ?? [];

  return (
    <div>
      <PageHeader
        title="Pesanan"
        description="Pesanan dari kasir, QR meja, dan website."
        actions={
          <Button size="sm" onClick={() => void ordersQuery.refetch()}>
            Muat ulang
          </Button>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select
          value={channel}
          onChange={(event) => setChannel(event.target.value as ChannelFilter)}
          className="w-auto"
          aria-label="Filter kanal"
        >
          <option value="">Semua kanal</option>
          {ORDER_CHANNELS.map((item) => (
            <option key={item} value={item}>
              {ORDER_CHANNEL_LABELS[item]}
            </option>
          ))}
        </Select>
        <Select
          value={status}
          onChange={(event) => setStatus(event.target.value as StatusFilter)}
          className="w-auto"
          aria-label="Filter status"
        >
          <option value="">Semua status</option>
          {ORDER_STATUSES.map((item) => (
            <option key={item} value={item}>
              {ORDER_STATUS_LABELS[item]}
            </option>
          ))}
        </Select>
        <Select
          value={payment}
          onChange={(event) => setPayment(event.target.value as PaymentFilter)}
          className="w-auto"
          aria-label="Filter pembayaran"
        >
          <option value="">Semua pembayaran</option>
          {PAYMENT_STATUSES.map((item) => (
            <option key={item} value={item}>
              {PAYMENT_STATUS_LABELS[item]}
            </option>
          ))}
        </Select>
        <span className="ml-auto text-[10px] text-muted">{orders.length} pesanan</span>
      </div>

      {ordersQuery.isLoading && <LoadingState label="Memuat pesanan..." />}
      {ordersQuery.isError && (
        <ErrorState
          description={getApiErrorMessage(ordersQuery.error)}
          action={
            <Button size="sm" onClick={() => void ordersQuery.refetch()}>
              Coba lagi
            </Button>
          }
        />
      )}

      {!ordersQuery.isLoading && !ordersQuery.isError && orders.length === 0 && (
        <EmptyState
          title="Belum ada pesanan"
          description="Pesanan dari kasir, QR meja, dan website muncul di sini."
        />
      )}

      {orders.length > 0 && (
        <Table>
          <thead>
            <tr>
              <Th>No</Th>
              <Th>Kanal</Th>
              <Th>Layanan</Th>
              <Th>Item</Th>
              <Th align="right">Total</Th>
              <Th>Pembayaran</Th>
              <Th>Status</Th>
              <Th>Waktu</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <Tr
                key={order.id}
                className="cursor-pointer"
                onClick={() => setSelectedOrder(order.orderNo)}
              >
                <Td>
                  <b>{order.orderNo}</b>
                </Td>
                <Td>{order.channelLabel}</Td>
                <Td>
                  {order.typeLabel}
                  {order.tableName ? ` · ${order.tableName}` : ''}
                </Td>
                <Td className="max-w-[240px] truncate" title={order.itemSummary}>
                  {order.itemSummary}
                </Td>
                <Td align="right">
                  <b>{formatIDR(order.total)}</b>
                </Td>
                <Td>
                  <Badge
                    tone={
                      order.paymentStatus === 'PAID'
                        ? 'ok'
                        : order.paymentStatus === 'FAILED' || order.paymentStatus === 'REFUNDED'
                          ? 'out'
                          : 'low'
                    }
                  >
                    {order.paymentStatusLabel}
                  </Badge>
                </Td>
                <Td>
                  <Badge tone={orderStatusTone(order.status)}>{order.statusLabel}</Badge>
                </Td>
                <Td className="whitespace-nowrap text-muted">{formatDateTime(order.createdAt)}</Td>
                <Td align="right">
                  <Button
                    size="sm"
                    onClick={(event) => {
                      event.stopPropagation();
                      setSelectedOrder(order.orderNo);
                    }}
                  >
                    Buka
                  </Button>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}

      <OrderDetailModal
        orderNo={selectedOrder}
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        onChanged={() => void ordersQuery.refetch()}
      />
    </div>
  );
}
