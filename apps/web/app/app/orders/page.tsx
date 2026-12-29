'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
import { Button, EmptyState, ErrorState, LoadingState, Modal, cn, useToast } from '@pos/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { useAuth } from '@/components/providers/auth-provider';
import { OrderDetailModal } from '@/components/staff/order-detail-modal';
import { ReceiptView } from '@/components/staff/receipt-view';
import { apiFetch, buildQuery, getApiErrorMessage } from '@/lib/api';
import type { OrderDto, OrderItemDto, OrderSummaryDto, ReceiptResponse } from '@/lib/types';
import { useIsPhone } from '@/lib/use-phone';

type ChannelFilter = '' | OrderChannel;
type StatusFilter = '' | OrderStatus;
type PaymentFilter = '' | PaymentStatus;
type PayMethod = 'CASH' | 'QRIS' | 'CARD';

const STATUS_SHORT: Record<OrderStatus, { label: string; className: string }> = {
  PENDING_CONFIRMATION: { label: 'Menunggu', className: 'bg-[#fbe4e4] text-out' },
  CONFIRMED: { label: 'Dikonfirmasi', className: 'bg-[#fdf1cf] text-[#8a5a00]' },
  PREPARING: { label: 'Diproses', className: 'bg-[#fdf1cf] text-[#8a5a00]' },
  READY: { label: 'Siap', className: 'bg-[#e3f3ea] text-ok' },
  COMPLETED: { label: 'Selesai', className: 'bg-[#e3f3ea] text-ok' },
  CANCELLED: { label: 'Dibatalkan', className: 'bg-out text-white' },
};

const PAY_METHODS: Array<{ value: PayMethod; label: string }> = [
  { value: 'CASH', label: 'Tunai' },
  { value: 'QRIS', label: 'QRIS' },
  { value: 'CARD', label: 'Kartu' },
];

/** Open order: dine-in yang belum dibayar (termasuk yang sudah diantar); hanya ini yang bisa ditambah item. */
function isOpenOrder(order: Pick<OrderSummaryDto, 'type' | 'paymentStatus' | 'status'>): boolean {
  return order.type === 'DINE_IN' && order.paymentStatus === 'UNPAID' && order.status !== 'CANCELLED';
}

// Open order yang sudah Selesai berarti sudah diantar ke meja tetapi belum dibayar.
function statusPill(order: Pick<OrderSummaryDto, 'type' | 'paymentStatus' | 'status'>) {
  return order.status === 'COMPLETED' && isOpenOrder(order)
    ? { label: 'Diantar', className: 'bg-[#e3f3ea] text-ok' }
    : STATUS_SHORT[order.status];
}

function timeOf(value: string): string {
  return new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' })
    .format(new Date(value))
    .replace('.', ':');
}

function orderTitle(
  order: Pick<OrderSummaryDto, 'tableName' | 'typeLabel' | 'customerName' | 'channel'>,
) {
  const place = order.tableName ?? (order.channel === 'WEBSITE' ? 'Web Order' : order.typeLabel);
  return order.customerName ? `${place} · ${order.customerName}` : place;
}

function paymentText(order: OrderSummaryDto | OrderDto): string {
  if (isOpenOrder(order)) return 'Open Order (Bayar Nanti)';
  const method = order.paymentMethod ? ` (${order.paymentMethodLabel ?? order.paymentMethod})` : '';
  return `${order.paymentStatusLabel}${method}`;
}

function Pill({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-semibold', className)}>
      {children}
    </span>
  );
}

