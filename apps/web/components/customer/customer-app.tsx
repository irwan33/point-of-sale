'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { computeOrderTotals, createIdempotencyKey, formatIDR } from '@pos/shared';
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
  cn,
  useToast,
} from '@pos/ui';
import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { apiFetch, buildQuery, getApiErrorMessage } from '@/lib/api';
import { formatDateTime, orderStatusTone, paymentStatusTone } from '@/lib/format';
import type {
  PublicMenuResponse,
  PublicOrderDto,
  PublicProductDto,
  PublicStore,
  PublicStoreResponse,
} from '@/lib/types';

type CustomerMode = 'QR' | 'WEB';
type View = 'form' | 'menu' | 'cart' | 'orders' | 'track' | 'pay';

interface CustomerLine {
  key: string;
  productId: string;
  name: string;
  imageUrl: string;
  unitPrice: number;
  quantity: number;
  modifierIds: string[];
  modifierNames: string[];
  note: string;
}

export function CustomerApp({ mode, token }: { mode: CustomerMode; token?: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [view, setView] = useState<View>(mode === 'QR' ? 'menu' : 'form');
  const [webReady, setWebReady] = useState(mode === 'QR');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [tableId, setTableId] = useState('');
  const [formError, setFormError] = useState('');
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CustomerLine[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<PublicProductDto | null>(null);
  const [selectedModifiers, setSelectedModifiers] = useState<string[]>([]);
  const [itemQuantity, setItemQuantity] = useState(1);
  const [itemNote, setItemNote] = useState('');
  const [paymentMode, setPaymentMode] = useState<'CASHIER' | 'NOW'>('CASHIER');
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [createdOrder, setCreatedOrder] = useState<PublicOrderDto | null>(null);
  const [selectedOrderNo, setSelectedOrderNo] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => createIdempotencyKey('web'));
  const [paying, setPaying] = useState(false);

  const storeQuery = useQuery({
    queryKey: ['public-store'],
    queryFn: () => apiFetch<PublicStoreResponse>('/public/store', { token: null }),
    enabled: mode === 'WEB',
    staleTime: 30_000,
  });

  const menuQuery = useQuery({
    queryKey: ['public-menu', mode, token ?? ''],
    queryFn: () =>
      apiFetch<PublicMenuResponse>(
        `/public/menu${buildQuery({
          channel: mode,
          token: mode === 'QR' ? token : undefined,
        })}`,
        { token: null },
      ),
    enabled: mode === 'QR' ? Boolean(token) : webReady,
    retry: false,
  });

  const accessQuery =
    mode === 'QR' ? buildQuery({ token }) : buildQuery({ sessionId: sessionId ?? undefined });

  const ordersQuery = useQuery({
    queryKey: ['public-orders', mode, token ?? '', sessionId ?? ''],
    queryFn: () => apiFetch<PublicOrderDto[]>(`/public/orders${accessQuery}`, { token: null }),
    enabled: Boolean(mode === 'QR' ? token : sessionId),
  });

  const store: PublicStore | undefined = menuQuery.data?.store ?? storeQuery.data?.store;
  const table = menuQuery.data?.table ?? null;

  useEffect(() => {
    if (!store) {
      return;
    }

    setPaymentMode(store.qrPaymentMode === 'NOW' ? 'NOW' : 'CASHIER');
  }, [store]);

  useEffect(() => {
    if (menuQuery.data?.session?.id) {
      setSessionId(menuQuery.data.session.id);
    }
  }, [menuQuery.data?.session?.id]);

  const menu = menuQuery.data;
  const orders = ordersQuery.data ?? [];
  const selectedOrder =
    createdOrder?.orderNo === selectedOrderNo
      ? createdOrder
      : (orders.find((order) => order.orderNo === selectedOrderNo) ?? null);

  const products = useMemo(() => menu?.products ?? [], [menu?.products]);
  const categories = useMemo(
    () => ['All', ...Array.from(new Set(products.map((product) => product.category.name)))],
    [products],
  );

  const visibleProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    return products.filter((product) => {
      if (category !== 'All' && product.category.name !== category) {
        return false;
      }
      return !query || `${product.name} ${product.description}`.toLowerCase().includes(query);
    });
  }, [products, category, search]);

  const subtotal = cart.reduce((total, line) => total + line.unitPrice * line.quantity, 0);
  const totals = computeOrderTotals({
    subtotal,
    discountPercent: 0,
    serviceRate: store?.pricing.serviceRate ?? 0,
    taxRate: store?.pricing.taxRate ?? 0,
    rounding: store?.pricing.rounding ?? 0,
  });

  function invalidatePublicData() {
    void queryClient.invalidateQueries({ queryKey: ['public-orders'] });
    void queryClient.invalidateQueries({ queryKey: ['public-menu'] });
    void queryClient.invalidateQueries({ queryKey: ['public-store'] });
  }

  function submitForm() {
    if (name.trim().length < 2) {
      setFormError('Isi nama Anda.');
      return;
    }
    if (!/^[0-9+ -]{8,}$/.test(phone.trim())) {
      setFormError('Isi nomor telepon yang valid.');
      return;
    }
    if (!tableId) {
      setFormError('Pilih nomor meja Anda.');
      return;
    }

    setFormError('');
    setWebReady(true);
    setView('menu');
  }

  function addLine(
    product: PublicProductDto,
    modifierIds: string[],
    quantity: number,
    note: string,
  ) {
    const modifiers = product.modifiers.filter((modifier) => modifierIds.includes(modifier.id));
    const unitPrice =
      product.price + modifiers.reduce((total, modifier) => total + modifier.price, 0);
    const key = `${product.id}|${[...modifierIds].sort().join(',')}|${note}`;

    setCart((current) => {
      const existing = current.find((line) => line.key === key);
      if (existing) {
        return current.map((line) =>
          line.key === key ? { ...line, quantity: line.quantity + quantity } : line,
        );
      }

      return [
        ...current,
        {
          key,
          productId: product.id,
          name: product.name,
          imageUrl: product.imageUrl,
          unitPrice,
          quantity,
          modifierIds,
          modifierNames: modifiers.map((modifier) => modifier.name),
          note,
        },
      ];
    });
  }

  function openProduct(product: PublicProductDto) {
    if (!product.available) {
      toast('Produk sedang habis.', 'error');
      return;
    }

    if (product.modifiers.length === 0) {
      addLine(product, [], 1, '');
      toast(`${product.name} ditambahkan.`, 'success');
      return;
    }

    setSelectedProduct(product);
    setSelectedModifiers([]);
    setItemNote('');
    setItemQuantity(1);
  }

  function addSelectedProduct() {
    if (!selectedProduct) {
      return;
    }

    addLine(selectedProduct, selectedModifiers, itemQuantity, itemNote.trim());
    setSelectedProduct(null);
    toast(`${selectedProduct.name} ditambahkan.`, 'success');
  }

  function changeQuantity(index: number, delta: number) {
    setCart((current) =>
      current
        .map((line, lineIndex) =>
          lineIndex === index ? { ...line, quantity: Math.max(0, line.quantity + delta) } : line,
        )
        .filter((line) => line.quantity > 0),
    );
  }

  async function sendOrder() {
    if (!cart.length || sending) {
      return;
    }

    setSending(true);
    try {
      const result = await apiFetch<{
        order: PublicOrderDto;
        sessionId: string;
        duplicate: boolean;
      }>('/public/orders', {
        method: 'POST',
        token: null,
        body: {
          idempotencyKey,
          channel: mode === 'QR' ? 'TABLE_QR' : 'WEBSITE',
          tableToken: mode === 'QR' ? token : undefined,
          tableId: mode === 'WEB' ? tableId : undefined,
          customer: mode === 'WEB' ? { name, phone } : undefined,
          note: '',
          paymentMode,
          lines: cart.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            modifierIds: line.modifierIds,
            note: line.note,
          })),
        },
      });

      setSessionId(result.sessionId);
      setCreatedOrder(result.order);
      setSelectedOrderNo(result.order.orderNo);
      setCart([]);
      setView('track');
      setIdempotencyKey(createIdempotencyKey('web'));
      toast(`Pesanan ${result.order.orderNo} diterima.`, 'success');
      invalidatePublicData();
    } catch (error) {
      toast(getApiErrorMessage(error), 'error');
      void menuQuery.refetch();
    } finally {
      setSending(false);
    }
  }

  async function cancelOrder(orderNo: string) {
    try {
      await apiFetch(`/public/orders/${orderNo}/cancel${accessQuery}`, {
        method: 'POST',
        token: null,
      });
      toast('Pesanan dibatalkan. Reservasi stok dilepas.', 'success');
      setCreatedOrder(null);
      setSelectedOrderNo(null);
      setView('orders');
      invalidatePublicData();
    } catch (error) {
      toast(getApiErrorMessage(error), 'error');
    }
  }

  async function payOrder(orderNo: string) {
    setPaying(true);
    try {
      await apiFetch(`/public/orders/${orderNo}/pay${accessQuery}`, {
        method: 'POST',
        token: null,
        body: { method: 'QRIS' },
      });
      toast('Pembayaran berhasil.', 'success');
      setCreatedOrder(null);
      setView('orders');
      invalidatePublicData();
    } catch (error) {
      toast(getApiErrorMessage(error), 'error');
    } finally {
      setPaying(false);
    }
  }

  async function payAll() {
    const unpaid = orders.filter(
      (order) => order.status !== 'CANCELLED' && order.paymentStatus !== 'PAID',
    );

    if (!unpaid.length) {
      return;
    }

    for (const order of unpaid) {
      await payOrder(order.orderNo);
    }
  }

  async function callService(type: 'WAITER' | 'BILL') {
    if (mode !== 'QR' || !token) {
      return;
    }

    try {
      await apiFetch('/public/service-requests', {
        method: 'POST',
        token: null,
        body: {
          tableToken: token,
          sessionId: sessionId ?? undefined,
          type,
        },
      });
      toast(
        type === 'BILL' ? 'Permintaan bill dikirim.' : 'Pelayan akan segera datang.',
        'success',
      );
      void queryClient.invalidateQueries({ queryKey: ['public-orders'] });
    } catch (error) {
      toast(getApiErrorMessage(error), 'error');
    }
  }

  if (mode === 'WEB' && !webReady && view === 'form') {
    if (storeQuery.isLoading) {
      return (
        <CustomerFrame>
          <LoadingState label="Memuat toko..." />
        </CustomerFrame>
      );
    }

    if (storeQuery.isError) {
      return (
        <CustomerFrame>
          <ErrorState description={getApiErrorMessage(storeQuery.error)} />
        </CustomerFrame>
      );
    }

    return (
      <CustomerFrame store={storeQuery.data?.store}>
        <div className="p-5">
          <h1 className="text-[20px] font-bold tracking-tight">Pesan online</h1>
          <p className="mt-1 text-[11px] leading-relaxed text-muted">
            Isi data pemesan. Pesanan diantar ke meja Anda.
          </p>
          <div className="mt-4 space-y-2">
            <Field label="Nama">
              <Input value={name} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Field label="Nomor telepon">
              <Input value={phone} onChange={(event) => setPhone(event.target.value)} />
            </Field>
            <Field label="Nomor meja">
              <Select value={tableId} onChange={(event) => setTableId(event.target.value)}>
                <option value="">Pilih nomor meja</option>
                {(storeQuery.data?.tables ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.areaLabel}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {formError && <p className="mt-2 text-[10px] text-out">{formError}</p>}
          <Button variant="dark" className="mt-4 w-full py-3" onClick={submitForm}>
            Lanjut ke menu
          </Button>
        </div>
      </CustomerFrame>
    );
  }

  if (menuQuery.isLoading) {
    return (
      <CustomerFrame>
        <LoadingState label="Memuat menu..." />
      </CustomerFrame>
    );
  }

  if (menuQuery.isError) {
    return (
      <CustomerFrame>
        <div className="p-5">
          <ErrorState
            title="Menu tidak tersedia"
            description={getApiErrorMessage(menuQuery.error)}
            action={
              <Link href="/order">
                <Button size="sm">Coba website pemesanan</Button>
              </Link>
            }
          />
        </div>
      </CustomerFrame>
    );
  }

  if (!menu || !store) {
    return (
      <CustomerFrame>
        <EmptyState title="Menu tidak ditemukan" />
      </CustomerFrame>
    );
  }

  const unpaidOrders = orders.filter(
    (order) => order.status !== 'CANCELLED' && order.paymentStatus !== 'PAID',
  );

  return (
    <CustomerFrame store={store} tableName={table?.name}>
      <div className="flex min-h-0 flex-1 flex-col">
        {view !== 'form' && (
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2">
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setView('menu')}
                className={cn(
                  'rounded-lg px-2.5 py-1.5 text-[11px]',
                  view === 'menu' || view === 'cart' || view === 'track' || view === 'pay'
                    ? 'bg-action font-bold text-white'
                    : 'text-muted',
                )}
              >
                Menu
              </button>
              <button
                type="button"
                onClick={() => setView('orders')}
                className={cn(
                  'rounded-lg px-2.5 py-1.5 text-[11px]',
                  view === 'orders' ? 'bg-action font-bold text-white' : 'text-muted',
                )}
              >
                Pesanan saya
                {orders.length ? ` (${orders.length})` : ''}
              </button>
            </div>
            <Link href="/" className="text-[10px] text-muted underline">
              Keluar
            </Link>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {view === 'menu' && (
            <div className="space-y-3">
              {mode === 'WEB' && (
                <div className="rounded-lg bg-soft p-2.5 text-[10px] text-muted">
                  Atas nama <b className="text-ink">{name}</b>
                  {table ? ` · ${table.name}` : ''}{' '}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      setWebReady(false);
                      setView('form');
                    }}
                  >
                    Ubah
                  </button>
                </div>
              )}

              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari menu"
                aria-label="Cari menu"
              />

              <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
                {categories.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setCategory(item)}
                    className={cn(
                      'whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[10px]',
                      category === item
                        ? 'border-action bg-action text-white'
                        : 'border-line bg-surface',
                    )}
                  >
                    {item}
                  </button>
                ))}
              </div>

              {visibleProducts.length === 0 ? (
                <EmptyState title="Menu tidak ditemukan" />
              ) : (
                visibleProducts.map((product) => (
                  <div
                    key={product.id}
                    className={cn(
                      'flex items-center gap-2.5 border-b border-line py-2.5 last:border-0',
                      !product.available && 'opacity-50',
                    )}
                  >
                    <div className="h-[52px] w-[52px] shrink-0 overflow-hidden rounded-lg bg-soft">
                      {product.imageUrl && (
                        <img
                          src={product.imageUrl}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <b className="block text-[12px]">{product.name}</b>
                      <p className="text-[10px] text-muted">{product.description}</p>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                        <b>{formatIDR(product.price)}</b>
                        <span className="text-faint">
                          · {product.available ? 'Tersedia' : 'Habis'}
                        </span>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      disabled={!product.available}
                      onClick={() => openProduct(product)}
                    >
                      Tambah
                    </Button>
                  </div>
                ))
              )}
            </div>
          )}

          {view === 'cart' && (
            <div className="space-y-3">
              <button
                type="button"
                className="text-[10px] text-muted underline"
                onClick={() => setView('menu')}
              >
                ‹ Kembali ke menu
              </button>
              {cart.length === 0 ? (
                <EmptyState title="Keranjang kosong" />
              ) : (
                <>
                  {cart.map((line, index) => (
                    <div
                      key={line.key}
                      className="flex items-start justify-between gap-2 border-b border-line py-2.5"
                    >
                      <div>
                        <b className="text-[12px]">{line.name}</b>
                        <p className="text-[10px] text-muted">
                          {[...line.modifierNames, line.note].filter(Boolean).join(' · ') ||
                            'Tanpa tambahan'}
                        </p>
                        <div className="mt-1 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => changeQuantity(index, -1)}
                            className="flex h-5 w-5 items-center justify-center rounded-full border border-line"
                          >
                            −
                          </button>
                          <span className="text-[10px] font-bold">{line.quantity}</span>
                          <button
                            type="button"
                            onClick={() => changeQuantity(index, 1)}
                            className="flex h-5 w-5 items-center justify-center rounded-full border border-line"
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <b className="text-[11px]">{formatIDR(line.unitPrice * line.quantity)}</b>
                    </div>
                  ))}

                  <div className="rounded-lg bg-soft p-3 text-[10px] text-muted">
                    Pesanan akan diantar ke {table?.name ?? 'meja Anda'}.
                  </div>

                  {store.qrPaymentMode === 'BOTH' && (
                    <Field label="Pembayaran">
                      <Select
                        value={paymentMode}
                        onChange={(event) =>
                          setPaymentMode(event.target.value as 'CASHIER' | 'NOW')
                        }
                      >
                        <option value="CASHIER">Bayar di kasir</option>
                        <option value="NOW">Bayar sekarang (QRIS)</option>
                      </Select>
                    </Field>
                  )}

                  <div className="flex items-center justify-between rounded-lg bg-soft p-3 text-[12px] font-bold">
                    <span>Total</span>
                    <span>{formatIDR(totals.total)}</span>
                  </div>

                  <Button
                    variant="dark"
                    className="w-full py-3"
                    onClick={() => void sendOrder()}
                    disabled={sending}
                  >
                    Kirim pesanan
                  </Button>
                </>
              )}
            </div>
          )}

          {view === 'orders' && (
            <div className="space-y-3">
              {orders.length === 0 ? (
                <EmptyState
                  title="Belum ada pesanan"
                  description="Pesanan Anda akan muncul di sini."
                />
              ) : (
                orders.map((order) => (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => {
                      setSelectedOrderNo(order.orderNo);
                      setView('track');
                    }}
                    className="w-full border-b border-line py-3 text-left last:border-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <b className="text-[12px]">{order.orderNo}</b>
                      <Badge tone={orderStatusTone(order.status)}>{order.statusLabel}</Badge>
                    </div>
                    <p className="mt-0.5 text-[10px] text-muted">
                      {order.items.map((item) => `${item.quantity}× ${item.name}`).join(', ')}
                    </p>
                    <div className="mt-1 flex items-center justify-between text-[10px]">
                      <span>{formatIDR(order.total)}</span>
                      <Badge tone={paymentStatusTone(order.paymentStatus)}>
                        {order.paymentStatusLabel}
                      </Badge>
                    </div>
                  </button>
                ))
              )}

              {mode === 'QR' && (
                <div className="flex gap-2">
                  <Button size="sm" className="flex-1" onClick={() => void callService('WAITER')}>
                    Panggil pelayan
                  </Button>
                  <Button size="sm" className="flex-1" onClick={() => void callService('BILL')}>
                    Minta bill
                  </Button>
                </div>
              )}

              {unpaidOrders.length > 0 && (
                <Button
                  variant="dark"
                  className="w-full"
                  onClick={() => setView('pay')}
                  disabled={paying}
                >
                  Bayar semua (
                  {formatIDR(unpaidOrders.reduce((total, order) => total + order.total, 0))})
                </Button>
              )}
            </div>
          )}

          {view === 'track' && (
            <div className="space-y-3">
              <button
                type="button"
                className="text-[10px] text-muted underline"
                onClick={() => setView('orders')}
              >
                ‹ Pesanan saya
              </button>

              {!selectedOrder ? (
                <EmptyState title="Pesanan tidak ditemukan" />
              ) : (
                <>
                  <div className="rounded-lg bg-soft p-3">
                    <b className="text-[14px]">{selectedOrder.orderNo}</b>
                    <p className="mt-1 text-[10px] text-muted">
                      {selectedOrder.status === 'PENDING_CONFIRMATION'
                        ? 'Pesanan diterima. Menunggu konfirmasi staf.'
                        : selectedOrder.status === 'CANCELLED'
                          ? 'Pesanan dibatalkan.'
                          : 'Pesanan sedang diproses.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone={orderStatusTone(selectedOrder.status)}>
                      {selectedOrder.statusLabel}
                    </Badge>
                    <Badge tone={paymentStatusTone(selectedOrder.paymentStatus)}>
                      {selectedOrder.paymentStatusLabel}
                    </Badge>
                  </div>

                  {selectedOrder.reservationExpiresAt &&
                    selectedOrder.status === 'PENDING_CONFIRMATION' && (
                      <Badge tone="low">Reservasi terbatas</Badge>
                    )}

                  {store.showEta &&
                    (selectedOrder.status === 'CONFIRMED' ||
                      selectedOrder.status === 'PREPARING') && (
                      <p className="text-[10px] text-muted">
                        Perkiraan siap sekitar{' '}
                        {Math.max(
                          4,
                          4 +
                            selectedOrder.items.reduce((total, item) => total + item.quantity, 0) *
                              store.etaStepMinutes,
                        )}{' '}
                        menit.
                      </p>
                    )}

                  <div className="space-y-1">
                    {selectedOrder.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between gap-2 border-b border-line py-2 text-[11px] last:border-0"
                      >
                        <span>
                          {item.quantity}× {item.name}
                          {(item.modifiers.length > 0 || item.note) && (
                            <span className="block text-[9px] text-muted">
                              {[...item.modifiers.map((modifier) => modifier.name), item.note]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          )}
                        </span>
                        <b>{formatIDR(item.lineTotal)}</b>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-lg bg-soft p-3">
                    <div className="flex justify-between text-[11px] font-bold">
                      <span>Total</span>
                      <span>{formatIDR(selectedOrder.total)}</span>
                    </div>
                  </div>

                  <div className="border-l-2 border-line pl-3">
                    {selectedOrder.statusHistory.map((history) => (
                      <div key={history.id} className="relative mb-2 text-[10px] text-muted">
                        <span className="absolute -left-[17px] top-1 h-1.5 w-1.5 rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift" />
                        <b className="text-ink">{history.toStatusLabel}</b> ·{' '}
                        {formatDateTime(history.createdAt)}
                        {history.note ? ` · ${history.note}` : ''}
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {selectedOrder.canCancel && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => void cancelOrder(selectedOrder.orderNo)}
                      >
                        Batalkan pesanan
                      </Button>
                    )}
                    {selectedOrder.paymentStatus !== 'PAID' &&
                      selectedOrder.status !== 'CANCELLED' && (
                        <Button
                          size="sm"
                          variant="dark"
                          onClick={() => void payOrder(selectedOrder.orderNo)}
                          disabled={paying}
                        >
                          Bayar sekarang
                        </Button>
                      )}
                    <Button size="sm" onClick={() => setView('menu')}>
                      Pesan lagi
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}

          {view === 'pay' && (
            <div className="space-y-3">
              <button
                type="button"
                className="text-[10px] text-muted underline"
                onClick={() => setView('orders')}
              >
                ‹ Kembali
              </button>
              <h2 className="text-[16px] font-bold">Bayar dengan QRIS</h2>
              <p className="text-[10px] text-muted">
                {unpaidOrders.length} pesanan ·{' '}
                {formatIDR(unpaidOrders.reduce((total, order) => total + order.total, 0))}
              </p>
              <div className="mx-auto flex h-48 w-48 items-center justify-center rounded-xl border border-line bg-[repeating-linear-gradient(45deg,#171717_0,#171717_4px,#fff_4px,#fff_8px)]">
                <span className="rounded bg-white px-2 py-1 text-[12px] font-bold">QRIS</span>
              </div>
              <p className="text-center text-[9px] text-muted">
                Contoh tampilan. Tidak ada pembayaran nyata.
              </p>
              <Button
                variant="dark"
                className="w-full py-3"
                onClick={() => void payAll()}
                disabled={paying || unpaidOrders.length === 0}
              >
                Simulasikan pembayaran berhasil
              </Button>
            </div>
          )}
        </div>

        {(view === 'menu' || view === 'cart') && cart.length > 0 && (
          <div className="border-t border-line p-3">
            <Button variant="dark" className="w-full py-3" onClick={() => setView('cart')}>
              Keranjang ({cart.reduce((total, line) => total + line.quantity, 0)}) ·{' '}
              {formatIDR(totals.total)}
            </Button>
          </div>
        )}
      </div>

      <Modal
        open={Boolean(selectedProduct)}
        onClose={() => setSelectedProduct(null)}
        title={selectedProduct?.name}
        description="Pilih tambahan dan jumlah."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSelectedProduct(null)} className="flex-1">
              Batal
            </Button>
            <Button variant="dark" onClick={addSelectedProduct} className="flex-1">
              Tambah ke keranjang
            </Button>
          </>
        }
      >
        {selectedProduct && (
          <div className="space-y-3">
            {selectedProduct.modifiers.map((modifier) => (
              <label
                key={modifier.id}
                className="flex items-center justify-between border-b border-line py-2 text-[11px]"
              >
                <span>
                  {modifier.name}{' '}
                  <span className="text-[10px] text-muted">+{formatIDR(modifier.price)}</span>
                </span>
                <input
                  type="checkbox"
                  checked={selectedModifiers.includes(modifier.id)}
                  onChange={(event) =>
                    setSelectedModifiers((current) =>
                      event.target.checked
                        ? [...current, modifier.id]
                        : current.filter((id) => id !== modifier.id),
                    )
                  }
                />
              </label>
            ))}
            <Field label="Catatan">
              <Input
                value={itemNote}
                onChange={(event) => setItemNote(event.target.value)}
                placeholder="Contoh: less ice"
              />
            </Field>
            <div className="flex items-center gap-3 text-[11px]">
              <button
                type="button"
                onClick={() => setItemQuantity((current) => Math.max(1, current - 1))}
                className="flex h-6 w-6 items-center justify-center rounded-full border border-line"
              >
                −
              </button>
              <span className="font-bold">{itemQuantity}</span>
              <button
                type="button"
                onClick={() => setItemQuantity((current) => current + 1)}
                className="flex h-6 w-6 items-center justify-center rounded-full border border-line"
              >
                +
              </button>
            </div>
          </div>
        )}
      </Modal>
    </CustomerFrame>
  );
}

function CustomerFrame({
  store,
  tableName,
  children,
}: {
  store?: PublicStore;
  tableName?: string | null;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-screen items-start justify-center bg-canvas p-0 sm:p-6">
      <div className="flex min-h-screen w-full max-w-[430px] flex-col overflow-hidden border border-line bg-surface sm:min-h-[640px] sm:rounded-[30px] sm:shadow-sm">
        <header className="border-b border-line px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift text-[11px] font-bold text-white">
                {store?.logoUrl ? (
                  <img src={store.logoUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  (store?.name ?? 'Kopi Sore')
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((word) => word[0] ?? '')
                    .join('')
                    .toUpperCase()
                )}
              </span>
              <div>
                <b className="block text-[14px]">{store?.name ?? 'Kopi Sore'}</b>
                <small className="text-[10px] text-muted">
                  {tableName ? `${tableName} · Dine-in` : 'Pesan online'}
                </small>
              </div>
            </div>
            <Link href="/" className="text-[10px] text-muted underline">
              Tutup
            </Link>
          </div>
        </header>
        {children}
      </div>
    </main>
  );
}
