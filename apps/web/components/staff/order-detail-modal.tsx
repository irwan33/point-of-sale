'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CANCEL_REASONS, formatIDR } from '@pos/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  Select,
  Switch,
  useToast,
} from '@pos/ui';
import { useState } from 'react';

import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { modifierLabels } from '@/lib/modifier-picker';
import type { OrderDto, ReceiptResponse } from '@/lib/types';

import { OrderStatusBadges } from './order-status';
import { ReceiptView } from './receipt-view';

type ActionMode = 'cancel' | 'refund' | null;

interface ActionPayload {
  kind: 'advance' | 'pay' | 'cancel' | 'refund';
  reason?: string;
  returnStock?: boolean;
}

export function OrderDetailModal({
  orderNo,
  open,
  onClose,
  onChanged,
}: {
  orderNo: string | null;
  open: boolean;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [mode, setMode] = useState<ActionMode>(null);
  const [reason, setReason] = useState('');
  const [returnStock, setReturnStock] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);

  const orderQuery = useQuery({
    queryKey: ['order', orderNo],
    queryFn: () => apiFetch<OrderDto>(`/orders/${orderNo}`),
    enabled: Boolean(open && orderNo),
  });

  const receiptQuery = useQuery({
    queryKey: ['receipt', orderNo],
    queryFn: () => apiFetch<ReceiptResponse>(`/orders/${orderNo}/receipt`),
    enabled: Boolean(open && showReceipt && orderNo),
  });

  const actionMutation = useMutation({
    mutationFn: async (payload: ActionPayload) => {
      if (!orderNo) {
        throw new Error('Pesanan tidak ditemukan.');
      }

      if (payload.kind === 'advance') {
        const order = orderQuery.data;
        if (!order?.nextStatus) {
          throw new Error('Pesanan tidak memiliki status berikutnya.');
        }

        return apiFetch<OrderDto>(`/orders/${orderNo}/status`, {
          method: 'PATCH',
          body: {
            status: order.nextStatus,
            note: '',
          },
        });
      }

      if (payload.kind === 'pay') {
        return apiFetch<OrderDto>(`/orders/${orderNo}/payments`, {
          method: 'POST',
          body: { method: 'CASH' },
        });
      }

      if (payload.kind === 'cancel') {
        return apiFetch<OrderDto>(`/orders/${orderNo}/cancel`, {
          method: 'POST',
          body: {
            reason: payload.reason || 'Dibatalkan staf',
            returnStock: payload.returnStock ?? false,
          },
        });
      }

      return apiFetch<OrderDto>(`/orders/${orderNo}/refund`, {
        method: 'POST',
        body: { reason: payload.reason || 'Refund staf' },
      });
    },
    onSuccess: () => {
      toast('Aksi pesanan berhasil.', 'success');
      setMode(null);
      setReason('');
      setReturnStock(false);
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['order', orderNo] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['tables'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
      void queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
      onChanged?.();
    },
    onError: (error) => {
      toast(getApiErrorMessage(error), 'error');
    },
  });

  const order = orderQuery.data;
  const refundOnCancel = order?.paymentStatus === 'PAID' && order.total > 0;

  function closeAll() {
    setMode(null);
    setReason('');
    setReturnStock(false);
    setShowReceipt(false);
    onClose();
  }

  return (
    <>
      <Modal
        open={open}
        onClose={closeAll}
        size="lg"
        title={orderNo ?? 'Detail pesanan'}
        description={
          order
            ? `${order.channelLabel} · ${order.typeLabel}${
                order.tableName ? ` · ${order.tableName}` : ''
              } · ${formatDateTime(order.createdAt)}`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={closeAll} className="flex-1">
              Tutup
            </Button>
            {order && !mode && (
              <>
                {order.canAdvance && order.nextStatus && (
                  <Button
                    variant="dark"
                    className="flex-1"
                    onClick={() => actionMutation.mutate({ kind: 'advance' })}
                    disabled={actionMutation.isPending}
                  >
                    {order.nextStatusLabel ?? 'Lanjutkan'}
                  </Button>
                )}
                {order.paymentStatus !== 'PAID' && order.status !== 'CANCELLED' && (
                  <Button
                    className="flex-1"
                    onClick={() => actionMutation.mutate({ kind: 'pay' })}
                    disabled={actionMutation.isPending}
                  >
                    Tandai lunas
                  </Button>
                )}
              </>
            )}
          </>
        }
      >
        {orderQuery.isLoading && <LoadingState label="Memuat pesanan..." />}
        {orderQuery.isError && (
          <ErrorState
            description={getApiErrorMessage(orderQuery.error)}
            action={
              <Button size="sm" onClick={() => void orderQuery.refetch()}>
                Coba lagi
              </Button>
            }
          />
        )}

        {order && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <OrderStatusBadges
                status={order.status}
                statusLabel={order.statusLabel}
                paymentStatus={order.paymentStatus}
                paymentStatusLabel={order.paymentStatusLabel}
              />
              {order.reservationExpiresAt && order.status === 'PENDING_CONFIRMATION' && (
                <Badge tone="low">Reservasi terbatas</Badge>
              )}
            </div>

            {(order.customerName || order.customerPhone) && (
              <div className="rounded-lg border border-line bg-soft p-3 text-[11px]">
                <b>{order.customerName ?? 'Pelanggan'}</b>
                {order.customerPhone && (
                  <span className="ml-2 text-muted">{order.customerPhone}</span>
                )}
              </div>
            )}

            <div className="space-y-1">
              {order.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-3 border-b border-line py-2 text-[11px] last:border-0"
                >
                  <div>
                    <div>
                      <b>{item.quantity}×</b> {item.name}
                    </div>
                    {(item.modifiers.length > 0 || item.note) && (
                      <div className="mt-0.5 text-[10px] text-muted">
                        {[...modifierLabels(item.modifiers), item.note]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                  <b className="whitespace-nowrap">{formatIDR(item.lineTotal)}</b>
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-line bg-soft p-3">
              <div className="flex justify-between text-[10px] text-muted">
                <span>Subtotal</span>
                <span>{formatIDR(order.subtotal)}</span>
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-muted">
                <span>Diskon</span>
                <span>− {formatIDR(order.discountAmount)}</span>
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-muted">
                <span>Layanan & pajak</span>
                <span>{formatIDR(order.serviceAmount + order.taxAmount)}</span>
              </div>
              {order.shippingAmount > 0 && (
                <div className="mt-1 flex justify-between text-[10px] text-muted">
                  <span>Ongkir</span>
                  <span>{formatIDR(order.shippingAmount)}</span>
                </div>
              )}
              {order.roundingAmount !== 0 && (
                <div className="mt-1 flex justify-between text-[10px] text-muted">
                  <span>Pembulatan</span>
                  <span>{formatIDR(order.roundingAmount)}</span>
                </div>
              )}
              <div className="mt-2 flex justify-between border-t border-line pt-2 text-[12px] font-bold">
                <span>Total</span>
                <span>{formatIDR(order.total)}</span>
              </div>
            </div>

            {order.note && (
              <p className="rounded-lg border border-line bg-surface p-2 text-[10px] text-muted">
                Catatan: {order.note}
              </p>
            )}

            <div>
              <h3 className="mb-1 text-[11px] font-bold">Riwayat</h3>
              <div className="border-l-2 border-line pl-3">
                {order.statusHistory.map((history) => (
                  <div key={history.id} className="relative mb-2 text-[10px] text-muted">
                    <span className="absolute -left-[17px] top-1 h-1.5 w-1.5 rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift" />
                    <b className="text-ink">{history.toStatusLabel}</b> ·{' '}
                    {formatDateTime(history.createdAt)} · {history.actorName}
                    {history.note ? ` · ${history.note}` : ''}
                  </div>
                ))}
              </div>
            </div>

            {mode === 'cancel' && (
              <div className="rounded-xl border border-line p-3">
                <h3 className="mb-2 text-[12px] font-bold">Batalkan pesanan</h3>
                <Field label="Alasan">
                  <Select value={reason} onChange={(event) => setReason(event.target.value)}>
                    <option value="">Pilih alasan</option>
                    {CANCEL_REASONS.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="mt-2">
                  <Switch
                    checked={returnStock}
                    onChange={(event) => setReturnStock(event.target.checked)}
                    label="Bahan belum terpakai, kembalikan stok"
                  />
                </div>
                {refundOnCancel && (
                  <p className="mt-2 text-[11px] text-out">
                    Pesanan sudah lunas. Membatalkan akan mencatat refund {formatIDR(order.total)}; kembalikan uang ke pelanggan.
                  </p>
                )}
                <div className="mt-3 flex gap-2">
                  <Button variant="ghost" onClick={() => setMode(null)} className="flex-1">
                    Batal
                  </Button>
                  <Button
                    variant="danger"
                    className="flex-1"
                    disabled={!reason || actionMutation.isPending}
                    onClick={() => actionMutation.mutate({ kind: 'cancel', reason, returnStock })}
                  >
                    {refundOnCancel ? `Batalkan & refund ${formatIDR(order.total)}` : 'Batalkan pesanan'}
                  </Button>
                </div>
              </div>
            )}

            {mode === 'refund' && (
              <div className="rounded-xl border border-line p-3">
                <h3 className="mb-2 text-[12px] font-bold">Refund pesanan</h3>
                <Field label="Alasan">
                  <Input value={reason} onChange={(event) => setReason(event.target.value)} />
                </Field>
                <div className="mt-3 flex gap-2">
                  <Button variant="ghost" onClick={() => setMode(null)} className="flex-1">
                    Batal
                  </Button>
                  <Button
                    variant="danger"
                    className="flex-1"
                    disabled={!reason || actionMutation.isPending}
                    onClick={() => actionMutation.mutate({ kind: 'refund', reason })}
                  >
                    Proses refund
                  </Button>
                </div>
              </div>
            )}

            {!mode && (
              <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                <Button size="sm" onClick={() => setShowReceipt(true)}>
                  Struk
                </Button>
                {order.canCancel && (
                  <Button size="sm" variant="danger" onClick={() => setMode('cancel')}>
                    Batalkan
                  </Button>
                )}
                {order.paymentStatus === 'PAID' && (
                  <Button size="sm" onClick={() => setMode('refund')}>
                    Refund
                  </Button>
                )}
              </div>
            )}

            {!order.items.length && <EmptyState title="Pesanan tanpa item" />}
          </div>
        )}
      </Modal>

      <Modal
        open={showReceipt}
        onClose={() => setShowReceipt(false)}
        size="sm"
        title="Struk"
        footer={
          <>
            <Button variant="ghost" onClick={() => setShowReceipt(false)} className="flex-1">
              Tutup
            </Button>
            <Button variant="dark" onClick={() => window.print()} className="flex-1">
              Cetak
            </Button>
          </>
        }
      >
        {receiptQuery.isLoading && <LoadingState label="Menyiapkan struk..." />}
        {receiptQuery.isError && (
          <ErrorState description={getApiErrorMessage(receiptQuery.error)} />
        )}
        {receiptQuery.data && <ReceiptView data={receiptQuery.data} />}
      </Modal>
    </>
  );
}
