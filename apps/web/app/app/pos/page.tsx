'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ORDER_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  computeOrderTotals,
  createIdempotencyKey,
  formatIDR,
  type OrderType,
  type PaymentMethod,
} from '@pos/shared';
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
  cn,
  useToast,
} from '@pos/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { FeatureNotice } from '@/components/staff/feature-notice';
import { useEffect, useMemo, useState } from 'react';

import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { useIsPhone } from '@/lib/use-phone';
import { hasFeature, isFeatureNotInPlanError, useEntitlements } from '@/lib/entitlements';
import type { OrderDto, ProductDto, StoreDto, TableDto } from '@/lib/types';

interface CartLine {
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

const PAYMENT_METHODS: PaymentMethod[] = ['CASH', 'QRIS', 'CARD', 'UNPAID'];

export default function PosPage() {
  const queryClient = useQueryClient();
  // Ponsel memakai daftar menu + lembar order; tablet/desktop tetap tata letak kolom dengan panel order.
  const isPhone = useIsPhone();
  const { toast } = useToast();

  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [orderType, setOrderType] = useState<OrderType>('DINE_IN');
  const [tableId, setTableId] = useState('');
  const [note, setNote] = useState('');
  const [discountPercent, setDiscountPercent] = useState(0);
  const [discountInput, setDiscountInput] = useState('0');
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [selectedProduct, setSelectedProduct] = useState<ProductDto | null>(null);
  const [selectedModifiers, setSelectedModifiers] = useState<string[]>([]);
  const [itemNote, setItemNote] = useState('');
  const [itemQuantity, setItemQuantity] = useState(1);
  const [confirmedOrder, setConfirmedOrder] = useState<OrderDto | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => createIdempotencyKey('pos'));
  const router = useRouter();
  // Mode tambah pesanan: /app/pos?tambah=NO menambah item ke open order dine-in, bukan membuat pesanan baru.
  const [addTo, setAddTo] = useState<string | null>(null);

  useEffect(() => {
    setAddTo(new URLSearchParams(window.location.search).get('tambah'));
  }, []);

  const addTargetQuery = useQuery({
    queryKey: ['order', addTo],
    queryFn: () => apiFetch<OrderDto>(`/orders/${addTo}`),
    enabled: Boolean(addTo),
  });
  const addTarget = addTargetQuery.data;

  const storeQuery = useQuery({
    queryKey: ['store'],
    queryFn: () => apiFetch<StoreDto>('/store'),
    staleTime: 30_000,
  });

  const entitlementsQuery = useEntitlements();
  const qrEnabled = hasFeature(entitlementsQuery.data, 'qr');
  const modifiersEnabled = hasFeature(entitlementsQuery.data, 'mod');

  const productsQuery = useQuery({
    queryKey: ['products', 'pos'],
    queryFn: () => apiFetch<ProductDto[]>('/products?limit=100&includeInactive=false'),
    refetchInterval: 20_000,
  });

  const tablesQuery = useQuery({
    queryKey: ['tables', 'pos'],
    queryFn: () => apiFetch<TableDto[]>('/tables?limit=100&active=true'),
    enabled: qrEnabled,
  });

  const store = storeQuery.data;
  const products = useMemo(() => productsQuery.data ?? [], [productsQuery.data]);
  const tables = tablesQuery.data ?? [];
  const activeTables = tables.filter((table) => table.isActive);

  const availablePaymentMethods = useMemo(
    () => PAYMENT_METHODS.filter((method) => store?.settings.paymentMethods[method] ?? true),
    [store?.settings.paymentMethods],
  );

  useEffect(() => {
    if (availablePaymentMethods.length > 0 && !availablePaymentMethods.includes(paymentMethod)) {
      setPaymentMethod(availablePaymentMethods[0] ?? 'CASH');
    }
  }, [availablePaymentMethods, paymentMethod]);

  useEffect(() => {
    if (entitlementsQuery.isSuccess && !qrEnabled && orderType === 'DINE_IN') {
      setOrderType('TAKEAWAY');
      setTableId('');
    }
  }, [entitlementsQuery.isSuccess, qrEnabled, orderType]);

