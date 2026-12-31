'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ProductChannel } from '@pos/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  SectionCard,
  Switch,
  useToast,
} from '@pos/ui';
import Link from 'next/link';

import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { apiFetchAll } from '@/lib/api-all';
import { channelStatusTone } from '@/lib/format';
import type { ChannelSyncDto, ProductDto, StoreDto } from '@/lib/types';

export default function WebsitePage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const storeQuery = useQuery({
    queryKey: ['store'],
    queryFn: () => apiFetch<StoreDto>('/store'),
    staleTime: 20_000,
  });

  const syncQuery = useQuery({
    queryKey: ['channels'],
    queryFn: () => apiFetch<ChannelSyncDto[]>('/channels/sync'),
  });

  const productsQuery = useQuery({
    queryKey: ['products', 'website'],
    queryFn: () => apiFetchAll<ProductDto>('/products?limit=100&includeInactive=false'),
  });

  const settingsMutation = useMutation({
    mutationFn: async (payload: Partial<StoreDto['settings']>) =>
      apiFetch<StoreDto['settings']>('/store/settings', {
        method: 'PATCH',
        body: payload,
      }),
    onSuccess: () => {
      toast('Pengaturan kanal disimpan.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['store'] });
      void queryClient.invalidateQueries({ queryKey: ['public-store'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const syncMutation = useMutation({
    mutationFn: async (payload: { channel: ProductChannel; status?: 'OK' | 'FAIL' }) => {
      if (payload.status) {
        return apiFetch<ChannelSyncDto>(`/channels/${payload.channel}/status`, {
          method: 'POST',
          body: { status: payload.status },
        });
      }

      return apiFetch<ChannelSyncDto>(`/channels/${payload.channel}/resync`, {
        method: 'POST',
      });
    },
    onSuccess: () => {
      toast('Status sinkronisasi diperbarui.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['channels'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const store = storeQuery.data;
  const syncs = syncQuery.data ?? [];
  const products = productsQuery.data ?? [];
  const webProducts = products.filter((product) => product.publishedChannels.WEB);

  if (storeQuery.isLoading || syncQuery.isLoading || productsQuery.isLoading) {
    return <LoadingState label="Memuat website..." />;
  }

  const error = storeQuery.error ?? syncQuery.error ?? productsQuery.error;
  if (error) {
    return (
      <ErrorState
        description={getApiErrorMessage(error)}
        action={
          <Button
            size="sm"
            onClick={() => {
              void storeQuery.refetch();
              void syncQuery.refetch();
              void productsQuery.refetch();
            }}
          >
            Coba lagi
          </Button>
        }
      />
    );
  }

  if (!store) {
    return <EmptyState title="Pengaturan toko tidak tersedia" />;
  }

  return (
    <div>
      <PageHeader
        title="Website"
        description="Kanal pemesanan, sinkronisasi katalog, dan produk publik."
        actions={
          <Link href="/order" target="_blank">
            <Button size="sm" variant="dark">
              Buka website pemesanan
            </Button>
          </Link>
        }
      />

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="space-y-3">
          <SectionCard title="Kanal pemesanan">
            <Switch
              checked={store.settings.qrEnabled}
              label="QR meja"
              onChange={(event) => settingsMutation.mutate({ qrEnabled: event.target.checked })}
            />
            <div className="mt-2">
              <Switch
                checked={store.settings.webEnabled}
                label="Website pemesanan"
                onChange={(event) => settingsMutation.mutate({ webEnabled: event.target.checked })}
              />
            </div>
            <div className="mt-2">
              <Switch
                checked={store.settings.hoursEnabled}
                label="Batasi pesanan sesuai jam operasional"
                onChange={(event) =>
                  settingsMutation.mutate({ hoursEnabled: event.target.checked })
                }
              />
            </div>
          </SectionCard>

          <SectionCard title="Pratinjau pelanggan">
            <div className="flex flex-wrap gap-2">
              <Link href="/order" target="_blank">
                <Button variant="dark" size="sm">
                  Buka website pemesanan
                </Button>
              </Link>
              <Link href="/app/tables">
                <Button size="sm">Pratinjau dari QR meja</Button>
              </Link>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-muted">
              Pelanggan hanya melihat produk yang dipublikasikan, nama, harga, dan ketersediaan.
              HPP, margin, dan stok bahan tidak ditampilkan.
            </p>
          </SectionCard>
        </div>

        <div className="space-y-3">
          <SectionCard title="Status sinkronisasi katalog">
            {syncs.map((sync) => (
              <div
                key={sync.id}
                className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-0"
              >
                <div>
                  <b className="text-[11px]">{sync.channelLabel}</b>
                  <p className="text-[10px] text-muted">
                    {sync.status === 'OK'
                      ? 'Katalog tersinkron'
                      : 'Sinkronisasi gagal. Menu mungkin belum terbaru.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={channelStatusTone(sync.status)}>{sync.statusLabel}</Badge>
                  <Button
                    size="sm"
                    onClick={() =>
                      syncMutation.mutate({
                        channel: sync.channel,
                        status: sync.status === 'OK' ? 'FAIL' : undefined,
                      })
                    }
                    disabled={syncMutation.isPending}
                  >
                    {sync.status === 'OK' ? 'Simulasikan gagal' : 'Coba ulang'}
                  </Button>
                </div>
              </div>
            ))}
          </SectionCard>

          <SectionCard
            title={`Produk di website (${webProducts.length} produk)`}
            action={
              <Link href="/app/products">
                <Button size="sm">Kelola produk</Button>
              </Link>
            }
          >
            {webProducts.length === 0 ? (
              <EmptyState title="Belum ada produk publik" />
            ) : (
              webProducts.map((product) => (
                <div
                  key={product.id}
                  className="flex items-center justify-between gap-3 border-b border-line py-2 last:border-0"
                >
                  <span className="text-[11px]">{product.name}</span>
                  <Badge
                    tone={
                      product.stockStatus === 'OUT'
                        ? 'out'
                        : product.stockStatus === 'LOW'
                          ? 'low'
                          : 'ok'
                    }
                  >
                    {product.stockStatus === 'OUT'
                      ? 'Habis'
                      : product.stockStatus === 'LOW'
                        ? 'Menipis'
                        : 'Tersedia'}
                  </Badge>
                </div>
              ))
            )}
          </SectionCard>

          <Card className="p-3.5 text-[10px] leading-relaxed text-muted">
            Sinkronisasi katalog mensimulasikan status kanal. Produk yang tidak dipublikasikan tetap
            tersedia di kanal lain sesuai pengaturan masing-masing.
          </Card>
        </div>
      </div>
    </div>
  );
}
