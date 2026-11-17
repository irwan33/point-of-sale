'use client';

import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Card, Spinner } from '@pos/ui';
import Link from 'next/link';

import { apiFetch } from '@/lib/api';
import { initials } from '@/lib/format';
import type { PublicStoreResponse } from '@/lib/types';

export default function LandingPage() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['public-store'],
    queryFn: () => apiFetch<PublicStoreResponse>('/public/store'),
    staleTime: 30_000,
  });

  const store = data?.store;
  const brandName = store?.name ?? 'Kopi Sore';
  const tagline = store?.tagline ?? 'Kopi dan pastry harian';
  const isOpen = store?.operatingStatus.isOpen ?? false;

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4 sm:p-8">
      <div className="w-full max-w-md rounded-[22px] border border-[#ececea] bg-surface p-6 shadow-sm sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center overflow-hidden rounded-full bg-action text-[16px] font-bold text-white">
            {store?.logoUrl ? (
              <img src={store.logoUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              initials(brandName)
            )}
          </div>
          <h1 className="text-[22px] font-bold tracking-tight text-ink">{brandName}</h1>
          <p className="mt-1 text-[11px] text-muted">{tagline}</p>
          <div className="mt-3 flex items-center gap-2">
            {isLoading ? (
              <Spinner />
            ) : (
              <Badge tone={isError ? 'muted' : isOpen ? 'ok' : 'out'}>
                {isError ? 'Status tidak diketahui' : isOpen ? 'Toko buka' : 'Toko tutup'}
              </Badge>
            )}
            {store?.operatingStatus.todayCloseTime && isOpen && (
              <span className="text-[10px] text-muted">
                Tutup {store.operatingStatus.todayCloseTime}
              </span>
            )}
          </div>
        </div>

        <div className="grid gap-2.5">
          <Link href="/order">
            <Card className="group flex items-center justify-between gap-3 p-4 transition hover:border-action">
              <div>
                <b className="text-[14px] text-ink">Saya pelanggan</b>
                <p className="mt-1 text-[11px] leading-relaxed text-muted">
                  Pesan online atau buka menu meja lewat QR.
                </p>
              </div>
              <span className="text-[20px] text-muted transition group-hover:translate-x-0.5 group-hover:text-ink">
                →
              </span>
            </Card>
          </Link>

          <Link href="/login">
            <Card className="group flex items-center justify-between gap-3 p-4 transition hover:border-action">
              <div>
                <b className="text-[14px] text-ink">Saya staf</b>
                <p className="mt-1 text-[11px] leading-relaxed text-muted">
                  Masuk ke kasir, dapur, inventory, dan pengaturan toko.
                </p>
              </div>
              <span className="text-[20px] text-muted transition group-hover:translate-x-0.5 group-hover:text-ink">
                →
              </span>
            </Card>
          </Link>
        </div>

        <p className="mt-5 text-center text-[10px] leading-relaxed text-faint">
          Pesanan pelanggan langsung terlihat oleh staf setelah dikirim.
        </p>

        {isError && (
          <div className="mt-4 rounded-lg border border-[#f0d6d6] bg-[#fbf3f3] p-3 text-center text-[10px] text-out">
            Server belum dapat dihubungi. Pastikan API sudah berjalan di port 4000.
          </div>
        )}

        <div className="mt-4 flex justify-center">
          <Link href="/order">
            <Button variant="ghost" size="sm">
              Lihat menu tanpa meja
            </Button>
          </Link>
        </div>
      </div>
    </main>
  );
}
