'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MAX_ITEM_NOTE_LENGTH,
  MAX_MONEY_VALUE,
  ONLINE_PLATFORMS,
  ONLINE_PLATFORM_LABELS,
  ORDER_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  SHIPPING_AMOUNT_MESSAGE,
  computeOrderTotals,
  createIdempotencyKey,
  formatIDR,
  type OnlinePlatform,
  type OrderType,
  type PaymentMethod,
  type ServiceFee,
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
  cn,
  useToast,
} from '@pos/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { FeatureNotice } from '@/components/staff/feature-notice';
import { ModifierPicker } from '@/components/modifier-picker';
import { CartLineNote } from './cart-line-note';
import { useEffect, useMemo, useState } from 'react';

import { ApiError, apiFetch, getApiErrorMessage } from '@/lib/api';
import { apiFetchAll } from '@/lib/api-all';
import { parseShippingInput } from '@/lib/csv-number';
import { useIsPhone } from '@/lib/use-phone';
import { groupErrors, modifierLabels, selectedWithGroups, unitPrice as pickerUnitPrice } from '@/lib/modifier-picker';
import { hasFeature, useEntitlements } from '@/lib/entitlements';
import type { OrderDto, OrderSummaryDto, ProductDto, StoreDto } from '@/lib/types';
import { categoryNames, productInCategoryName } from '@/lib/product-category';

interface CartLine {
  key: string;
  productId: string;
  name: string;
  imageUrl: string;
  unitPrice: number;
  quantity: number;
  modifierIds: string[];
  /** Label pilihan per grup: "Saus steak: Black pepper", "Sambal: SP, P", "Keju". */
  modifierNames: string[];
  note: string;
}

// Kunci penggabungan baris: produk + daftar modifier + catatan.
function lineKey(productId: string, modifierIds: string[], note: string) {
  return `${productId}|${[...modifierIds].sort().join(',')}|${note}`;
}

