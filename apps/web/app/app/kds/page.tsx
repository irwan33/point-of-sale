'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  useToast,
} from '@pos/ui';
import Link from 'next/link';

import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import type { OrderSummaryDto } from '@/lib/types';

const COLUMNS = [
  { status: 'CONFIRMED', title: 'Baru', action: 'Mulai proses', target: 'PREPARING' },
  { status: 'PREPARING', title: 'Diproses', action: 'Tandai siap', target: 'READY' },
  { status: 'READY', title: 'Siap diantar', action: 'Selesaikan', target: 'COMPLETED' },
] as const;

export default function KdsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const ordersQuery = useQuery({
    queryKey: ['orders', 'kds'],
    queryFn: () => apiFetch<OrderSummaryDto[]>('/orders?limit=100'),
    refetchInterval: 10_000,
  });

  const advanceMutation = useMutation({
    mutationFn: async (payload: { orderNo: string; target: string }) =>
      apiFetch(`/orders/${payload.orderNo}/status`, {
        method: 'PATCH',
        body: { status: payload.target, note: '' },
      }),
    onSuccess: () => {
      toast('Status pesanan diperbarui.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const orders = (ordersQuery.data ?? []).filter((order) => order.status !== 'CANCELLED');
  const pending = orders.filter((order) => order.status === 'PENDING_CONFIRMATION');

  return (
    <div>
      <PageHeader
        title="Dapur"
        description="Pesanan yang sudah dikonfirmasi dan siap diproses."
        actions={
          <Button size="sm" onClick={() => void ordersQuery.refetch()}>
            Muat ulang
          </Button>
        }
      />

      {pending.length > 0 && (
        <div className="mb-3 rounded-xl border border-line bg-soft px-3 py-2.5 text-[11px] text-muted">
          <b className="text-ink">{pending.length} pesanan</b> menunggu konfirmasi sebelum masuk
          dapur.{' '}
          <Link href="/app/orders" className="underline">
            Buka Pesanan
          </Link>
        </div>
      )}

      {ordersQuery.isLoading && <LoadingState label="Memuat antrean dapur..." />}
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

      {!ordersQuery.isLoading && !ordersQuery.isError && (
        <div className="grid gap-3 lg:grid-cols-3">
          {COLUMNS.map((column) => {
            const columnOrders = orders.filter((order) => order.status === column.status);

            return (
              <div key={column.status}>
                <div className="mb-2 flex items-center justify-between">
                  <b className="text-[11px]">{column.title}</b>
                  <Badge tone="muted">{columnOrders.length}</Badge>
                </div>
                <div className="space-y-2">
                  {columnOrders.length === 0 ? (
                    <EmptyState title="Kosong" />
                  ) : (
                    columnOrders.map((order) => (
                      <Card key={order.id} className="p-3">
                        <div className="flex items-start justify-between gap-2">
                          <b className="text-[11px]">{order.orderNo}</b>
                          <span className="text-[9px] text-faint">
                            {formatDateTime(order.createdAt)}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[9px] text-muted">
                          {order.tableName ? `${order.tableName} · ` : ''}
                          {order.channelLabel}
                          {order.customerName ? ` · ${order.customerName}` : ''}
                        </div>
                        {order.pendingItemSummary ? (
                          // Pesanan tambahan meja: dapur hanya membuat item baru; item lama sudah diantar.
                          <div className="my-2 border-y border-[#f0f0ee] py-2 text-[10px]">
                            <p className="font-bold text-ink">
                              Tambahan: {order.pendingItemSummary}
                            </p>
                            <p className="mt-0.5 text-faint">Semua item meja: {order.itemSummary}</p>
                          </div>
                        ) : (
                          <p className="my-2 border-y border-[#f0f0ee] py-2 text-[10px] text-ink">
                            {order.itemSummary}
                          </p>
                        )}
                        <Button
                          variant="dark"
                          className="w-full"
                          disabled={advanceMutation.isPending}
                          onClick={() =>
                            advanceMutation.mutate({
                              orderNo: order.orderNo,
                              target: column.target,
                            })
                          }
                        >
                          {column.action}
                        </Button>
                      </Card>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
