'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HOME_VIEWS, HOME_VIEW_LABELS, formatIDR, type HomeView } from '@pos/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  KpiCard,
  LoadingState,
  SectionCard,
  Tabs,
  cn,
  useToast,
} from '@pos/ui';
import Link from 'next/link';

import { FeatureNotice } from '@/components/staff/feature-notice';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { useAuth } from '@/components/providers/auth-provider';
import { BusinessesOverview } from '@/components/staff/businesses-overview';
import { OnboardingCard } from '@/components/staff/onboarding-card';
import { OrderDetailModal } from '@/components/staff/order-detail-modal';
import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { hasFeature, useEntitlements } from '@/lib/entitlements';
import { formatDateTime, greeting, orderStatusTone, tableStatusTone } from '@/lib/format';
import type { DashboardData, OrderDto, RevenueSeries, TableDto } from '@/lib/types';

type HomeTab = 'pesanan' | 'meja' | 'stok' | 'produk';

export default function HomePage() {
  const { staff } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [variant, setVariant] = useState<HomeView>('FOKUS');
  const [tab, setTab] = useState<HomeTab>('pesanan');
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem('pos.homeView');
    if (stored && (HOME_VIEWS as readonly string[]).includes(stored)) {
      setVariant(stored as HomeView);
    }
  }, []);

  function changeVariant(next: HomeView) {
    setVariant(next);
    window.localStorage.setItem('pos.homeView', next);
  }

  const entitlementsQuery = useEntitlements();
  const qrEnabled = hasFeature(entitlementsQuery.data, 'qr');
  const inventoryEnabled = hasFeature(entitlementsQuery.data, 'inv');
  const multiEnabled = hasFeature(entitlementsQuery.data, 'multi');

  const dashboardQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiFetch<DashboardData>('/dashboard'),
    refetchInterval: 15_000,
  });

  const tablesQuery = useQuery({
    queryKey: ['tables', 'home'],
    queryFn: () => apiFetch<TableDto[]>('/tables?limit=100'),
    enabled: variant === 'TAB' && qrEnabled,
  });

  const topProductsQuery = useQuery({
    queryKey: ['reports', 'top-products', 'home'],
    queryFn: () =>
      apiFetch<Array<{ name: string; quantity: number }>>('/reports/top-products?limit=10'),
    staleTime: 60_000,
  });

  const advanceMutation = useMutation({
    mutationFn: async (payload: { orderNo: string; target: string }) =>
      apiFetch<OrderDto>(`/orders/${payload.orderNo}/status`, {
        method: 'PATCH',
        body: { status: payload.target, note: '' },
      }),
    onSuccess: () => {
      toast('Status pesanan diperbarui.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['tables'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const confirmMutation = useMutation({
    mutationFn: async (order: OrderDto) =>
      apiFetch<OrderDto>(`/orders/${order.orderNo}/confirm`, { method: 'POST' }),
    onSuccess: () => {
      toast('Pesanan dikonfirmasi. Stok dikonsumsi.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['tables'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const serveMutation = useMutation({
    mutationFn: async (requestId: string) =>
      apiFetch(`/service-requests/${requestId}/serve`, { method: 'POST' }),
    onSuccess: () => {
      toast('Permintaan meja dilayani.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['tables'] });
      void queryClient.invalidateQueries({ queryKey: ['service-requests'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const simulateMutation = useMutation({
    mutationFn: async (kind: 'qr' | 'race') =>
      apiFetch(kind === 'qr' ? '/dev/simulate/qr-order' : '/dev/simulate/race-order', {
        method: 'POST',
      }),
    onSuccess: (_data, kind) => {
      toast(
        kind === 'qr'
          ? 'Pesanan QR simulasi berhasil dibuat.'
          : 'Simulasi dua pesanan bersamaan selesai.',
        'success',
      );
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['tables'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const data = dashboardQuery.data;

  const inbox = useMemo(() => {
    if (!data) {
      return [];
    }

    const items: Array<{
      key: string;
      title: string;
      description: string;
      action?: ReactNode;
    }> = [];

    for (const order of data.pendingOrders) {
      items.push({
        key: `order-${order.id}`,
        title: `${order.orderNo} · ${order.channelLabel}${order.tableName ? ` · ${order.tableName}` : ''}`,
        description: order.items.map((item) => `${item.quantity}× ${item.name}`).join(', '),
        action: (
          <Button
            size="sm"
            variant="dark"
            onClick={() => confirmMutation.mutate(order)}
            disabled={confirmMutation.isPending}
          >
            Konfirmasi
          </Button>
        ),
      });
    }

    for (const request of data.serviceRequests) {
      items.push({
        key: `request-${request.id}`,
        title: request.tableName,
        description: `${request.typeLabel} · ${formatDateTime(request.createdAt)}`,
        action: (
          <Button
            size="sm"
            onClick={() => serveMutation.mutate(request.id)}
            disabled={serveMutation.isPending}
          >
            Selesai dilayani
          </Button>
        ),
      });
    }

    for (const product of data.badProducts) {
      items.push({
        key: `product-${product.id}`,
        title: `${product.name} tidak siap`,
        description: product.reason,
        action: (
          <Link href="/app/products">
            <Button size="sm">Perbaiki</Button>
          </Link>
        ),
      });
    }

    for (const ingredient of data.lowIngredients) {
      items.push({
        key: `ingredient-${ingredient.id}`,
        title: `Stok ${ingredient.name} rendah`,
        description: `Tersedia ${ingredient.available} ${ingredient.baseUnit}, minimum ${ingredient.minStock} ${ingredient.baseUnit}`,
        action: (
          <Link href="/app/inventory">
            <Button size="sm" variant="dark">
              Restock
            </Button>
          </Link>
        ),
      });
    }

    return items;
  }, [data, confirmMutation, serveMutation]);

  const active = data?.activeOrders ?? [];
  const pending = data?.pendingOrders ?? [];
  const processing = active.filter(
    (order) => order.status === 'CONFIRMED' || order.status === 'PREPARING',
  );
  const ready = active.filter((order) => order.status === 'READY');

  const tabCounts: Record<HomeTab, number> = {
    pesanan: pending.length || active.length,
    meja: data?.serviceRequests.length ?? 0,
    stok: data?.lowIngredients.length ?? 0,
    produk: data?.badProducts.length ?? 0,
  };

  if (dashboardQuery.isLoading) {
    return <LoadingState label="Memuat beranda..." />;
  }

  if (dashboardQuery.isError) {
    return (
      <ErrorState
        description={getApiErrorMessage(dashboardQuery.error)}
        action={
          <Button size="sm" onClick={() => void dashboardQuery.refetch()}>
            Coba lagi
          </Button>
        }
      />
    );
  }

  if (!data) {
    return <EmptyState title="Data beranda tidak tersedia" />;
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[10px] text-muted">
        <span>Tampilan beranda</span>
        {HOME_VIEWS.map((view) => (
          <button
            key={view}
            type="button"
            onClick={() => changeVariant(view)}
            className={`rounded-lg border px-2.5 py-1 text-[10px] transition ${
              variant === view
                ? 'border-action bg-action text-white'
                : 'border-line bg-surface text-ink hover:border-action'
            }`}
          >
            {HOME_VIEW_LABELS[view]}
          </button>
        ))}
      </div>

      {staff?.role === 'OWNER' && <OnboardingCard />}
      {staff?.role === 'OWNER' && multiEnabled && <BusinessesOverview />}
      <RevenueOverview />

      {variant === 'FOKUS' && (
        <div className="space-y-3">
          <div>
            <h2 className="text-[20px] font-bold tracking-tight text-ink">
              {greeting()}, {staff?.name ?? 'Pemilik'}
            </h2>
            <p className="mt-1 text-[10px] text-muted">
              {data.kpis.activeOrders} pesanan aktif · {data.kpis.paidCount} transaksi lunas hari
              ini
            </p>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <Link href="/app/pos">
              <button className="flex w-full flex-col gap-1 rounded-xl border border-action bg-action p-4 text-left text-white">
                <b className="text-[14px]">Mulai transaksi</b>
                <span className="text-[10px] text-white/70">Buka kasir dan pilih menu</span>
              </button>
            </Link>
            <Link href="/app/orders">
              <button className="flex w-full flex-col gap-1 rounded-xl border border-line bg-surface p-4 text-left transition hover:border-action">
                <b className="text-[14px] text-ink">Pesanan</b>
                <span className="text-[10px] text-muted">
                  {data.kpis.activeOrders} aktif
                  {pending.length ? ` · ${pending.length} perlu konfirmasi` : ''}
                </span>
              </button>
            </Link>
            {inventoryEnabled && (
              <Link href="/app/inventory">
                <button className="flex w-full flex-col gap-1 rounded-xl border border-line bg-surface p-4 text-left transition hover:border-action">
                  <b className="text-[14px] text-ink">Tambah stok</b>
                  <span className="text-[10px] text-muted">Catat bahan masuk</span>
                </button>
              </Link>
            )}
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <KpiCard label="Omzet hari ini" value={formatIDR(data.kpis.revenueToday)} />
            <KpiCard label="Transaksi lunas" value={data.kpis.paidCount} />
            <KpiCard
              label={inventoryEnabled ? 'Produk tidak siap' : 'Produk belum punya HPP'}
              value={data.kpis.badProducts}
            />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <SectionCard
              title="Perlu tindakan"
              description={inbox.length ? `${inbox.length} item` : 'Semua beres'}
            >
              {inbox.length === 0 ? (
                <EmptyState title="Semua beres" description="Tidak ada tugas yang menunggu." />
              ) : (
                <div>
                  {inbox.slice(0, 8).map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-3 border-b border-[#f0f0ee] py-2.5 last:border-0"
                    >
                      <div className="min-w-0">
                        <b className="block text-[11px] text-ink">{item.title}</b>
                        <p className="mt-0.5 text-[10px] text-muted">{item.description}</p>
                      </div>
                      {item.action}
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>

            <SectionCard title="10 produk terlaris" description="Berdasarkan jumlah item terjual">
              {topProductsQuery.isLoading ? (
                <LoadingState label="Memuat produk terlaris..." />
              ) : topProductsQuery.isError ? (
                <p className="py-3 text-[10px] text-muted">
                  Produk terlaris belum dapat dimuat.
                </p>
              ) : (topProductsQuery.data ?? []).length === 0 ? (
                <EmptyState title="Belum ada penjualan" description="Produk terlaris muncul setelah ada transaksi." />
              ) : (
                <div className="space-y-2.5">
                  {(topProductsQuery.data ?? []).map((product, index) => {
                    const max = topProductsQuery.data?.[0]?.quantity ?? 1;
                    return (
                      <div key={product.name} className="flex items-center gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-soft text-[9px] font-bold text-muted">
                          {index + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <b className="truncate text-[11px] text-ink">{product.name}</b>
                            <span className="shrink-0 text-[9px] text-muted">
                              {product.quantity} terjual
                            </span>
                          </div>
                          <div className="mt-1 h-1 overflow-hidden rounded-full bg-soft">
                            <div
                              className="h-full rounded-full bg-action"
                              style={{ width: `${Math.max(6, Math.round((product.quantity / max) * 100))}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </SectionCard>
          </div>
        </div>
      )}

      {variant === 'PAPAN' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-[11px]">
            <span className="flex-1">
              <b>{formatIDR(data.kpis.revenueToday)}</b> hari ini · {data.kpis.paidCount} transaksi
              · {data.kpis.activeOrders} pesanan aktif
            </span>
            {data.serviceRequests.length > 0 && (
              <Link href="/app/tables">
                <Badge tone="low">{data.serviceRequests.length} permintaan meja</Badge>
              </Link>
            )}
            {data.lowIngredients.length > 0 && (
              <Link href="/app/inventory">
                <Badge tone="low">{data.lowIngredients.length} bahan stok rendah</Badge>
              </Link>
            )}
          </div>

          <div className="grid gap-3 lg:grid-cols-3">
            <BoardColumn title="Menunggu konfirmasi" count={pending.length}>
              {pending.map((order) => (
                <BoardCard key={order.id} order={order} onOpen={setSelectedOrder}>
                  <Button
                    size="sm"
                    variant="dark"
                    onClick={() => confirmMutation.mutate(order)}
                    disabled={confirmMutation.isPending}
                  >
                    Konfirmasi
                  </Button>
                </BoardCard>
              ))}
            </BoardColumn>
            <BoardColumn title="Diproses" count={processing.length}>
              {processing.map((order) => (
                <BoardCard key={order.id} order={order} onOpen={setSelectedOrder}>
                  <Button
                    size="sm"
                    variant="dark"
                    onClick={() =>
                      advanceMutation.mutate({
                        orderNo: order.orderNo,
                        target: order.status === 'CONFIRMED' ? 'PREPARING' : 'READY',
                      })
                    }
                    disabled={advanceMutation.isPending}
                  >
                    {order.status === 'CONFIRMED' ? 'Mulai proses' : 'Tandai siap'}
                  </Button>
                </BoardCard>
              ))}
            </BoardColumn>
            <BoardColumn title="Siap diantar" count={ready.length}>
              {ready.map((order) => (
                <BoardCard key={order.id} order={order} onOpen={setSelectedOrder}>
                  <Button
                    size="sm"
                    variant="dark"
                    onClick={() =>
                      advanceMutation.mutate({
                        orderNo: order.orderNo,
                        target: 'COMPLETED',
                      })
                    }
                    disabled={advanceMutation.isPending}
                  >
                    Selesaikan
                  </Button>
                </BoardCard>
              ))}
            </BoardColumn>
          </div>
        </div>
      )}

      {variant === 'TAB' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-line px-3 py-2.5 text-[11px]">
            <b>{formatIDR(data.kpis.revenueToday)}</b> hari ini · {data.kpis.paidCount} transaksi ·{' '}
            {data.kpis.activeOrders} pesanan aktif
          </div>
          <Tabs<HomeTab>
            variant="underline"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'pesanan', label: 'Pesanan', count: tabCounts.pesanan },
              ...(qrEnabled ? [{ value: 'meja' as const, label: 'Meja', count: tabCounts.meja }] : []),
              ...(inventoryEnabled ? [{ value: 'stok' as const, label: 'Stok', count: tabCounts.stok }] : []),
              { value: 'produk', label: 'Produk', count: tabCounts.produk },
            ]}
          />

          {tab === 'pesanan' && (
            <div>
              {pending.length > 0 && (
                <div className="mb-2">
                  <Button
                    size="sm"
                    variant="dark"
                    onClick={() => pending.forEach((order) => confirmMutation.mutate(order))}
                    disabled={confirmMutation.isPending}
                  >
                    Konfirmasi semua ({pending.length})
                  </Button>
                </div>
              )}
              {active.length === 0 ? (
                <EmptyState
                  title="Tidak ada pesanan aktif"
                  description="Pesanan baru muncul di sini."
                />
              ) : (
                data.activeOrders.map((order) => (
                  <div
                    key={order.id}
                    className="flex items-center justify-between gap-3 border-b border-[#f0f0ee] py-2.5 last:border-0"
                  >
                    <div>
                      <b className="text-[11px]">{order.orderNo}</b> · {order.channelLabel}
                      {order.tableName ? ` · ${order.tableName}` : ''}
                      <div className="mt-0.5 text-[10px] text-muted">{order.itemSummary}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={orderStatusTone(order.status)}>{order.statusLabel}</Badge>
                      <Button size="sm" onClick={() => setSelectedOrder(order.orderNo)}>
                        Buka
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'meja' && !qrEnabled && <FeatureNotice feature="qr" />}
          {tab === 'meja' && qrEnabled &&
            (tablesQuery.isLoading ? (
              <LoadingState label="Memuat meja..." />
            ) : (
              <div>
                {(tablesQuery.data ?? [])
                  .filter((table) => table.isActive)
                  .map((table) => (
                    <div
                      key={table.id}
                      className="flex items-center justify-between gap-3 border-b border-[#f0f0ee] py-2.5 last:border-0"
                    >
                      <div>
                        <b className="text-[11px]">{table.name}</b>
                        <div className="text-[10px] text-muted">
                          {table.areaLabel} · {table.orderCount} pesanan
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={tableStatusTone(table.status.code)}>
                          {table.status.label}
                        </Badge>
                        {table.requests.length > 0 && (
                          <Link href="/app/tables">
                            <Button size="sm" variant="dark">
                              Layani
                            </Button>
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            ))}

          {tab === 'stok' &&
            (data.lowIngredients.length === 0 ? (
              <EmptyState title="Stok aman" description="Semua bahan di atas batas minimum." />
            ) : (
              data.lowIngredients.map((ingredient) => (
                <div
                  key={ingredient.id}
                  className="flex items-center justify-between gap-3 border-b border-[#f0f0ee] py-2.5 last:border-0"
                >
                  <div>
                    <b className="text-[11px]">{ingredient.name}</b>
                    <div className="text-[10px] text-muted">
                      Tersedia {ingredient.available} {ingredient.baseUnit} · minimum{' '}
                      {ingredient.minStock} {ingredient.baseUnit}
                    </div>
                  </div>
                  <Link href="/app/inventory">
                    <Button size="sm" variant="dark">
                      Restock
                    </Button>
                  </Link>
                </div>
              ))
            ))}

          {tab === 'produk' &&
            (data.badProducts.length === 0 ? (
              <EmptyState
                title="Semua produk siap"
                description="Tidak ada produk habis atau belum lengkap."
              />
            ) : (
              data.badProducts.map((product) => (
                <div
                  key={product.id}
                  className="flex items-center justify-between gap-3 border-b border-[#f0f0ee] py-2.5 last:border-0"
                >
                  <div>
                    <b className="text-[11px]">{product.name}</b>
                    <div className="text-[10px] text-muted">{product.reason}</div>
                  </div>
                  <Link href="/app/products">
                    <Button size="sm">Perbaiki</Button>
                  </Link>
                </div>
              ))
            ))}
        </div>
      )}

      {variant === 'KLASIK' && (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="Omzet hari ini" value={formatIDR(data.kpis.revenueToday)} />
            <KpiCard label="Transaksi lunas" value={data.kpis.paidCount} />
            <KpiCard label="Pesanan aktif" value={data.kpis.activeOrders} />
            <KpiCard label="Produk tidak siap" value={data.kpis.badProducts} />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <SectionCard title={`Pesanan aktif (${active.length})`}>
              {active.length === 0 ? (
                <EmptyState title="Belum ada pesanan aktif" />
              ) : (
                active.map((order) => (
                  <div
                    key={order.id}
                    className="flex items-center justify-between gap-3 border-b border-[#f0f0ee] py-2.5 last:border-0"
                  >
                    <div>
                      <b className="text-[11px]">{order.orderNo}</b> · {order.channelLabel}
                      <div className="text-[10px] text-muted">{order.itemSummary}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={orderStatusTone(order.status)}>{order.statusLabel}</Badge>
                      <Button size="sm" onClick={() => setSelectedOrder(order.orderNo)}>
                        Buka
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </SectionCard>

            <div className="space-y-3">
              <SectionCard title="Tindakan cepat">
                <div className="flex flex-wrap gap-2">
                  <Link href="/app/pos">
                    <Button variant="dark" size="sm">
                      Mulai transaksi
                    </Button>
                  </Link>
                  {inventoryEnabled && (
                    <Link href="/app/inventory">
                      <Button size="sm">Tambah stok</Button>
                    </Link>
                  )}
                  <Link href="/app/products">
                    <Button size="sm">Buat produk</Button>
                  </Link>
                  <Link href="/app/orders">
                    <Button size="sm">Cek pesanan</Button>
                  </Link>
                </div>
                <div className="mt-3 border-t border-line pt-2 text-[10px] text-muted">
                  Simulasi sinkronisasi kanal:
                </div>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    onClick={() => simulateMutation.mutate('qr')}
                    disabled={simulateMutation.isPending}
                  >
                    Pesanan QR masuk
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => simulateMutation.mutate('race')}
                    disabled={simulateMutation.isPending}
                  >
                    2 pesanan bersamaan
                  </Button>
                </div>
              </SectionCard>

              {!inventoryEnabled ? (
                <SectionCard title={`Produk belum punya HPP (${data.badProducts.length})`}>
                  {data.badProducts.length === 0 ? (
                    <EmptyState title="Semua produk sudah punya HPP" />
                  ) : (
                    data.badProducts.map((product) => (
                      <div
                        key={product.id}
                        className="flex items-center justify-between gap-3 border-b border-[#f0f0ee] py-2 last:border-0"
                      >
                        <b className="text-[11px]">{product.name}</b>
                        <Link href="/app/products">
                          <Button size="sm">Isi HPP</Button>
                        </Link>
                      </div>
                    ))
                  )}
                </SectionCard>
              ) : (
              <SectionCard title={`Bahan stok rendah (${data.lowIngredients.length})`}>
                {data.lowIngredients.length === 0 ? (
                  <EmptyState title="Semua bahan di atas batas minimum" />
                ) : (
                  data.lowIngredients.map((ingredient) => (
                    <div
                      key={ingredient.id}
                      className="flex items-center justify-between gap-3 border-b border-[#f0f0ee] py-2 last:border-0"
                    >
                      <div>
                        <b className="text-[11px]">{ingredient.name}</b>
                        <div className="text-[10px] text-muted">
                          Tersedia {ingredient.available} {ingredient.baseUnit}
                        </div>
                      </div>
                      <Badge tone="low">{ingredient.statusLabel}</Badge>
                    </div>
                  ))
                )}
              </SectionCard>
              )}
            </div>
          </div>
        </div>
      )}

      <OrderDetailModal
        orderNo={selectedOrder}
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        onChanged={() => void dashboardQuery.refetch()}
      />
    </div>
  );
}

function BoardColumn({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <Card className="min-h-[200px] bg-soft p-2.5">
      <div className="mb-2 flex items-center justify-between">
        <b className="text-[11px]">{title}</b>
        <Badge tone="muted">{count}</Badge>
      </div>
      <div className="space-y-2">{count === 0 ? <EmptyState title="Kosong" /> : children}</div>
    </Card>
  );
}

function BoardCard({
  order,
  onOpen,
  children,
}: {
  order: {
    orderNo: string;
    channelLabel: string;
    tableName: string | null;
    customerName: string | null;
    itemSummary?: string;
    items?: Array<{ quantity: number; name: string }>;
    createdAt: string;
  };
  onOpen: (orderNo: string) => void;
  children: ReactNode;
}) {
  return (
    <Card className="p-2.5">
      <div className="flex items-start justify-between gap-2">
        <b className="text-[11px]">{order.orderNo}</b>
        <small className="text-[9px] text-faint">{formatDateTime(new Date().toISOString())}</small>
      </div>
      <div className="mt-0.5 text-[9px] text-muted">
        {order.channelLabel}
        {order.tableName ? ` · ${order.tableName}` : ''}
        {order.customerName ? ` · ${order.customerName}` : ''}
      </div>
      <div className="my-2 text-[10px] text-ink">
        {order.itemSummary ??
          order.items?.map((item) => `${item.quantity}× ${item.name}`).join(', ') ??
          ''}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {children}
        <Button size="sm" onClick={() => onOpen(order.orderNo)}>
          Detail
        </Button>
      </div>
    </Card>
  );
}

function compactRevenue(value: number): string {
  if (value >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toFixed(1).replace('.0', '')}M`;
  }
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace('.0', '')}jt`;
  }
  if (value >= 1_000) {
    return `${Math.round(value / 1_000)}rb`;
  }
  return value > 0 ? String(value) : '';
}

function RevenueBars({
  points,
  dense = false,
}: {
  points: RevenueSeries['daily'];
  dense?: boolean;
}) {
  const max = Math.max(1, ...points.map((point) => point.revenue));

  return (
    <div className="no-scrollbar mt-4 flex h-[138px] w-full min-w-0 items-end gap-1 overflow-x-auto pb-0.5">
      {points.map((point, index) => {
        const isLast = index === points.length - 1;
        const height = Math.max(point.revenue > 0 ? 4 : 2, Math.round((point.revenue / max) * 100));

        return (
          <div
            key={point.key}
            className="group flex h-full flex-1 flex-col items-center justify-end gap-1"
            style={{ minWidth: dense ? 20 : 30 }}
            title={`${point.label}: ${formatIDR(point.revenue)} dari ${point.orderCount} pesanan`}
          >
            <span
              className={cn(
                'truncate text-[7px] font-semibold leading-none text-muted group-hover:text-ink',
                isLast && 'text-ink',
              )}
            >
              {compactRevenue(point.revenue)}
            </span>
            <div
              className={cn(
                'w-full rounded-t-[3px] transition',
                isLast ? 'bg-action' : 'bg-[#d6ddd6] group-hover:bg-[#a8b5a8]',
              )}
              style={{ height: `${height}px` }}
            />
            <span
              className={cn(
                'whitespace-nowrap text-[8px] leading-none text-muted',
                dense && index % 2 !== 0 && !isLast && 'hidden sm:inline',
                isLast && 'font-bold text-ink',
              )}
            >
              {point.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function RevenueOverview() {
  const revenueQuery = useQuery({
    queryKey: ['dashboard', 'revenue'],
    queryFn: () => apiFetch<RevenueSeries>('/dashboard/revenue'),
    refetchInterval: 60_000,
  });

  if (revenueQuery.isLoading) {
    return (
      <Card className="mb-3 p-4">
        <LoadingState label="Memuat grafik omset..." />
      </Card>
    );
  }

  if (revenueQuery.isError || !revenueQuery.data) {
    return (
      <Card className="mb-3 p-4 text-[11px] text-muted">
        Grafik omset belum dapat dimuat. Data lain tetap dapat digunakan.
      </Card>
    );
  }

  const revenue = revenueQuery.data;

  return (
    <div className="mb-3 grid min-w-0 gap-3 xl:grid-cols-2">
      <Card className="min-w-0 overflow-hidden p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <b className="text-[12px] text-ink">Omset harian</b>
            <p className="mt-0.5 text-[10px] text-muted">14 hari terakhir · pesanan lunas</p>
          </div>
          <div className="shrink-0 text-right">
            <span className="block text-[9px] text-muted">Hari ini</span>
            <b className="text-[14px] text-ink">{formatIDR(revenue.totalToday)}</b>
            <span className="block text-[9px] text-muted">{revenue.paidToday} pesanan</span>
          </div>
        </div>
        <RevenueBars points={revenue.daily} dense />
      </Card>

      <Card className="min-w-0 overflow-hidden p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <b className="text-[12px] text-ink">Omset bulanan</b>
            <p className="mt-0.5 text-[10px] text-muted">6 bulan terakhir · pesanan lunas</p>
          </div>
          <div className="shrink-0 text-right">
            <span className="block text-[9px] text-muted">Bulan ini</span>
            <b className="text-[14px] text-ink">{formatIDR(revenue.totalMonth)}</b>
          </div>
        </div>
        <RevenueBars points={revenue.monthly} />
      </Card>
    </div>
  );
}