const PAYMENT_METHODS: PaymentMethod[] = ['CASH', 'QRIS', 'CARD', 'UNPAID', 'COMPLIMENT'];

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
  const [onlinePlatform, setOnlinePlatform] = useState<OnlinePlatform>('GOFOOD');
  // Nomor meja dine-in diketik kasir (teks bebas), bukan pilihan dari daftar meja.
  const [tableLabel, setTableLabel] = useState('');
  const [debouncedTableLabel, setDebouncedTableLabel] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedTableLabel(tableLabel.trim()), 300);
    return () => clearTimeout(timer);
  }, [tableLabel]);
  const [note, setNote] = useState('');
  const [discountInput, setDiscountInput] = useState('0');
  const [serviceFeeType, setServiceFeeType] = useState<ServiceFee['type']>('PERCENT');
  const [serviceFeeInput, setServiceFeeInput] = useState('');
  // Persen layanan yang diubah kasir saat bayar; kosong = pakai default toko dari Pengaturan.
  const [serviceRateInput, setServiceRateInput] = useState('');
  const [shippingInput, setShippingInput] = useState('');
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [complimentReason, setComplimentReason] = useState('');
  const isCompliment = paymentMethod === 'COMPLIMENT';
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

  // Foto QRIS toko hanya diambil saat kasir memilih QRIS di dialog pembayaran.
  const qrisQuery = useQuery({
    queryKey: ['store', 'qris'],
    queryFn: () => apiFetch<{ imageUrl: string | null }>('/store/qris'),
    enabled: paymentMethod === 'QRIS',
    staleTime: 60_000,
  });

  const entitlementsQuery = useEntitlements();
  const qrEnabled = hasFeature(entitlementsQuery.data, 'qr');
  const modifiersEnabled = hasFeature(entitlementsQuery.data, 'mod');

  const productsQuery = useQuery({
    queryKey: ['products', 'pos'],
    queryFn: () => apiFetchAll<ProductDto>('/products?limit=100&includeInactive=false'),
    refetchInterval: 20_000,
  });


  // Meja yang masih punya open order: item baru masuk ke pesanan itu, bukan nomor baru.
  const tableOpenOrderQuery = useQuery({
    queryKey: ['orders', 'table-open', debouncedTableLabel],
    queryFn: () =>
      apiFetch<OrderSummaryDto[]>(
        `/orders?tableLabel=${encodeURIComponent(debouncedTableLabel)}&paymentStatus=UNPAID&limit=10`,
      ),
    enabled: Boolean(!addTo && orderType === 'DINE_IN' && debouncedTableLabel),
  });
  const tableOpenOrder =
    !addTo && orderType === 'DINE_IN' && debouncedTableLabel && debouncedTableLabel === tableLabel.trim()
      ? tableOpenOrderQuery.data?.find((order) => order.type === 'DINE_IN' && order.status !== 'CANCELLED')
      : undefined;
  const mergeTarget = addTo ?? tableOpenOrder?.orderNo ?? null;

  const store = storeQuery.data;
  const products = useMemo(() => productsQuery.data ?? [], [productsQuery.data]);

  const availablePaymentMethods = useMemo(
    () => PAYMENT_METHODS.filter(
        (method) => store?.settings.paymentMethods[method] ?? method !== 'COMPLIMENT',
      ),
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
      setTableLabel('');
    }
  }, [entitlementsQuery.isSuccess, qrEnabled, orderType]);

  const posProducts = useMemo(
    () =>
      products.filter(
        (product) =>
          product.isActive &&
          product.publishedChannels.POS &&
          product.stockStatus !== 'SETUP' &&
          !product.modifiersIncomplete,
      ),
    [products],
  );

  const categories = useMemo(
    () => ['All', ...categoryNames(posProducts)],
    [posProducts],
  );

  // Chip terpilih yang hilang (kategori diganti nama atau dihapus) kembali ke All, bukan daftar kosong.
  const activeCategory = categories.includes(category) ? category : 'All';

  const visibleProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    return posProducts.filter((product) => {
      if (activeCategory !== 'All' && !productInCategoryName(product, activeCategory)) {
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
  }, [posProducts, activeCategory, search, availableOnly]);

  // Diskon berlaku saat diketik; kosong/tidak valid = 0, dijepit 0-100 seperti server.
  const discountPercent = Math.max(0, Math.min(100, Number(discountInput) || 0));
  const subtotal = cart.reduce((total, line) => total + line.unitPrice * line.quantity, 0);
  // Online food: service toko diganti fee yang diisi kasir (kosong = Rp0), sama dengan server; gugur pada komplimen.
  const serviceFee: ServiceFee | null =
    orderType === 'ONLINE' && !isCompliment
      ? {
          type: serviceFeeType,
          value: Math.max(0, Math.min(serviceFeeType === 'PERCENT' ? 100 : MAX_MONEY_VALUE, Number(serviceFeeInput) || 0)),
        }
      : null;
  // Layanan toko bisa diubah per pesanan (bukan online food, bukan komplimen, bukan tambah item); kosong = default toko.
  const storeServiceRate = store?.settings.serviceRate ?? 0;
  const canEditServiceRate = !addTo && orderType !== 'ONLINE' && !isCompliment;
  const serviceRateOverride =
    canEditServiceRate && serviceRateInput.trim() !== '' ? Math.max(0, Math.min(100, Number(serviceRateInput) || 0)) : null;
  const effectiveServiceRate = serviceRateOverride ?? storeServiceRate;
  // Ongkir hanya untuk Delivery; isian tidak sah atau komplimen memblokir konfirmasi, bukan dibulatkan diam-diam.
  const shippingAmount = !addTo && orderType === 'DELIVERY' ? parseShippingInput(shippingInput) : 0;
  const shippingError =
    shippingAmount === null
      ? SHIPPING_AMOUNT_MESSAGE
      : isCompliment && shippingAmount > 0
        ? 'Komplimen tidak memakai ongkir'
        : null;
  const totals = computeOrderTotals({
    subtotal,
    // Sama dengan server: komplimen = diskon 100%.
    discountPercent: isCompliment ? 100 : discountPercent,
    serviceRate: effectiveServiceRate,
    taxRate: store?.settings.taxRate ?? 0,
    rounding: store?.settings.rounding ?? 0,
    serviceFee,
    shippingAmount: shippingError ? 0 : (shippingAmount ?? 0),
  });

  function changeOrderType(type: OrderType) {
    setOrderType(type);
    setShippingInput('');
  }

  const createOrderMutation = useMutation({
    mutationFn: async () =>
      apiFetch<{ order: OrderDto; duplicate: boolean }>('/orders', {
        method: 'POST',
        body: {
          idempotencyKey,
          channel: 'POS',
          type: orderType,
          tableLabel: orderType === 'DINE_IN' ? tableLabel.trim() : undefined,
          onlinePlatform: orderType === 'ONLINE' ? onlinePlatform : undefined,
          note,
          discountPercent,
          serviceFee: serviceFee ?? undefined,
          serviceRate: serviceRateOverride ?? undefined,
          shippingAmount: shippingAmount ?? 0,
          paymentMethod,
          complimentReason: isCompliment ? complimentReason.trim() : undefined,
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
      setServiceFeeInput('');
      setServiceRateInput('');
      setShippingInput('');
      setNote('');
      setTableLabel('');
      setOrderType('DINE_IN');
      setPaymentMethod('CASH');
      setComplimentReason('');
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
      // Ditolak karena meja sudah punya open order: muat ulang agar tombol beralih ke "Tambah Pesanan".
      if (error instanceof ApiError && (error.details as { orderNo?: string } | undefined)?.orderNo) {
        void queryClient.invalidateQueries({ queryKey: ['orders', 'table-open'] });
        setPaymentOpen(false);
        setOrderOpen(isPhone);
      }
    },
  });

  const addItemsMutation = useMutation({
    mutationFn: async (target: string) =>
      apiFetch<OrderDto>(`/orders/${target}/items`, {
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
    const unitPrice = pickerUnitPrice(product, modifierIds);
    const key = lineKey(product.id, modifierIds, lineNote);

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
          modifierNames: modifierLabels(selectedWithGroups(product, modifierIds)),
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
    if (product.modifiersIncomplete) {
      toast('Pilihan menu belum lengkap.', 'error');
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

  const selectedErrors = selectedProduct ? groupErrors(selectedProduct, selectedModifiers) : [];

  function addSelectedProduct() {
    if (!selectedProduct || groupErrors(selectedProduct, selectedModifiers).length > 0) {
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

  // Catatan yang membuat kunci sama dengan baris lain menggabungkan keduanya; jumlah item tetap.
  function changeNote(index: number, lineNote: string) {
    setCart((current) => {
      const line = current[index];
      if (!line) return current;
      const key = lineKey(line.productId, line.modifierIds, lineNote);
      const target = current.findIndex((other) => other.key === key);
      if (target === index) return current;
      if (target === -1) {
        return current.map((other, i) => (i === index ? { ...other, key, note: lineNote } : other));
      }
      return current
        .map((other, i) =>
          i === target ? { ...other, quantity: other.quantity + line.quantity } : other,
        )
        .filter((_, i) => i !== index);
    });
  }

  function clearOrder() {
    setCart([]);
    setDiscountInput('0');
    setServiceFeeInput('');
    setServiceRateInput('');
    setShippingInput('');
    setNote('');
    toast('Order dikosongkan.');
  }

  function openPayment() {
    if (cart.length === 0) {
      toast('Keranjang masih kosong.', 'error');
      return;
    }

    if (mergeTarget) {
      if (!addItemsMutation.isPending) addItemsMutation.mutate(mergeTarget);
      return;
    }

    if (orderType === 'DINE_IN' && !tableLabel.trim()) {
      toast('Isi nomor meja untuk pesanan dine-in.', 'error');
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
  const tableName = tableLabel.trim() || undefined;
  const orderContextLabel = addTo
    ? `Item tambahan · ${addTarget?.tableName ?? `#${addTo}`}`
    : orderType === 'ONLINE'
      ? `${ORDER_TYPE_LABELS.ONLINE} · ${ONLINE_PLATFORM_LABELS[onlinePlatform]}`
      : `${ORDER_TYPE_LABELS[orderType]}${orderType === 'DINE_IN' && tableName ? ` · ${tableName}` : ''}`;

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
                    : posProducts.filter((product) => productInCategoryName(product, item)).length;
                const active = activeCategory === item;

                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setCategory(item)}
                    aria-pressed={active}
                    className={cn(
                      'shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-[13px] font-semibold transition',
                      active ? 'bg-gradient-to-b from-[#8b7ce8] to-action text-white shadow-lift' : 'bg-surface text-ink shadow-soft hover:bg-soft',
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
                          'relative flex items-center gap-2.5 rounded-2xl border border-line bg-surface shadow-soft p-3',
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
                        <span className="shrink-0 font-mono text-[14px] font-semibold text-action">
                          {formatIDR(product.price)}
                        </span>
                        <button
                          type="button"
                          onClick={() => openProduct(product)}
                          disabled={out}
                          aria-label={`Tambah ${product.name}`}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#ddd7fb] after:absolute after:inset-0 after:rounded-2xl text-[22px] leading-none text-action transition hover:bg-[#cfc7f8] disabled:cursor-not-allowed disabled:text-faint"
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
              className="mt-2 flex shrink-0 items-center gap-3 rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift px-5 py-3.5 text-white shadow-lg transition hover:bg-hover"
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
                <p className="mt-0.5 text-[13px] text-muted">{orderContextLabel}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-soft px-3 py-1 text-[12px] font-semibold text-ink">
                  {itemCount} item
                </span>
                <button
                  type="button"
                  onClick={() => setOrderOpen(false)}
                  aria-label="Tutup order detail"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-soft text-[18px] text-ink hover:bg-accent"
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
                    onChange={(event) => changeOrderType(event.target.value as OrderType)}
                    aria-label="Tipe pesanan"
                  >
                    {qrEnabled && <option value="DINE_IN">Dine-in</option>}
                    <option value="TAKEAWAY">Takeaway</option>
                    <option value="LANGSUNG">Langsung</option>
                    <option value="ONLINE">Online Food</option>
                    <option value="DELIVERY">Delivery</option>
                  </Select>
                  {orderType === 'DINE_IN' ? (
                    <Input
                      value={tableLabel}
                      onChange={(event) => setTableLabel(event.target.value)}
                      maxLength={16}
                      placeholder="Nomor meja"
                      aria-label="Nomor meja"
                    />
                  ) : orderType === 'ONLINE' ? (
                    <Select
                      value={onlinePlatform}
                      onChange={(event) => setOnlinePlatform(event.target.value as OnlinePlatform)}
                      aria-label="Platform online"
                    >
                      {ONLINE_PLATFORMS.map((item) => (
                        <option key={item} value={item}>
                          {ONLINE_PLATFORM_LABELS[item]}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <div className="flex items-center justify-center rounded-lg bg-soft text-[12px] text-muted">
                      Tanpa meja
                    </div>
                  )}
                </div>
                {tableOpenOrder && (
                  <p className="mb-3 rounded-lg bg-soft px-3 py-2 text-[12px] text-ink">
                    Meja ini masih open order <b>#{tableOpenOrder.orderNo}</b>. Item akan ditambahkan ke pesanan itu.
                  </p>
                )}

                {!qrEnabled && entitlementsQuery.isSuccess && (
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
                      <CartLineNote
                        name={line.name}
                        note={line.note}
                        onSave={(value) => changeNote(index, value)}
                      />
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
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-[18px] text-ink"
                      >
                        +
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <button
              type="button"
              onClick={openPayment}
              disabled={cart.length === 0}
              className="mt-4 flex w-full items-center justify-between rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift px-6 py-4 text-white transition hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="text-[16px] font-semibold">
                {mergeTarget ? 'Tambah Pesanan' : 'Lanjut Pembayaran'}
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
                        : posProducts.filter((product) => productInCategoryName(product, item)).length;
                    const active = activeCategory === item;

                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setCategory(item)}
                        aria-pressed={active}
                        className={cn(
                          'shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-[14px] font-semibold transition',
                          active ? 'bg-gradient-to-b from-[#8b7ce8] to-action text-white shadow-lift' : 'bg-surface text-ink shadow-soft hover:bg-soft',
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
                            'relative flex flex-col rounded-2xl border border-line bg-surface shadow-soft p-3',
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
                            <span className="font-mono text-[14px] font-semibold text-action">
                              {formatIDR(product.price)}
                            </span>
                            <button
                              type="button"
                              onClick={() => openProduct(product)}
                              disabled={out}
                              aria-label={`Tambah ${product.name}`}
                              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#ddd7fb] after:absolute after:inset-0 after:rounded-2xl text-[22px] leading-none text-action transition hover:bg-[#cfc7f8] disabled:cursor-not-allowed disabled:text-faint"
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
            <aside className="flex max-h-[55vh] min-h-0 w-full shrink-0 flex-col self-start rounded-2xl bg-surface shadow-soft p-5 lg:max-h-full lg:w-[380px]">
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-[20px] font-bold tracking-tight text-ink">Order detail</h2>
                  <p className="mt-0.5 text-[12px] text-muted">
                    {addTo
                      ? `Item tambahan · ${addTarget?.tableName ?? `#${addTo}`}`
                      : `${ORDER_TYPE_LABELS[orderType]} · ${orderType === 'DINE_IN' ? (tableName ?? 'Isi nomor meja') : orderType === 'ONLINE' ? ONLINE_PLATFORM_LABELS[onlinePlatform] : 'Tanpa meja'}`}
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
                      onChange={(event) => changeOrderType(event.target.value as OrderType)}
                      aria-label="Tipe pesanan"
                    >
                      {qrEnabled && <option value="DINE_IN">Dine-in</option>}
                      <option value="TAKEAWAY">Takeaway</option>
                      <option value="LANGSUNG">Langsung</option>
                      <option value="ONLINE">Online Food</option>
                    <option value="DELIVERY">Delivery</option>
                    </Select>
                    {orderType === 'DINE_IN' ? (
                      <Input
                        value={tableLabel}
                        onChange={(event) => setTableLabel(event.target.value)}
                        maxLength={16}
                        placeholder="Nomor meja"
                        aria-label="Nomor meja"
                      />
                    ) : orderType === 'ONLINE' ? (
                      <Select
                        value={onlinePlatform}
                        onChange={(event) =>
                          setOnlinePlatform(event.target.value as OnlinePlatform)
                        }
                        aria-label="Platform online"
                      >
                        {ONLINE_PLATFORMS.map((item) => (
                          <option key={item} value={item}>
                            {ONLINE_PLATFORM_LABELS[item]}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <div className="flex items-center justify-center rounded-lg bg-soft text-[13px] text-muted">
                        Tanpa meja
                      </div>
                    )}
                  </div>
                  {tableOpenOrder && (
                    <p className="mb-3 rounded-lg bg-soft px-3 py-2 text-[12px] text-ink">
                      Meja ini masih open order <b>#{tableOpenOrder.orderNo}</b>. Item akan ditambahkan ke pesanan itu.
                    </p>
                  )}

                  {!qrEnabled && entitlementsQuery.isSuccess && (
                    <FeatureNotice feature="qr" compact className="mb-2" />
                  )}
                </>
              )}

              <div className="min-h-[56px] flex-1 overflow-y-auto">
                {cart.length === 0 ? (
                  <div className="flex flex-col items-center rounded-2xl bg-[#f3f1fb] px-4 py-6 text-center">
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
                      <li key={line.key} className="flex items-center gap-3 rounded-xl bg-[#f3f1fb] p-2">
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
                          <CartLineNote
                            name={line.name}
                            note={line.note}
                            onSave={(value) => changeNote(index, value)}
                          />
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
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-accent text-[15px] text-ink"
                          >
                            +
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <button
                type="button"
                onClick={openPayment}
                disabled={cart.length === 0}
                className="mt-3 flex w-full shrink-0 items-center justify-between rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift px-5 py-3.5 text-white transition hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="text-[15px] font-semibold">
                  {mergeTarget ? 'Tambah Pesanan' : 'Lanjut ke pembayaran'}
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
            <Button
              variant="dark"
              onClick={addSelectedProduct}
              disabled={selectedErrors.length > 0}
              className="flex-1"
            >
              Tambah ke order
            </Button>
          </>
        }
      >
        {selectedProduct && (
          <div className="space-y-3">
            <ModifierPicker
              product={selectedProduct}
              selected={selectedModifiers}
              onChange={setSelectedModifiers}
            />
            {selectedErrors.length > 0 && (
              <p className="text-[11px] text-out" role="status">
                Lengkapi pilihan: {selectedErrors.join(' · ')}
              </p>
            )}
            <p className="flex justify-between text-[12px] font-semibold text-ink">
              <span>Harga</span>
              <span className="font-mono" aria-label="Harga item">
                {formatIDR(pickerUnitPrice(selectedProduct, selectedModifiers) * itemQuantity)}
              </span>
            </p>

            <Field label="Catatan item">
              <Input
                value={itemNote}
                onChange={(event) => setItemNote(event.target.value)}
                maxLength={MAX_ITEM_NOTE_LENGTH}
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
        label="Lanjut ke pembayaran"
        title={
          <span className="flex flex-wrap items-center gap-2">
            Lanjut ke pembayaran
            <span className="inline-flex items-center gap-1 rounded-md bg-soft px-2 py-0.5 text-[11px] font-medium text-muted">
              <PayIcon d="M4 10h16M6 10v8M18 10v8M5 6h14l1 4H4z" className="h-3.5 w-3.5" />
              {orderContextLabel}
            </span>
          </span>
        }
        description="Server memvalidasi ulang stok saat order dikonfirmasi."
        size="sm"
        footer={
          <>
            <Button
              variant="soft"
              onClick={() => {
                setPaymentOpen(false);
                setOrderOpen(isPhone);
              }}
              className="h-11 flex-[0.7] rounded-full border-transparent"
            >
              Kembali
            </Button>
            <Button
              variant="dark"
              onClick={() => createOrderMutation.mutate()}
              disabled={
                createOrderMutation.isPending ||
                (isCompliment && !complimentReason.trim()) ||
                Boolean(shippingError)
              }
              className="h-11 flex-1 rounded-full"
            >
              <PayIcon d={CHECK_CIRCLE} />
              Konfirmasi order
            </Button>
          </>
        }
      >
        <div className="rounded-2xl bg-soft px-4 py-3.5">
          <SummaryRow label="Total item" value={`${itemCount} item`} />
          <SummaryRow label="Subtotal" value={formatIDR(totals.subtotal)} />
          <SummaryRow
            label={isCompliment ? 'Komplimen (100%)' : `Diskon (${discountPercent}%)`}
            value={`- ${formatIDR(totals.discountAmount)}`}
          />
          {serviceFee ? (
            <SummaryRow
              label={serviceFee.type === 'PERCENT' ? `Service fee (${serviceFee.value}%)` : 'Service fee'}
              value={formatIDR(totals.serviceAmount)}
            />
          ) : effectiveServiceRate > 0 && orderType !== 'ONLINE' && (
            <SummaryRow
              label={`Layanan (${effectiveServiceRate}%)`}
              value={formatIDR(totals.serviceAmount)}
            />
          )}
          {(store?.settings.taxRate ?? 0) > 0 && (
            <SummaryRow
              label={`${store?.settings.taxName ?? 'Pajak'} (${store?.settings.taxRate}%)`}
              value={formatIDR(totals.taxAmount)}
            />
          )}
          {!shippingError && (shippingAmount ?? 0) > 0 && (
            <SummaryRow label="Ongkir" value={formatIDR(shippingAmount ?? 0)} />
          )}
          {totals.roundingAmount !== 0 && (
            <SummaryRow label="Pembulatan" value={formatIDR(totals.roundingAmount)} />
          )}
          <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-ink">
            <span className="text-[15px] font-semibold">Total pembayaran</span>
            <span className="text-[22px] font-bold tracking-tight">{formatIDR(totals.total)}</span>
          </div>
        </div>

        {!addTo && (
          <>
            <div className="mt-3 flex shrink-0 gap-2">
              <label className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg bg-soft px-3">
                <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                  <PayIcon d="M3 12V4h8l9 9-8 8zM7.5 7.5h.01" />
                  Diskon
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={100}
                  value={discountInput}
                  onChange={(event) => setDiscountInput(event.target.value)}
                  onBlur={() => setDiscountInput(String(discountPercent))}
                  aria-label="Diskon persen"
                  className="h-10 w-16 bg-transparent text-right font-mono text-[14px] outline-none"
                />
              </label>
            </div>

            {canEditServiceRate && (
              <div className="mt-2 shrink-0">
                <label className="flex min-w-0 items-center justify-between gap-2 rounded-lg bg-soft px-3">
                  <span className="text-[13px] font-medium text-ink">Layanan (%)</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={100}
                    value={serviceRateInput}
                    onChange={(event) => setServiceRateInput(event.target.value)}
                    placeholder={String(storeServiceRate)}
                    aria-label="Persen layanan"
                    className="h-10 w-24 bg-transparent text-right font-mono text-[14px] outline-none"
                  />
                </label>
              </div>
            )}

            {serviceFee && (
              <div className="mt-2 flex shrink-0 gap-2">
                <label className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg bg-soft px-3">
                  <span className="text-[13px] font-medium text-ink">Service fee</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={serviceFeeType === 'PERCENT' ? 100 : undefined}
                    value={serviceFeeInput}
                    onChange={(event) => setServiceFeeInput(event.target.value)}
                    placeholder="0"
                    aria-label="Service fee"
                    className="h-10 w-24 bg-transparent text-right font-mono text-[14px] outline-none"
                  />
                </label>
                <div role="group" aria-label="Satuan service fee" className="flex shrink-0 rounded-lg bg-soft p-1">
                  {(['AMOUNT', 'PERCENT'] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      aria-pressed={serviceFeeType === type}
                      onClick={() => setServiceFeeType(type)}
                      className={cn(
                        'h-8 rounded-md px-3 text-[13px] font-semibold transition',
                        serviceFeeType === type ? 'bg-surface text-ink shadow-sm' : 'text-muted',
                      )}
                    >
                      {type === 'AMOUNT' ? 'Rp' : '%'}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {orderType === 'DELIVERY' && (
              <div className="mt-2 shrink-0">
                <label className="flex min-w-0 items-center justify-between gap-2 rounded-lg bg-soft px-3">
                  <span className="text-[13px] font-medium text-ink">Ongkir (Rp)</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={shippingInput}
                    onChange={(event) => setShippingInput(event.target.value)}
                    placeholder="0"
                    aria-label="Ongkir (Rp)"
                    aria-invalid={Boolean(shippingError)}
                    className="h-10 w-28 bg-transparent text-right font-mono text-[14px] outline-none"
                  />
                </label>
                {shippingError && (
                  <p role="alert" className="mt-1 text-[12px] text-out">
                    {shippingError}
                  </p>
                )}
              </div>
            )}

            <label className="mt-2 flex h-10 w-full shrink-0 items-center gap-2 rounded-lg bg-soft px-3 text-muted">
              <PayIcon d="M4 6h16M4 11h10M4 16h7M15 19l5-5-2-2-5 5v2z" />
              <input
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Catatan pesanan (opsional)"
                aria-label="Catatan pesanan"
                className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-muted"
              />
            </label>
          </>
        )}

        <div className="mb-2 mt-4 flex items-center justify-between">
          <p className="text-[13px] font-semibold text-ink">Metode pembayaran</p>
          {availablePaymentMethods.includes(paymentMethod) && (
            <p className="text-[11px] font-medium text-muted">
              Dipilih: {PAYMENT_METHOD_LABELS[paymentMethod]}
            </p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {availablePaymentMethods.map((method) => {
            const selected = paymentMethod === method;
            const compliment = method === 'COMPLIMENT';
            return (
              <button
                key={method}
                type="button"
                aria-pressed={selected}
                onClick={() => setPaymentMethod(method)}
                className={cn(
                  'flex items-center gap-2 rounded-lg border px-3 text-left text-[14px] font-medium transition',
                  compliment ? 'col-span-2 h-[52px]' : 'h-11',
                  compliment
                    ? selected
                      ? 'border-[#b3261e] bg-[#f6cfcb] text-[#5c1410] ring-1 ring-[#b3261e]'
                      : 'border-[#d46a62] bg-[#fadcd9] text-[#5c1410] hover:border-[#b3261e]'
                    : selected
                      ? 'border-transparent bg-gradient-to-b from-[#8b7ce8] to-action text-white shadow-lift'
                      : 'border-line bg-[#f6f4fd] text-ink hover:border-[#cfc7f2]',
                )}
              >
                <PayIcon d={PAYMENT_METHOD_ICONS[method]} />
                <span className="flex-1">{PAYMENT_METHOD_LABELS[method]}</span>
                {compliment && (
                  <span aria-hidden="true" className="rounded-full bg-[#b3261e] px-2.5 py-1 text-[11px] font-semibold text-white">
                    Gratis · 100%
                  </span>
                )}
                {selected && <PayIcon d={CHECK_CIRCLE} className="h-4 w-4 shrink-0" />}
              </button>
            );
          })}
          {availablePaymentMethods.length === 0 && (
            <p className="col-span-2 text-[10px] text-out">
              Tidak ada metode pembayaran aktif. Aktifkan di Pengaturan.
            </p>
          )}
        </div>
        {paymentMethod === 'QRIS' && qrisQuery.data?.imageUrl && (
          <div className="mt-2 rounded-lg border border-line bg-surface p-3 text-center">
            <img src={qrisQuery.data.imageUrl} alt="QRIS toko" className="mx-auto max-h-64 w-auto object-contain" />
            <p className="mt-1 text-[12px] text-muted">Tunjukkan ke pelanggan, lalu konfirmasi setelah uang masuk.</p>
          </div>
        )}
        {isCompliment && (
          <input
            value={complimentReason}
            onChange={(event) => setComplimentReason(event.target.value)}
            maxLength={160}
            placeholder="Alasan komplimen (wajib), mis. tamu pemilik"
            aria-label="Alasan komplimen"
            className="mt-2 h-10 w-full rounded-lg bg-soft px-3 text-[14px] text-ink outline-none placeholder:text-muted"
          />
        )}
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

const CHECK_CIRCLE = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M8.5 12l2.5 2.5 4.5-5';

const PAYMENT_METHOD_ICONS: Record<PaymentMethod, string> = {
  CASH: 'M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M6 10v4M18 10v4',
  QRIS: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2',
  CARD: 'M3 6h18v12H3zM3 10h18M7 15h4',
  UNPAID: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2',
  COMPLIMENT: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2-4-6-3-5 0M12 7c2-4 6-3 5 0',
};

function PayIcon({ d, className = 'h-4 w-4 shrink-0' }: { d: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={d} />
    </svg>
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