export default function OrdersPage() {
  const isPhone = useIsPhone();
  const [channel, setChannel] = useState<ChannelFilter>('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [payment, setPayment] = useState<PaymentFilter>('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Kembali dari Kasir setelah tambah pesanan: ?order=NO memilih pesanan itu.
  useEffect(() => {
    const orderNo = new URLSearchParams(window.location.search).get('order');
    if (orderNo) {
      setSelected(orderNo);
      setSheetOpen(true);
    }
  }, []);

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

  const keyword = search.trim().toLowerCase();
  const orders = (ordersQuery.data ?? []).filter(
    (order) =>
      !keyword ||
      [order.orderNo, order.customerName, order.tableName]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(keyword)),
  );
  const activeNo = selected ?? (isPhone ? null : (orders[0]?.orderNo ?? null));

  function select(orderNo: string) {
    setSelected(orderNo);
    setSheetOpen(true);
  }

  const filterClass =
    'h-10 rounded-full bg-soft px-4 text-[14px] font-semibold text-ink outline-none';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-ink">Pesanan</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            Pesanan masuk dari kasir, QR meja, dan website dalam satu daftar.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void ordersQuery.refetch()}
          className="flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-[13px] font-semibold text-[#4a3fa8] shadow-soft transition hover:border-[#cfc7f2]"
        >
          <span aria-hidden="true">↻</span> Muat ulang
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface shadow-soft p-3">
        <label className="flex h-10 min-w-[220px] flex-1 items-center gap-2 rounded-full border border-line bg-surface px-4">
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-ink"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <circle cx="11" cy="11" r="6" />
            <path d="m20 20-4.5-4.5" />
          </svg>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari no. pesanan atau nama..."
            aria-label="Cari pesanan"
            className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted"
          />
        </label>
        <select
          value={channel}
          onChange={(event) => setChannel(event.target.value as ChannelFilter)}
          className={filterClass}
          aria-label="Filter kanal"
        >
          <option value="">Semua kanal</option>
          {ORDER_CHANNELS.map((item) => (
            <option key={item} value={item}>
              {ORDER_CHANNEL_LABELS[item]}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value as StatusFilter)}
          className={filterClass}
          aria-label="Filter status"
        >
          <option value="">Semua status</option>
          {ORDER_STATUSES.map((item) => (
            <option key={item} value={item}>
              {ORDER_STATUS_LABELS[item]}
            </option>
          ))}
        </select>
        <select
          value={payment}
          onChange={(event) => setPayment(event.target.value as PaymentFilter)}
          className={filterClass}
          aria-label="Filter pembayaran"
        >
          <option value="">Semua pembayaran</option>
          {PAYMENT_STATUSES.map((item) => (
            <option key={item} value={item}>
              {PAYMENT_STATUS_LABELS[item]}
            </option>
          ))}
        </select>
        <span className="rounded-full bg-soft px-3 py-1.5 font-mono text-[12px] text-muted">
          {orders.length} pesanan
        </span>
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
        <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
          <ul className="min-w-0 space-y-2">
            {orders.map((order) => {
              const short = statusPill(order);
              const active = order.orderNo === activeNo;
              const cancelled = order.status === 'CANCELLED';
              return (
                <li key={order.id}>
                  <button
                    type="button"
                    onClick={() => select(order.orderNo)}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-2xl border-2 bg-surface px-4 py-3.5 text-left shadow-soft transition',
                      active ? 'border-action' : 'border-line hover:border-[#cfc7f2]',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={cn('font-mono text-[14px] font-semibold', active ? 'text-action' : 'text-ink')}>
                          #{order.orderNo}
                        </span>
                        <Pill className="bg-soft text-muted">{order.channelLabel}</Pill>
                        {isOpenOrder(order) && (
                          <Pill className="bg-[#fde9d6] text-[#9a5b12]">Open Order</Pill>
                        )}
                        <Pill className={short.className}>{short.label}</Pill>
                      </div>
                      <p
                        className={cn(
                          'mt-1 truncate text-[17px] font-semibold',
                          cancelled ? 'text-muted line-through' : 'text-ink',
                        )}
                      >
                        {orderTitle(order)}
                      </p>
                      <p className="mt-0.5 truncate text-[12px] text-muted">
                        Pukul {timeOf(order.createdAt)} · {order.lineCount} menu ·{' '}
                        {paymentText(order)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-2">
                      <span
                        className={cn(
                          'font-mono text-[14px] font-semibold',
                          cancelled ? 'text-muted line-through' : 'text-ink',
                        )}
                      >
                        {formatIDR(order.total)}
                      </span>
                      <span aria-hidden="true" className="text-[18px] leading-none text-muted">
                        ›
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>

          {!isPhone && activeNo && (
            <div className="sticky top-0 min-w-0 rounded-2xl bg-surface shadow-soft p-5">
              <OrderPanel orderNo={activeNo} onChanged={() => void ordersQuery.refetch()} />
            </div>
          )}
        </div>
      )}

      {isPhone && (
        <Modal
          open={Boolean(selected) && sheetOpen}
          onClose={() => setSheetOpen(false)}
          label="Detail pesanan"
          placement="bottom"
          size="md"
        >
          {selected && (
            <OrderPanel orderNo={selected} onChanged={() => void ordersQuery.refetch()} />
          )}
        </Modal>
      )}
    </div>
  );
}

function OrderPanel({ orderNo, onChanged }: { orderNo: string; onChanged: () => void }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [choosingMethod, setChoosingMethod] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [editingItem, setEditingItem] = useState<OrderItemDto | null>(null);

  const orderQuery = useQuery({
    queryKey: ['order', orderNo],
    queryFn: () => apiFetch<OrderDto>(`/orders/${orderNo}`),
  });
  const receiptQuery = useQuery({
    queryKey: ['receipt', orderNo],
    queryFn: () => apiFetch<ReceiptResponse>(`/orders/${orderNo}/receipt`),
    enabled: showReceipt,
  });

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['orders'] });
    void queryClient.invalidateQueries({ queryKey: ['order', orderNo] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['tables'] });
    onChanged();
  }

  const payMutation = useMutation({
    mutationFn: async (method: PayMethod) => {
      const paid = await apiFetch<OrderDto>(`/orders/${orderNo}/payments`, {
        method: 'POST',
        body: { method },
      });
      // Tutup = selesaikan bila dapur sudah menandai siap; selain itu tetap di alur dapur.
      if (paid.status === 'READY') {
        return apiFetch<OrderDto>(`/orders/${orderNo}/status`, {
          method: 'PATCH',
          body: { status: 'COMPLETED', note: '' },
        });
      }
      return paid;
    },
    onSuccess: (order) => {
      toast(
        order.status === 'COMPLETED'
          ? 'Pembayaran diterima, pesanan ditutup.'
          : 'Pembayaran diterima.',
        'success',
      );
      setChoosingMethod(false);
      refresh();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const advanceMutation = useMutation({
    mutationFn: (target: string) =>
      apiFetch<OrderDto>(`/orders/${orderNo}/status`, {
        method: 'PATCH',
        body: { status: target, note: '' },
      }),
    onSuccess: () => {
      toast('Status pesanan diperbarui.', 'success');
      refresh();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  if (orderQuery.isLoading) return <LoadingState label="Memuat pesanan..." />;
  if (orderQuery.isError || !orderQuery.data) {
    return <ErrorState description={getApiErrorMessage(orderQuery.error)} />;
  }

  const order = orderQuery.data;
  const open = isOpenOrder(order);
  const short = statusPill(order);
  const unpaid = order.paymentStatus !== 'PAID' && order.status !== 'CANCELLED';
  const firstTime = order.items[0]?.createdAt;
  const itemsEditable =
    order.status !== 'CANCELLED' && (order.paymentStatus === 'UNPAID' || order.paymentStatus === 'PAID');

  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-[12px] text-muted">
            #{order.orderNo} · {order.channelLabel} · {timeOf(order.createdAt)}
          </p>
          <h2 className="mt-1 text-[20px] font-bold tracking-tight text-ink">
            {orderTitle(order)}
          </h2>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
          {open && <Pill className="bg-[#fde9d6] text-[#9a5b12]">Open Order</Pill>}
          <Pill className={short.className}>{short.label}</Pill>
        </div>
      </div>

      <p className="mb-2 mt-4 text-[14px] font-semibold text-ink">Rincian Item</p>
      <ul className="space-y-1.5">
        {order.items.map((item) => {
          const extra = item.modifiers.map((modifier) => modifier.name);
          if (item.note) extra.push(item.note);
          // Item yang dibuat sama dengan item pertama dianggap pesanan awal; sisanya tambahan.
          const round = item.createdAt === firstTime ? 'Pesanan Awal' : 'Tambahan';
          const content = (
            <>
              <span className="w-7 shrink-0 font-mono text-[13px] text-ink">{item.quantity}x</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] text-ink">{item.name}</p>
                <p className="truncate text-[11px] text-muted">
                  {[...extra, `${round} · ${timeOf(item.createdAt)}`].join(' · ')}
                </p>
              </div>
              <span className="shrink-0 font-mono text-[12px] font-semibold text-ink">
                {formatIDR(item.lineTotal)}
              </span>
            </>
          );
          return (
            <li key={item.id}>
              {itemsEditable ? (
                <button
                  type="button"
                  onClick={() => setEditingItem(item)}
                  aria-label={`Ubah item ${item.name}`}
                  className="flex w-full items-center gap-3 rounded-xl bg-[#f3f1fb] px-3 py-2.5 text-left transition hover:bg-accent"
                >
                  {content}
                </button>
              ) : (
                <div className="flex items-center gap-3 rounded-xl bg-[#f3f1fb] px-3 py-2.5">{content}</div>
              )}
            </li>
          );
        })}
      </ul>

      {open && (
        <button
          type="button"
          onClick={() => router.push(`/app/pos?tambah=${encodeURIComponent(order.orderNo)}`)}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-soft py-3 text-[14px] font-semibold text-ink transition hover:bg-accent"
        >
          <span aria-hidden="true">+</span> Tambah Pesanan
        </button>
      )}

      {order.note && (
        <p className="mt-3 rounded-lg bg-soft px-3 py-3 text-[12px] text-muted">
          Catatan: {order.note}
        </p>
      )}

      <div className="mt-3 rounded-2xl bg-[#f3f1fb] px-3.5 py-3">
        <div className="flex items-center justify-between gap-2 border-b border-line pb-1.5 text-[12px]">
          <span className="text-muted">Status Pembayaran</span>
          <span className="font-semibold text-ink">
            {open ? 'Open Order · Bayar Nanti' : paymentText(order)}
          </span>
        </div>
        {order.discountAmount > 0 && (
          <div className="mt-1.5 flex justify-between text-[12px] text-muted">
            <span>Diskon</span>
            <span className="font-mono">- {formatIDR(order.discountAmount)}</span>
          </div>
        )}
        {order.serviceAmount + order.taxAmount > 0 && (
          <div className="mt-1.5 flex justify-between text-[12px] text-muted">
            <span>Layanan & pajak</span>
            <span className="font-mono">{formatIDR(order.serviceAmount + order.taxAmount)}</span>
          </div>
        )}
        {order.shippingAmount > 0 && (
          <div className="mt-1.5 flex justify-between text-[12px] text-muted">
            <span>Ongkir</span>
            <span className="font-mono">{formatIDR(order.shippingAmount)}</span>
          </div>
        )}
        <div className="mt-1.5 flex items-center justify-between text-ink">
          <span className="text-[16px] font-semibold">Total</span>
          <span className="text-[24px] font-bold text-action">{formatIDR(order.total)}</span>
        </div>
      </div>

      {choosingMethod ? (
        <div className="mt-3 rounded-xl border border-line p-3">
          <p className="mb-2 text-[13px] font-semibold text-ink">Bayar dengan</p>
          <div className="grid grid-cols-3 gap-2">
            {PAY_METHODS.map((method) => (
              <button
                key={method.value}
                type="button"
                disabled={payMutation.isPending}
                onClick={() => payMutation.mutate(method.value)}
                className="rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift py-2.5 text-[13px] font-semibold text-white hover:bg-hover disabled:opacity-60"
              >
                {method.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setChoosingMethod(false)}
            className="mt-2 w-full py-1 text-[12px] text-muted underline"
          >
            Batal
          </button>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setShowReceipt(true)}
            className="flex items-center justify-center gap-2 rounded-full border border-line bg-surface py-3 text-[14px] font-semibold text-[#4a3fa8] shadow-soft hover:border-[#cfc7f2]"
          >
            <span aria-hidden="true">⎙</span> Cetak Struk
          </button>
          {unpaid ? (
            <button
              type="button"
              onClick={() => setChoosingMethod(true)}
              className="flex items-center justify-center gap-2 rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift py-3 text-[14px] font-semibold text-white hover:bg-hover"
            >
              <span aria-hidden="true">✓</span> Bayar & Tutup
            </button>
          ) : order.canAdvance && order.nextStatus ? (
            <button
              type="button"
              disabled={advanceMutation.isPending}
              onClick={() => advanceMutation.mutate(order.nextStatus!)}
              className="rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift py-3 text-[14px] font-semibold text-white hover:bg-hover disabled:opacity-60"
            >
              {order.nextStatusLabel ?? 'Lanjutkan'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowMore(true)}
              className="rounded-full border border-line bg-surface py-3 text-[14px] font-semibold text-[#4a3fa8] shadow-soft hover:border-[#cfc7f2]"
            >
              Detail & riwayat
            </button>
          )}
        </div>
      )}

      {/* Batal, refund dan riwayat tetap lewat modal detail yang sudah ada. */}
      <button
        type="button"
        onClick={() => setShowMore(true)}
        className="mt-3 w-full text-center text-[12px] text-muted underline hover:text-ink"
      >
        Aksi lain (batal, refund, riwayat)
      </button>

      <ItemEditModal
        order={order}
        item={editingItem}
        onClose={() => setEditingItem(null)}
        onSaved={() => {
          setEditingItem(null);
          refresh();
        }}
      />

      <OrderDetailModal
        orderNo={showMore ? orderNo : null}
        open={showMore}
        onClose={() => setShowMore(false)}
        onChanged={refresh}
      />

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
    </div>
  );
}

/** Popup saat item di Rincian Item ditekan: ubah jumlah/catatan atau hapus, dengan alasan wajib. */
function ItemEditModal({
  order,
  item,
  onClose,
  onSaved,
}: {
  order: OrderDto;
  item: OrderItemDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const { staff } = useAuth();
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (item) {
      setQuantity(item.quantity);
      setNote(item.note);
      setReason('');
    }
  }, [item]);

  const paid = order.paymentStatus === 'PAID';
  const canRefund = Boolean(staff?.permissions.includes('refund_order'));
  const methodLabel = order.paymentMethodLabel ?? 'Tunai';

  const mutation = useMutation({
    mutationFn: (nextQuantity: number) =>
      apiFetch<OrderDto>(`/orders/${order.orderNo}/items/${item?.id ?? ''}`, {
        method: 'PATCH',
        body: { quantity: nextQuantity, note: note.trim(), reason: reason.trim() },
      }),
    onSuccess: (updated, nextQuantity) => {
      const refund = paid ? order.total - updated.total : 0;
      toast(
        refund > 0
          ? `Item diperbarui. Refund ${formatIDR(refund)} (${methodLabel}).`
          : nextQuantity === 0
            ? 'Item dihapus.'
            : 'Item diperbarui.',
        'success',
      );
      onSaved();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  if (!item) return null;

  const onlyItem = order.items.length === 1;
  const changed = quantity !== item.quantity || note.trim() !== item.note;
  const ready = reason.trim().length > 0 && !mutation.isPending;
  const needsRefundRight = paid && !canRefund;

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={item.name}
      description={`${formatIDR(item.unitPrice)} / item`}
      footer={
        <>
          <Button
            variant="ghost"
            className="flex-1 text-out"
            disabled={!ready || onlyItem || needsRefundRight}
            onClick={() => mutation.mutate(0)}
          >
            Hapus item
          </Button>
          <Button
            variant="dark"
            className="flex-1"
            disabled={!ready || !changed || quantity < 1 || (needsRefundRight && quantity < item.quantity)}
            onClick={() => mutation.mutate(quantity)}
          >
            Simpan
          </Button>
        </>
      }
    >
      <div className="flex items-center justify-between rounded-lg bg-soft px-3 py-2.5">
        <span className="text-[13px] text-muted">Jumlah</span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setQuantity((value) => Math.max(1, value - 1))}
            disabled={quantity <= 1}
            aria-label={`Kurangi jumlah ${item.name}`}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-surface text-[18px] text-ink shadow-sm disabled:opacity-40"
          >
            −
          </button>
          <span className="w-6 text-center text-[15px] font-semibold" aria-label={`Jumlah ${item.name}`}>
            {quantity}
          </span>
          <button
            type="button"
            onClick={() => setQuantity((value) => Math.min(999, value + 1))}
            disabled={paid && quantity >= item.quantity}
            aria-label={`Tambah jumlah ${item.name}`}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-[18px] text-ink disabled:opacity-40"
          >
            +
          </button>
        </div>
      </div>
      <input
        value={note}
        onChange={(event) => setNote(event.target.value)}
        maxLength={120}
        placeholder="Catatan item (opsional)"
        aria-label="Catatan item"
        className="mt-2 h-10 w-full rounded-lg bg-soft px-3 text-[14px] text-ink outline-none placeholder:text-muted"
      />
      <input
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        maxLength={160}
        placeholder="Alasan perubahan (wajib)"
        aria-label="Alasan perubahan item"
        className="mt-2 h-10 w-full rounded-lg bg-soft px-3 text-[14px] text-ink outline-none placeholder:text-muted"
      />
      <p className="mt-2 text-[11px] text-muted">
        Stok bahan dari item yang dikurangi atau dihapus dikembalikan.
        {paid && ` Pesanan sudah lunas: jumlah hanya bisa dikurangi dan selisih total direfund ke ${methodLabel}.`}
        {onlyItem && ' Item terakhir tidak bisa dihapus; gunakan batal atau refund pesanan.'}
      </p>
      {needsRefundRight && (
        <p className="mt-1 text-[11px] text-out">Mengurangi item pesanan lunas butuh izin refund.</p>
      )}
    </Modal>
  );
}
