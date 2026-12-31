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
import { apiFetchAll } from '@/lib/api-all';
import { hasFeature, useEntitlements } from '@/lib/entitlements';
import { formatDateTime, greeting, orderStatusTone, tableStatusTone } from '@/lib/format';
import type { DashboardData, OrderDto, RevenueSeries, TableDto } from '@/lib/types';

type HomeTab = 'pesanan' | 'meja' | 'stok' | 'produk';
type InboxKind = 'order' | 'request' | 'product' | 'stock';

const PILL =
  'whitespace-nowrap rounded-full bg-[#e4dffb] px-3.5 py-1.5 text-[12px] font-semibold text-[#4a3fa8] transition hover:bg-[#d6cff9] disabled:opacity-60';
const DARK_PILL =
  'whitespace-nowrap rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift px-3.5 py-1.5 text-[12px] font-semibold text-white transition hover:bg-hover disabled:opacity-60';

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
    queryFn: () => apiFetchAll<TableDto>('/tables?limit=100'),
    enabled: variant === 'TAB' && qrEnabled,
  });

  // shortcut: tanggal hari ini dari zona waktu peramban, bukan zona toko; cukup selama kasir di zona yang sama.
  const todayKey = new Date().toLocaleDateString('en-CA');
  const topProductsQuery = useQuery({
    queryKey: ['reports', 'top-products', 'home', todayKey],
    queryFn: () =>
      apiFetch<Array<{ name: string; quantity: number; revenue: number; imageUrl: string }>>(
        `/reports/top-products?limit=5&from=${todayKey}&to=${todayKey}`,
      ),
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
      kind: InboxKind;
      title: string;
      description: string;
      action?: ReactNode;
    }> = [];

    for (const ingredient of data.lowIngredients) {
      items.push({
        key: `ingredient-${ingredient.id}`,
        kind: 'stock',
        title: `Stok ${ingredient.name} menipis`,
        description: `Tersisa ${ingredient.available} ${ingredient.baseUnit} · Batas aman ${ingredient.minStock} ${ingredient.baseUnit}`,
        action: (
          <Link href="/app/inventory" className={PILL}>
            Isi Stok
          </Link>
        ),
      });
    }

    // Produk bermasalah digabung satu baris agar daftar tetap ringkas.
    if (data.badProducts.length > 0) {
      const names = data.badProducts.map((product) => product.name);
      items.push({
        key: 'products',
        kind: 'product',
        title: `${names.length} produk ${inventoryEnabled ? 'tidak siap' : 'belum punya HPP'}`,
        description: names.length > 3 ? `${names.slice(0, 3).join(', ')}, +${names.length - 3} lagi` : names.join(', '),
        action: (
          <Link href="/app/products" className={PILL}>
            {inventoryEnabled ? 'Perbaiki' : 'Atur HPP'}
          </Link>
        ),
      });
    }

    if (data.pendingOrders.length > 0) {
      const first = data.pendingOrders[0]!;
      const sameChannel = data.pendingOrders.every((order) => order.channel === first.channel);
      items.push({
        key: 'orders',
        kind: 'order',
        title: `${data.pendingOrders.length} pesanan ${sameChannel ? `${first.channelLabel} ` : ''}menunggu`,
        description: [`#${first.orderNo}`, first.tableName, first.customerName].filter(Boolean).join(' · '),
        action: (
          <Link href="/app/orders" className={DARK_PILL}>
            Cek Pesanan
          </Link>
        ),
      });
    }

    for (const request of data.serviceRequests) {
      items.push({
        key: `request-${request.id}`,
        kind: 'request',
        title: request.tableName,
        description: `${request.typeLabel} · ${formatDateTime(request.createdAt)}`,
        action: (
          <button
            type="button"
            className={PILL}
            onClick={() => serveMutation.mutate(request.id)}
            disabled={serveMutation.isPending}
          >
            Selesai dilayani
          </button>
        ),
      });
    }

    return items;
  }, [data, inventoryEnabled, serveMutation]);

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
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[26px] font-bold tracking-tight text-ink">
            {greeting()}, {staff?.name ?? 'Pemilik'}
          </h2>
          <p className="mt-0.5 text-[13px] text-muted">
            {data.kpis.activeOrders} pesanan aktif · {data.kpis.paidCount} transaksi lunas hari ini
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/app/orders"
            className="flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-[13px] font-semibold text-[#4a3fa8] shadow-soft transition hover:border-[#cfc7f2]"
          >
            <LineIcon path="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" className="h-4 w-4" />
            Lihat Pesanan
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-soft px-1.5 text-[11px]">
              {data.kpis.activeOrders}
            </span>
          </Link>
          <Link
            href="/app/pos"
            className="flex items-center gap-2 rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-hover"
          >
            <LineIcon path="M4 10h16v10H4zM7 10V5h10v5M8 14h2M14 14h2M8 17h8" className="h-4 w-4" />
            Mulai Transaksi
          </Link>
        </div>
      </div>

      {staff?.role === 'OWNER' && <OnboardingCard />}
      <RevenueOverview kpis={data.kpis} inventoryEnabled={inventoryEnabled} />

      {variant === 'FOKUS' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="min-w-0 rounded-[22px] border border-line bg-surface shadow-soft p-5">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <b className="text-[16px] text-ink">Perlu tindakan</b>
                <p className="mt-0.5 text-[12px] text-muted">
                  {inbox.length ? `${inbox.length} hal yang perlu perhatian hari ini` : 'Semua beres'}
                </p>
              </div>
              {inbox.length > 0 && (
                <span className="rounded-full bg-[#fbe4e4] px-3 py-1 text-[12px] font-semibold text-out">
                  {inbox.length} tugas
                </span>
              )}
            </div>
            {inbox.length === 0 ? (
              <EmptyState title="Semua beres" description="Tidak ada tugas yang menunggu." />
            ) : (
              <div className="space-y-2">
                {inbox.slice(0, 8).map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-3 rounded-xl bg-[#f3f1fb] p-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <InboxIcon kind={item.kind} />
                      <div className="min-w-0">
                        <b className="block text-[14px] text-ink">{item.title}</b>
                        <p className="mt-0.5 truncate text-[12px] text-muted">{item.description}</p>
                      </div>
                    </div>
                    {item.action}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="min-w-0 rounded-[22px] border border-line bg-surface shadow-soft p-5">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <b className="text-[16px] text-ink">Produk terlaris hari ini</b>
                <p className="mt-0.5 text-[12px] text-muted">Berdasarkan jumlah item terjual</p>
              </div>
              <Link href="/app/reports" className={PILL}>
                Lihat Laporan
              </Link>
            </div>
            {topProductsQuery.isLoading ? (
              <LoadingState label="Memuat produk terlaris..." />
            ) : topProductsQuery.isError ? (
              <p className="py-3 text-[12px] text-muted">Produk terlaris belum dapat dimuat.</p>
            ) : (topProductsQuery.data ?? []).length === 0 ? (
              <EmptyState
                title="Belum ada penjualan hari ini"
                description="Produk terlaris muncul setelah ada transaksi."
              />
            ) : (
              <ul className="space-y-3">
                {(topProductsQuery.data ?? []).map((product) => {
                  const max = topProductsQuery.data?.[0]?.quantity ?? 1;
                  return (
                    <li key={product.name} className="flex items-center gap-3">
                      <span className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-soft">
                        {product.imageUrl && (
                          <img src={product.imageUrl} alt="" className="h-full w-full object-cover" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <b className="block truncate text-[14px] font-semibold text-ink">{product.name}</b>
                        <div className="mt-1 h-1.5 max-w-[140px] overflow-hidden rounded-full bg-soft">
                          <div
                            className="h-full rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift"
                            style={{ width: `${Math.max(6, Math.round((product.quantity / max) * 100))}%` }}
                          />
                        </div>
                      </div>
                      <span className="shrink-0 text-right text-[12px] text-muted sm:w-20">
                        {product.quantity} terjual
                      </span>
                      <span className="shrink-0 text-right font-mono text-[13px] font-semibold text-ink sm:w-24">
                        {formatIDR(product.revenue)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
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
                    className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-0"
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
                      className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-0"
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
                  className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-0"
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
                  className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-0"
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
                    className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-0"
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
                        className="flex items-center justify-between gap-3 border-b border-line py-2 last:border-0"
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
                      className="flex items-center justify-between gap-3 border-b border-line py-2 last:border-0"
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

      {staff?.role === 'OWNER' && multiEnabled && <BusinessesOverview />}

      <div className="flex flex-wrap items-center gap-2 pt-2 text-[12px] text-muted">
        <span>Tampilan beranda</span>
          <div
            className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-full bg-surface p-1"
            aria-label="Tampilan beranda"
          >
            {HOME_VIEWS.map((view) => (
              <button
                key={view}
                type="button"
                onClick={() => changeVariant(view)}
                aria-pressed={variant === view}
                className={cn(
                  'whitespace-nowrap rounded-full px-3 py-1 text-[12px] font-semibold transition',
                  variant === view ? 'bg-gradient-to-b from-[#8b7ce8] to-action text-white shadow-lift' : 'text-muted hover:text-ink',
                )}
              >
                {HOME_VIEW_LABELS[view]}
              </button>
            ))}
          </div>
      </div>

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

function RevenueBars({ points }: { points: RevenueSeries['daily'] }) {
  const max = Math.max(1, ...points.map((point) => point.revenue));
  const last = points[points.length - 1];
  const labelIndexes =
    points.length <= 7
      ? points.map((_, index) => index)
      : [0, Math.floor((points.length - 1) / 2), points.length - 1];

  return (
    <div className="mt-5 min-w-0">
      <div className="flex h-[150px] items-end gap-1.5">
        {points.map((point, index) => {
          const isLast = index === points.length - 1;
          const height = Math.max(point.revenue > 0 ? 6 : 3, Math.round((point.revenue / max) * 100));
          return (
            <div
              key={point.key}
              className="group flex h-full min-w-0 flex-1 items-end"
              title={`${point.label}: ${formatIDR(point.revenue)} dari ${point.orderCount} pesanan`}
            >
              <div
                className={cn(
                  'w-full rounded-t-2xl transition',
                  isLast ? 'bg-gradient-to-b from-[#8b7ce8] to-[#5a49c2]' : 'bg-[#d5cffa] group-hover:bg-[#c4bcf6]',
                )}
                style={{ height: `${height}%` }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex justify-between gap-2 text-[11px] text-muted">
        {labelIndexes.map((index) => {
          const point = points[index];
          if (!point) return null;
          return (
            <span key={point.key} className={cn(point === last && 'font-bold text-ink')}>
              {point.label}
              {point === last && ` · ${formatIDR(point.revenue)}`}
            </span>
          );
        })}
      </div>
    </div>
  );
}

// Garis halus untuk omset bulanan: kurva kubik antar titik, area abu-abu, titik terakhir hitam.
function RevenueLine({ points }: { points: RevenueSeries['monthly'] }) {
  const width = 600;
  const height = 170;
  const padX = 50;
  const top = 20;
  const bottom = 150;
  const max = Math.max(1, ...points.map((point) => point.revenue));
  const step = points.length > 1 ? (width - padX * 2) / (points.length - 1) : 0;
  const coords = points.map((point, index) => ({
    x: padX + index * step,
    y: bottom - (point.revenue / max) * (bottom - top),
  }));
  const line = coords
    .map((point, index) => {
      if (index === 0) return `M${point.x},${point.y}`;
      const previous = coords[index - 1]!;
      const mid = (previous.x + point.x) / 2;
      return `C${mid},${previous.y} ${mid},${point.y} ${point.x},${point.y}`;
    })
    .join(' ');
  const first = coords[0];
  const end = coords[coords.length - 1];

  return (
    <div className="mt-4 min-w-0">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" aria-hidden="true">
        <defs>
          <linearGradient id="omset-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#c9c1f7" stopOpacity="0.6" />
            <stop offset="1" stopColor="#c9c1f7" stopOpacity="0.05" />
          </linearGradient>
        </defs>
        {[60, 105].map((y) => (
          <line key={y} x1="0" x2={width} y1={y} y2={y} stroke="#e6e2f4" strokeDasharray="5 5" />
        ))}
        <line x1="0" x2={width} y1={bottom} y2={bottom} stroke="#e6e2f4" />
        {first && end && (
          <path d={`${line} L${end.x},${bottom} L${first.x},${bottom} Z`} fill="url(#omset-area)" />
        )}
        <path d={line} fill="none" stroke="#5a49c2" strokeWidth="3" strokeLinecap="round" />
        {coords.map((point, index) => (
          <circle
            key={points[index]!.key}
            cx={point.x}
            cy={point.y}
            r="5.5"
            fill={index === coords.length - 1 ? '#5a49c2' : '#fff'}
            stroke="#5a49c2"
            strokeWidth="2.5"
          >
            <title>{`${points[index]!.label}: ${formatIDR(points[index]!.revenue)}`}</title>
          </circle>
        ))}
      </svg>
      <div className="relative mt-1 h-4 text-[11px] text-muted">
        {coords.map((point, index) => (
          <span
            key={points[index]!.key}
            className={cn(
              'absolute -translate-x-1/2 whitespace-nowrap',
              index === coords.length - 1 && 'font-bold text-ink',
            )}
            style={{ left: `${(point.x / width) * 100}%` }}
          >
            {points[index]!.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function RevenueOverview({
  kpis,
  inventoryEnabled,
}: {
  kpis: DashboardData['kpis'];
  inventoryEnabled: boolean;
}) {
  const [range, setRange] = useState<'7H' | '14H'>('14H');
  const revenueQuery = useQuery({
    queryKey: ['dashboard', 'revenue'],
    queryFn: () => apiFetch<RevenueSeries>('/dashboard/revenue'),
    refetchInterval: 60_000,
  });

  const revenue = revenueQuery.data;
  const daily = revenue?.daily ?? [];
  const today = daily[daily.length - 1]?.revenue ?? kpis.revenueToday;
  const yesterday = daily[daily.length - 2]?.revenue ?? 0;
  const change = yesterday > 0 ? Math.round(((today - yesterday) / yesterday) * 100) : null;
  const best = Math.max(today, ...daily.map((point) => point.revenue));
  const bestPercent = best > 0 ? Math.round((today / best) * 100) : 0;
  const average = kpis.paidCount > 0 ? Math.round(kpis.revenueToday / kpis.paidCount) : 0;
  const chartError = (
    <p className="py-6 text-[12px] text-muted">
      Grafik omset belum dapat dimuat. Data lain tetap dapat digunakan.
    </p>
  );

  return (
    <>
      <div className="grid min-w-0 gap-4 md:grid-cols-2 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col rounded-[22px] bg-gradient-to-br from-[#8b7ce8] to-[#4f3fb8] p-5 text-white shadow-lift md:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2.5 text-[14px] font-semibold">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15">
                <LineIcon path="M3 6h18v12H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z" className="h-4 w-4" />
              </span>
              Omzet hari ini
            </span>
            {change !== null && (
              <span
                className={cn(
                  'rounded-full px-3 py-1 text-[12px] font-semibold',
                  change >= 0 ? 'bg-[#dff5e8] text-ink' : 'bg-[#fbe4e4] text-out',
                )}
              >
                {change >= 0 ? '+' : ''}
                {change}% kemarin
              </span>
            )}
          </div>
          <p className="mt-auto pt-6 text-[34px] font-bold leading-none tracking-tight sm:text-[40px]">
            {formatIDR(today)}
          </p>
          <div className="mt-4 flex items-center justify-between text-[11px] text-white/80">
            <span>Tertinggi 14 hari {formatIDR(best)}</span>
            <span className="font-semibold text-white">{bestPercent}%</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full bg-white" style={{ width: `${bestPercent}%` }} />
          </div>
        </div>

        <div className="flex flex-col rounded-[22px] border border-line bg-surface shadow-soft p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ddd7fb] text-action">
              <LineIcon path="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" className="h-5 w-5" />
            </span>
            {average > 0 && <span className="text-[12px] text-muted">Rata-rata {formatIDR(average)}</span>}
          </div>
          <p className="mt-5 text-[12px] text-muted">Transaksi lunas</p>
          <p className="text-[22px] font-bold text-ink">{kpis.paidCount} pesanan</p>
          <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
            {kpis.paymentMethods.length === 0 ? (
              <span className="text-[12px] text-muted">Belum ada pembayaran hari ini</span>
            ) : (
              kpis.paymentMethods.map((item) => (
                <span key={item.method} className="rounded-full bg-soft px-2.5 py-1 text-[11px] font-semibold text-ink">
                  {item.label} · {item.count}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="flex flex-col rounded-[22px] border border-line bg-surface shadow-soft p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#fdf1cf] text-[#9a6b00]">
              <LineIcon path="M5 3h14v18H5zM8 7h8M8 11h2M12 11h2M8 15h2M12 15h2M16 11v4" className="h-5 w-5" />
            </span>
            <Link href="/app/products" className={PILL}>
              {inventoryEnabled ? 'Perbaiki' : 'Atur HPP'} →
            </Link>
          </div>
          <p className="mt-5 text-[12px] text-muted">
            {inventoryEnabled ? 'Produk tidak siap' : 'Produk belum punya HPP'}
          </p>
          <p className="text-[22px] font-bold text-ink">{kpis.badProducts} produk</p>
          <p className="mt-auto pt-3 text-[12px] text-muted">
            {inventoryEnabled ? 'Lengkapi resep dan stok agar siap dijual' : 'Lengkapi modal agar margin akurat'}
          </p>
        </div>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <div className="min-w-0 rounded-[22px] border border-line bg-surface shadow-soft p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <b className="text-[16px] text-ink">Omset harian</b>
              <p className="mt-0.5 text-[12px] text-muted">
                {range === '7H' ? '7' : '14'} hari terakhir · pesanan lunas
              </p>
            </div>
            <div className="flex gap-1 rounded-full bg-soft p-1" aria-label="Rentang grafik">
              {(['7H', '14H'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRange(key)}
                  aria-pressed={range === key}
                  className={cn(
                    'rounded-full px-3 py-1 text-[11px] font-semibold transition',
                    range === key ? 'bg-gradient-to-b from-[#8b7ce8] to-action text-white shadow-lift' : 'text-muted hover:text-ink',
                  )}
                >
                  {key}
                </button>
              ))}
            </div>
          </div>
          {revenueQuery.isLoading ? (
            <LoadingState label="Memuat grafik omset..." />
          ) : revenueQuery.isError || !revenue ? (
            chartError
          ) : (
            <RevenueBars points={range === '7H' ? daily.slice(-7) : daily} />
          )}
        </div>

        <div className="min-w-0 rounded-[22px] border border-line bg-surface shadow-soft p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <b className="text-[16px] text-ink">Omset bulanan</b>
              <p className="mt-0.5 text-[12px] text-muted">6 bulan terakhir · tren pertumbuhan</p>
            </div>
            {revenue && (
              <div className="text-right">
                <span className="block text-[11px] text-muted">Bulan ini</span>
                <b className="font-mono text-[15px] text-ink">{formatIDR(revenue.totalMonth)}</b>
              </div>
            )}
          </div>
          {revenueQuery.isLoading ? (
            <LoadingState label="Memuat grafik omset..." />
          ) : revenueQuery.isError || !revenue ? (
            chartError
          ) : (
            <RevenueLine points={revenue.monthly} />
          )}
        </div>
      </div>
    </>
  );
}

function LineIcon({ path, className }: { path: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}

const INBOX_ICONS: Record<InboxKind, { path: string; tone: string }> = {
  order: { path: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M18 18h2v2M14 20h2', tone: 'text-out' },
  request: { path: 'M12 4a6 6 0 0 0-6 6v4l-2 3h16l-2-3v-4a6 6 0 0 0-6-6zM10 20h4', tone: 'text-low' },
  product: { path: 'M5 3h14v18H5zM8 7h8M8 11h2M12 11h2M8 15h2M12 15h2M16 11v4', tone: 'text-ink' },
  stock: { path: 'M4 7h16v13H4zM3 4h18v3H3zM10 11h4', tone: 'text-[#c2410c]' },
};

function InboxIcon({ kind }: { kind: InboxKind }) {
  const icon = INBOX_ICONS[kind];
  return <LineIcon path={icon.path} className={cn('mt-0.5 h-5 w-5 shrink-0', icon.tone)} />;
}