  const posProducts = useMemo(
    () =>
      products.filter(
        (product) =>
          product.isActive && product.publishedChannels.POS && product.stockStatus !== 'SETUP',
      ),
    [products],
  );

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(posProducts.map((product) => product.category.name)))],
    [posProducts],
  );

  const visibleProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    return posProducts.filter((product) => {
      if (category !== 'All' && product.category.name !== category) {
        return false;
      }
      if (query && !`${product.name} ${product.description}`.toLowerCase().includes(query)) {
        return false;
      }
      if (availableOnly && product.stockStatus === 'OUT') {
        return false;
      }
      return true;
    });
  }, [posProducts, category, search, availableOnly]);

  const subtotal = cart.reduce((total, line) => total + line.unitPrice * line.quantity, 0);
  const totals = computeOrderTotals({
    subtotal,
    discountPercent,
    serviceRate: store?.settings.serviceRate ?? 0,
    taxRate: store?.settings.taxRate ?? 0,
    rounding: store?.settings.rounding ?? 0,
  });

  const createOrderMutation = useMutation({
    mutationFn: async () =>
      apiFetch<{ order: OrderDto; duplicate: boolean }>('/orders', {
        method: 'POST',
        body: {
          idempotencyKey,
          channel: 'POS',
          type: orderType,
          tableId: orderType === 'DINE_IN' ? tableId : undefined,
          note,
          discountPercent,
          paymentMethod,
          lines: cart.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            modifierIds: line.modifierIds,
            note: line.note,
          })),
        },
      }),
    onSuccess: (result) => {
      setConfirmedOrder(result.order);
      setPaymentOpen(false);
      setOrderOpen(false);
      setCart([]);
      setDiscountInput('0');
      setDiscountPercent(0);
      setNote('');
      setTableId('');
      setOrderType('DINE_IN');
      setPaymentMethod('CASH');
      setIdempotencyKey(createIdempotencyKey('pos'));
      toast('Order berhasil dibuat.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['tables'] });
      void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
    },
    onError: (error) => {
      toast(getApiErrorMessage(error), 'error');
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
  });

  const addItemsMutation = useMutation({
    mutationFn: async () =>
      apiFetch<OrderDto>(`/orders/${addTo}/items`, {
        method: 'POST',
        body: {
          lines: cart.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            modifierIds: line.modifierIds,
            note: line.note,
          })),
        },
      }),
    onSuccess: (order) => {
      toast(`Item ditambahkan ke pesanan ${order.orderNo}.`, 'success');
      setCart([]);
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['order', order.orderNo] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      router.push(`/app/orders?order=${encodeURIComponent(order.orderNo)}`);
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  function addLine(product: ProductDto, modifierIds: string[], quantity: number, lineNote: string) {
    const modifiers = product.modifiers.filter((modifier) => modifierIds.includes(modifier.id));
    const unitPrice =
      product.price + modifiers.reduce((total, modifier) => total + modifier.price, 0);
    const key = `${product.id}|${[...modifierIds].sort().join(',')}|${lineNote}`;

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
          note: lineNote,
        },
      ];
    });
  }

  function openProduct(product: ProductDto) {
    if (product.stockStatus === 'OUT' || product.stockStatus === 'SETUP') {
      toast(
        product.stockStatus === 'OUT' ? 'Produk sedang habis.' : 'Resep produk belum lengkap.',
        'error',
      );
      return;
    }

    // Tanpa fitur modifier (BASIC) pemilih modifier tidak pernah dibuka.
    if (product.modifiers.length === 0 || !modifiersEnabled) {
      addLine(product, [], 1, '');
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

  function clearOrder() {
    setCart([]);
    setDiscountPercent(0);
    setDiscountInput('0');
    setNote('');
    toast('Order dikosongkan.');
  }

  function openPayment() {
    if (cart.length === 0) {
      toast('Keranjang masih kosong.', 'error');
      return;
    }

    if (addTo) {
      if (!addItemsMutation.isPending) addItemsMutation.mutate();
      return;
    }

    if (orderType === 'DINE_IN' && !tableId) {
      toast('Pilih meja untuk pesanan dine-in.', 'error');
      return;
    }

    // Satu dialog dalam satu waktu: lembar order ditutup, tombol Kembali membukanya lagi.
    setOrderOpen(false);
    setPaymentOpen(true);
  }

  const loading = storeQuery.isLoading || productsQuery.isLoading;
  const error = storeQuery.error ?? productsQuery.error;

  if (loading) {
    return <LoadingState label="Memuat kasir..." />;
  }

  if (error) {
    return (
      <ErrorState
        description={getApiErrorMessage(error)}
        action={
          <Button
            size="sm"
            onClick={() => {
              void storeQuery.refetch();
              void productsQuery.refetch();
            }}
          >
            Coba lagi
          </Button>
        }
      />
    );
  }

  const itemCount = cart.reduce((total, line) => total + line.quantity, 0);
  const tableName = activeTables.find((table) => table.id === tableId)?.name;

  const addBanner = addTo && (
    <div className="mb-3 flex shrink-0 items-center justify-between gap-3 rounded-2xl bg-action px-4 py-3 text-white">
      <div className="min-w-0">
        <p className="text-[12px] text-white/70">Menambah pesanan</p>
        <p className="truncate text-[15px] font-semibold">
          #{addTo}
          {addTarget
            ? ` · ${[addTarget.tableName, addTarget.customerName].filter(Boolean).join(' · ')}`
            : ''}
        </p>
      </div>
      <button
        type="button"
        onClick={() => router.push(`/app/orders?order=${encodeURIComponent(addTo)}`)}
        className="shrink-0 rounded-full bg-white/15 px-4 py-2 text-[13px] font-semibold hover:bg-white/25"
      >
        Batal
      </button>
    </div>
  );

  return (
    <>
      {addBanner}
      {isPhone ? (
        <>
          <section className="flex min-h-0 flex-1 flex-col">
            <div className="no-scrollbar -mx-4 mb-3 flex shrink-0 gap-2 overflow-x-auto px-4 pb-1">
              {categories.map((item) => {
                const count =
                  item === 'All'
                    ? posProducts.length
                    : posProducts.filter((product) => product.category.name === item).length;
                const active = category === item;

                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setCategory(item)}
                    aria-pressed={active}
                    className={cn(
                      'shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-[13px] font-semibold transition',
                      active ? 'bg-action text-white' : 'bg-surface text-ink hover:bg-soft',
                    )}
                  >
                    {item}{' '}
                    <span
                      className={cn('ml-0.5 text-[11px]', active ? 'text-white/70' : 'text-muted')}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mb-3 flex shrink-0 gap-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-surface px-3">
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  className="h-5 w-5 shrink-0 text-ink"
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
                  placeholder="Cari menu..."
                  aria-label="Cari menu"
                  className="h-12 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted"
                />
              </label>
              <button
                type="button"
                onClick={() => setAvailableOnly((current) => !current)}
                aria-pressed={availableOnly}
                className="flex shrink-0 items-center gap-2 rounded-xl bg-surface px-3 text-[14px] font-semibold text-ink"
              >
                <span
                  className={cn(
                    'flex h-5 w-5 items-center justify-center rounded-full text-[11px] text-white',
                    availableOnly ? 'bg-ok' : 'bg-line',
                  )}
                  aria-hidden="true"
                >
                  ✓
                </span>
                Tersedia
              </button>
            </div>

            <div className="mb-2 flex shrink-0 items-center justify-between px-1 text-[12px] text-muted">
              <span>Menampilkan {visibleProducts.length} menu</span>
              <span>Ketuk + untuk tambah</span>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto pb-2">
              {visibleProducts.length === 0 ? (
                <EmptyState title="Tidak ada produk ditemukan" />
              ) : (
                <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {visibleProducts.map((product) => {
                    const out = product.stockStatus === 'OUT';
                    const stockText =
                      product.capacity !== null ? `${product.capacity} stok` : out ? 'Habis' : '';
                    const meta = [product.description, stockText].filter(Boolean).join(' · ');

                    return (
                      <li
                        key={product.id}
                        className={cn(
                          'flex items-center gap-2.5 rounded-2xl bg-surface p-3',
                          out && 'opacity-60',
                        )}
                      >
                        <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-soft">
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
                          <h3 className="line-clamp-2 text-[16px] font-semibold leading-snug text-ink">
                            {product.name}
                          </h3>
                          {meta && (
                            <p
                              className={cn(
                                'mt-0.5 line-clamp-2 text-[12px] leading-snug',
                                product.stockStatus === 'LOW'
                                  ? 'text-low'
                                  : out
                                    ? 'text-out'
                                    : 'text-muted',
                              )}
                            >
                              {meta}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 font-mono text-[14px] font-semibold text-ink">
                          {formatIDR(product.price)}
                        </span>
                        <button
                          type="button"
                          onClick={() => openProduct(product)}
                          disabled={out}
                          aria-label={`Tambah ${product.name}`}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#ececea] text-[22px] leading-none text-ink transition hover:bg-[#e0e0dd] disabled:cursor-not-allowed disabled:text-faint"
                        >
                          +
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <button
              type="button"
              onClick={() => setOrderOpen(true)}
              className="mt-2 flex shrink-0 items-center gap-3 rounded-full bg-action px-5 py-3.5 text-white shadow-lg transition hover:bg-hover"
            >
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              >
                <path d="M6 8h12l-1 12H7zM9 8V6a3 3 0 0 1 6 0v2" />
              </svg>
              <span className="text-[16px] font-semibold">Order Detail</span>
              <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[12px]">
                {itemCount} item
              </span>
              <span className="ml-auto font-mono text-[16px] font-semibold">
                {formatIDR(totals.total)}
              </span>
            </button>
          </section>

          <Modal
            open={orderOpen}
            onClose={() => setOrderOpen(false)}
            label="Order detail"
            placement="bottom"
            size="md"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[22px] font-bold tracking-tight text-ink">Order detail</h2>
                <p className="mt-0.5 text-[13px] text-muted">
                  {addTo
                    ? `Item tambahan · ${addTarget?.tableName ?? `#${addTo}`}`
                    : `${ORDER_TYPE_LABELS[orderType]}${orderType === 'DINE_IN' && tableName ? ` · ${tableName}` : ''}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-soft px-3 py-1 text-[12px] font-semibold text-ink">
                  {itemCount} item
                </span>
                <button
                  type="button"
                  onClick={() => setOrderOpen(false)}
                  aria-label="Tutup order detail"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-soft text-[18px] text-ink hover:bg-[#ececea]"
                >
                  ✕
                </button>
              </div>
            </div>

            {!addTo && (
              <>
                <div className="mb-3 grid grid-cols-2 gap-2">
                  <Select
                    value={orderType}
                    onChange={(event) => setOrderType(event.target.value as OrderType)}
                    aria-label="Tipe pesanan"
                  >
                    {qrEnabled && <option value="DINE_IN">Dine-in</option>}
                    <option value="TAKEAWAY">Takeaway</option>
                    <option value="LANGSUNG">Langsung</option>
                  </Select>
                  {orderType === 'DINE_IN' ? (
                    <Select
                      value={tableId}
                      onChange={(event) => setTableId(event.target.value)}
                      aria-label="Meja"
                    >
                      <option value="">Pilih meja</option>
                      {activeTables.map((table) => (
                        <option key={table.id} value={table.id}>
                          {table.name}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <div className="flex items-center justify-center rounded-lg bg-soft text-[12px] text-muted">
                      Tanpa meja
                    </div>
                  )}
                </div>

                {!qrEnabled && entitlementsQuery.isSuccess && (
                  <FeatureNotice feature="qr" className="mb-3" />
                )}
                {qrEnabled &&
                  tablesQuery.isError &&
                  !isFeatureNotInPlanError(tablesQuery.error) && (
                    <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-[#f0d6d6] bg-[#fbf3f3] px-3 py-2 text-[12px] text-out">
                      <span>Gagal memuat data meja.</span>
                      <Button size="sm" variant="ghost" onClick={() => void tablesQuery.refetch()}>
                        Coba lagi
                      </Button>
                    </div>
                  )}
                {qrEnabled && isFeatureNotInPlanError(tablesQuery.error) && (
                  <FeatureNotice feature="qr" className="mb-3" />
                )}
              </>
            )}

            {cart.length === 0 ? (
              <EmptyState
                title="Belum ada item"
                description="Ketuk + pada menu untuk memulai order."
              />
            ) : (
              <ul className="space-y-2">
                {cart.map((line, index) => (
                  <li
                    key={line.key}
                    className="flex items-center gap-3 rounded-xl bg-soft px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-semibold text-ink">{line.name}</p>
                      {(line.modifierNames.length > 0 || line.note) && (
                        <p className="truncate text-[12px] text-muted">
                          {[...line.modifierNames, line.note].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      <p className="font-mono text-[13px] text-ink">{formatIDR(line.unitPrice)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => changeQuantity(index, -1)}
                        aria-label={`Kurangi jumlah ${line.name}`}
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-surface text-[18px] text-ink shadow-sm"
                      >
                        −
                      </button>
                      <span
                        className="w-5 text-center text-[15px] font-semibold"
                        aria-label={`Jumlah ${line.name}`}
                      >
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => changeQuantity(index, 1)}
                        aria-label={`Tambah jumlah ${line.name}`}
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e6e6e3] text-[18px] text-ink"
                      >
                        +
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-3 rounded-xl bg-soft p-4">
              <SheetRow label="Total item" value={String(itemCount)} />
              <SheetRow label="Subtotal" value={formatIDR(totals.subtotal)} />
              <SheetRow
                label={`Diskon (${discountPercent}%)`}
                value={`- ${formatIDR(totals.discountAmount)}`}
              />
              {(store?.settings.serviceRate ?? 0) > 0 && (
                <SheetRow
                  label={`Layanan (${store?.settings.serviceRate}%)`}
                  value={formatIDR(totals.serviceAmount)}
                />
              )}
              {(store?.settings.taxRate ?? 0) > 0 && (
                <SheetRow
                  label={`${store?.settings.taxName ?? 'Pajak'} (${store?.settings.taxRate}%)`}
                  value={formatIDR(totals.taxAmount)}
                />
              )}
              {totals.roundingAmount !== 0 && (
                <SheetRow label="Pembulatan" value={formatIDR(totals.roundingAmount)} />
              )}
              <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-[17px] font-bold text-ink">
                <span>Total pembayaran</span>
                <span className="font-mono">{formatIDR(totals.total)}</span>
              </div>
            </div>

            {!addTo && (
              <>
                <div className="mt-3 flex gap-2">
                  <label className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg bg-soft px-4">
                    <span className="text-[14px] text-muted">Diskon</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={100}
                      value={discountInput}
                      onChange={(event) => setDiscountInput(event.target.value)}
                      aria-label="Diskon persen"
                      className="h-12 w-20 bg-transparent text-right font-mono text-[15px] outline-none"
                    />
                  </label>
                  <Button
                    className="h-12 shrink-0 px-5"
                    onClick={() => {
                      const next = Math.max(0, Math.min(100, Number(discountInput) || 0));
                      setDiscountPercent(next);
                      setDiscountInput(String(next));
                    }}
                  >
                    Diskon %
                  </Button>
                </div>

                <Input
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Catatan pesanan (opsional)"
                  aria-label="Catatan pesanan"
                  className="mt-3 h-12"
                />
              </>
            )}

            <button
              type="button"
              onClick={openPayment}
              disabled={cart.length === 0}
              className="mt-4 flex w-full items-center justify-between rounded-full bg-action px-6 py-4 text-white transition hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="text-[16px] font-semibold">
                {addTo ? 'Tambah ke pesanan' : 'Lanjut Pembayaran'}
              </span>
              <span className="font-mono text-[16px] font-semibold">{formatIDR(totals.total)}</span>
            </button>

            {cart.length > 0 && (
              <button
                type="button"
                onClick={clearOrder}
                className="mt-2 w-full py-2 text-[13px] text-muted underline"
              >
                Kosongkan order
              </button>
            )}
          </Modal>
        </>
      ) : (
        <>
          <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
            <section className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="mb-3 flex items-center gap-3">
                <div className="no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto">
                  {categories.map((item) => {
                    const count =
                      item === 'All'
                        ? posProducts.length
                        : posProducts.filter((product) => product.category.name === item).length;
                    const active = category === item;

                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setCategory(item)}
                        aria-pressed={active}
                        className={cn(
                          'shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-[14px] font-semibold transition',
                          active ? 'bg-action text-white' : 'bg-surface text-ink hover:bg-soft',
                        )}
                      >
                        {item}{' '}
                        <span
                          className={cn(
                            'ml-0.5 text-[11px]',
                            active ? 'text-white/70' : 'text-muted',
                          )}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <span className="hidden shrink-0 text-[12px] text-muted sm:inline">
                  Menampilkan {visibleProducts.length} menu
                </span>
              </div>

              <div className="mb-4 flex gap-3">
                <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-surface px-3">
                  <svg
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    className="h-5 w-5 shrink-0 text-ink"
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
                    placeholder="Cari menu..."
                    aria-label="Cari menu"
                    className="h-10 min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setAvailableOnly((current) => !current)}
                  aria-pressed={availableOnly}
                  className="flex shrink-0 items-center gap-2 rounded-lg bg-surface px-4 text-[14px] font-semibold text-ink"
                >
                  <span
                    className={cn(
                      'flex h-4 w-4 items-center justify-center rounded-full text-[10px] text-white',
                      availableOnly ? 'bg-ok' : 'bg-line',
                    )}
                    aria-hidden="true"
                  >
                    ✓
                  </span>
                  Tersedia
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                {visibleProducts.length === 0 ? (
                  <EmptyState title="Tidak ada produk ditemukan" />
                ) : (
                  <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
                    {visibleProducts.map((product) => {
                      const out = product.stockStatus === 'OUT';
                      const badge = out
                        ? 'Habis'
                        : product.stockStatus === 'LOW'
                          ? `Sisa ${product.capacity ?? 0}`
                          : '';
                      const meta = [
                        product.category.name,
                        product.capacity !== null ? `${product.capacity} tersedia` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ');

                      return (
                        <article
                          key={product.id}
                          className={cn(
                            'flex flex-col rounded-2xl bg-surface p-3',
                            out && 'opacity-60',
                          )}
                        >
                          <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-soft">
                            {product.imageUrl && (
                              <img
                                src={product.imageUrl}
                                alt=""
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            )}
                            {badge && (
                              <span className="absolute right-2 top-2 rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-low">
                                {badge}
                              </span>
                            )}
                          </div>
                          <h3 className="mt-3 line-clamp-2 text-[16px] font-semibold leading-snug text-ink">
                            {product.name}
                          </h3>
                          <p className="mt-0.5 text-[12px] text-muted">{meta}</p>
                          <div className="mt-auto flex items-center justify-between pt-3">
                            <span className="font-mono text-[14px] font-semibold text-ink">
                              {formatIDR(product.price)}
                            </span>
                            <button
                              type="button"
                              onClick={() => openProduct(product)}
                              disabled={out}
                              aria-label={`Tambah ${product.name}`}
                              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#ececea] text-[22px] leading-none text-ink transition hover:bg-[#e0e0dd] disabled:cursor-not-allowed disabled:text-faint"
                            >
                              +
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            {/* Panel tanpa gulir: bagian tetap dibuat ringkas, hanya daftar item yang menyesuaikan sisa tinggi. */}
            <aside className="flex max-h-[55vh] min-h-0 w-full shrink-0 flex-col self-start rounded-2xl bg-surface p-5 lg:max-h-full lg:w-[380px]">
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-[20px] font-bold tracking-tight text-ink">Order detail</h2>
                  <p className="mt-0.5 text-[12px] text-muted">
                    {addTo
                      ? `Item tambahan · ${addTarget?.tableName ?? `#${addTo}`}`
                      : `${ORDER_TYPE_LABELS[orderType]} · ${orderType === 'DINE_IN' ? (tableName ?? 'Pilih meja') : 'Tanpa meja'}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {cart.length > 0 && (
                    <button
                      type="button"
                      onClick={clearOrder}
                      className="text-[12px] text-muted underline hover:text-ink"
                    >
                      Kosongkan
                    </button>
                  )}
                  <span className="rounded-full bg-soft px-3 py-1 text-[12px] font-semibold text-ink">
                    {itemCount} item
                  </span>
                </div>
              </div>

              {!addTo && (
                <>
                  <div className="mb-2 grid grid-cols-2 gap-2">
                    <Select
                      value={orderType}
                      onChange={(event) => setOrderType(event.target.value as OrderType)}
                      aria-label="Tipe pesanan"
                    >
                      {qrEnabled && <option value="DINE_IN">Dine-in</option>}
                      <option value="TAKEAWAY">Takeaway</option>
                      <option value="LANGSUNG">Langsung</option>
                    </Select>
                    {orderType === 'DINE_IN' ? (
                      <Select
                        value={tableId}
                        onChange={(event) => setTableId(event.target.value)}
                        aria-label="Meja"
                      >
                        <option value="">Pilih meja</option>
                        {activeTables.map((table) => (
                          <option key={table.id} value={table.id}>
                            {table.name}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <div className="flex items-center justify-center rounded-lg bg-soft text-[13px] text-muted">
                        Tanpa meja
                      </div>
                    )}
                  </div>

                  {!qrEnabled && entitlementsQuery.isSuccess && (
                    <FeatureNotice feature="qr" compact className="mb-2" />
                  )}
                  {qrEnabled &&
                    tablesQuery.isError &&
                    !isFeatureNotInPlanError(tablesQuery.error) && (
                      <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-[#f0d6d6] bg-[#fbf3f3] px-3 py-2 text-[12px] text-out">
                        <span>Gagal memuat data meja.</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void tablesQuery.refetch()}
                        >
                          Coba lagi
                        </Button>
                      </div>
                    )}
                  {qrEnabled && isFeatureNotInPlanError(tablesQuery.error) && (
                    <FeatureNotice feature="qr" compact className="mb-2" />
                  )}
                </>
              )}

              <div className="min-h-[56px] flex-1 overflow-y-auto">
                {cart.length === 0 ? (
                  <div className="flex flex-col items-center rounded-lg bg-soft px-4 py-6 text-center">
                    <svg
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      className="mb-2 h-7 w-7 text-ink"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinejoin="round"
                    >
                      <path d="M6 8h12l-1 12H7zM9 8V6a3 3 0 0 1 6 0v2" />
                    </svg>
                    <p className="text-[15px] font-semibold text-ink">Belum ada item</p>
                    <p className="mt-1 text-[12px] text-muted">
                      Pilih produk dari katalog untuk memulai order.
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {cart.map((line, index) => (
                      <li key={line.key} className="flex items-center gap-3 rounded-lg bg-soft p-2">
                        <div className="h-11 w-11 shrink-0 overflow-hidden rounded-md bg-surface">
                          {line.imageUrl && (
                            <img
                              src={line.imageUrl}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14px] font-semibold text-ink">{line.name}</p>
                          {(line.modifierNames.length > 0 || line.note) && (
                            <p className="truncate text-[11px] text-muted">
                              {[...line.modifierNames, line.note].filter(Boolean).join(' · ')}
                            </p>
                          )}
                          <p className="font-mono text-[12px] text-ink">
                            {formatIDR(line.unitPrice * line.quantity)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => changeQuantity(index, -1)}
                            aria-label={`Kurangi jumlah ${line.name}`}
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-surface text-[15px] text-ink shadow-sm"
                          >
                            −
                          </button>
                          <span
                            className="w-4 text-center text-[13px] font-semibold"
                            aria-label={`Jumlah ${line.name}`}
                          >
                            {line.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => changeQuantity(index, 1)}
                            aria-label={`Tambah jumlah ${line.name}`}
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-[#e6e6e3] text-[15px] text-ink"
                          >
                            +
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-3 shrink-0 rounded-lg bg-soft px-3 py-2.5">
                <SummaryRow label="Total item" value={String(itemCount)} />
                <SummaryRow label="Subtotal" value={formatIDR(totals.subtotal)} />
                <SummaryRow
                  label={`Diskon (${discountPercent}%)`}
                  value={`- ${formatIDR(totals.discountAmount)}`}
                />
                {(store?.settings.serviceRate ?? 0) > 0 && (
                  <SummaryRow
                    label={`Layanan (${store?.settings.serviceRate}%)`}
                    value={formatIDR(totals.serviceAmount)}
                  />
                )}
                {(store?.settings.taxRate ?? 0) > 0 && (
                  <SummaryRow
                    label={`${store?.settings.taxName ?? 'Pajak'} (${store?.settings.taxRate}%)`}
                    value={formatIDR(totals.taxAmount)}
                  />
                )}
                {totals.roundingAmount !== 0 && (
                  <SummaryRow label="Pembulatan" value={formatIDR(totals.roundingAmount)} />
                )}
                <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-ink">
                  <span className="text-[15px] font-semibold">Total pembayaran</span>
                  <span className="text-[18px] font-bold">{formatIDR(totals.total)}</span>
                </div>
              </div>

              {!addTo && (
                <>
                  <div className="mt-3 flex shrink-0 gap-2">
                    <label className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg bg-soft px-3">
                      <span className="text-[13px] text-muted">Diskon</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={100}
                        value={discountInput}
                        onChange={(event) => setDiscountInput(event.target.value)}
                        aria-label="Diskon persen"
                        className="h-10 w-16 bg-transparent text-right font-mono text-[14px] outline-none"
                      />
                    </label>
                    <Button
                      variant="soft"
                      className="h-10 shrink-0 px-4"
                      onClick={() => {
                        const next = Math.max(0, Math.min(100, Number(discountInput) || 0));
                        setDiscountPercent(next);
                        setDiscountInput(String(next));
                      }}
                    >
                      Diskon %
                    </Button>
                  </div>

                  <input
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="Catatan pesanan (opsional)"
                    aria-label="Catatan pesanan"
                    className="mt-2 h-10 w-full shrink-0 rounded-lg bg-soft px-3 text-[14px] text-ink outline-none placeholder:text-muted"
                  />
                </>
              )}

              <button
                type="button"
                onClick={openPayment}
                disabled={cart.length === 0}
                className="mt-3 flex w-full shrink-0 items-center justify-between rounded-full bg-action px-5 py-3.5 text-white transition hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="text-[15px] font-semibold">
                  {addTo ? 'Tambah ke pesanan' : 'Lanjut ke pembayaran'}
                </span>
                <span className="font-mono text-[15px] font-semibold">
                  {formatIDR(totals.total)}
                </span>
              </button>
            </aside>
          </div>
        </>
      )}

      <Modal
        open={Boolean(selectedProduct)}
        onClose={() => setSelectedProduct(null)}
        title={selectedProduct?.name}
        description="Pilih tambahan. Stok dihitung sesuai pilihan."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSelectedProduct(null)} className="flex-1">
              Batal
            </Button>
            <Button variant="dark" onClick={addSelectedProduct} className="flex-1">
              Tambah ke order
            </Button>
          </>
        }
      >
        {selectedProduct && (
          <div className="space-y-3">
            {selectedProduct.modifiers.map((modifier) => (
              <div
                key={modifier.id}
                className="flex items-center justify-between border-b border-[#f0f0ee] py-2 text-[11px]"
              >
                <span>
                  {modifier.name}
                  <span className="ml-1 text-[10px] text-muted">+{formatIDR(modifier.price)}</span>
                </span>
                <Switch
                  checked={selectedModifiers.includes(modifier.id)}
                  onChange={(event) =>
                    setSelectedModifiers((current) =>
                      event.target.checked
                        ? [...current, modifier.id]
                        : current.filter((id) => id !== modifier.id),
                    )
                  }
                  label={modifier.name}
                />
              </div>
            ))}

            <Field label="Catatan item">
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

      <Modal
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        title="Lanjut ke pembayaran"
        description="Server memvalidasi ulang stok saat order dikonfirmasi."
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setPaymentOpen(false);
                setOrderOpen(isPhone);
              }}
              className="flex-1"
            >
              Kembali
            </Button>
            <Button
              variant="dark"
              onClick={() => createOrderMutation.mutate()}
              disabled={createOrderMutation.isPending}
              className="flex-1"
            >
              Konfirmasi order
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-2">
          {availablePaymentMethods.map((method) => (
            <button
              key={method}
              type="button"
              onClick={() => setPaymentMethod(method)}
              className={cn(
                'rounded-xl border px-3 py-3 text-left text-[11px] transition hover:border-action',
                paymentMethod === method ? 'border-action bg-[#f7f7f5]' : 'border-line bg-surface',
              )}
            >
              {PAYMENT_METHOD_LABELS[method]}
            </button>
          ))}
          {availablePaymentMethods.length === 0 && (
            <p className="col-span-2 text-[10px] text-out">
              Tidak ada metode pembayaran aktif. Aktifkan di Pengaturan.
            </p>
          )}
        </div>
        <div className="mt-3 flex items-center justify-between rounded-lg bg-soft p-3 text-[12px] font-bold">
          <span>Total pembayaran</span>
          <span>{formatIDR(totals.total)}</span>
        </div>
      </Modal>

      <Modal
        open={Boolean(confirmedOrder)}
        onClose={() => setConfirmedOrder(null)}
        title="Order dikonfirmasi ✓"
        description={
          confirmedOrder
            ? `${confirmedOrder.orderNo} · ${confirmedOrder.typeLabel}${
                confirmedOrder.tableName ? ` · ${confirmedOrder.tableName}` : ''
              }`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Link href="/app/orders" className="flex-1">
              <Button className="w-full">Lihat pesanan</Button>
            </Link>
            <Button variant="dark" className="flex-1" onClick={() => setConfirmedOrder(null)}>
              Order baru
            </Button>
          </>
        }
      >
        {confirmedOrder && (
          <div className="space-y-2">
            <div className="flex items-center justify-between rounded-lg bg-soft p-3 text-[12px] font-bold">
              <span>Total</span>
              <span>{formatIDR(confirmedOrder.total)}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge tone="ok">{confirmedOrder.statusLabel}</Badge>
              <Badge tone="ok">{confirmedOrder.paymentStatusLabel}</Badge>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="mt-1 flex items-center justify-between text-[13px] text-muted">
      <span>{label}</span>
      <b className="font-mono font-semibold text-ink">{value}</b>
    </div>
  );
}

function SheetRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="mt-1.5 flex items-center justify-between text-[14px] text-muted">
      <span>{label}</span>
      <b className="font-mono font-semibold text-ink">{value}</b>
    </div>
  );
}
