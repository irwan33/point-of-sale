'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatIDR } from '@pos/shared';
import { Button, ErrorState, LoadingState, Modal, cn, useToast } from '@pos/ui';
import Link from 'next/link';
import { useState } from 'react';
import { createPortal } from 'react-dom';

import { useAuth } from '@/components/providers/auth-provider';
import { apiFetch, getApiErrorMessage } from '@/lib/api';
import type { DailyClosing, StoreDto } from '@/lib/types';

import { ClosingReceipt } from './closing-receipt';

import { PeriodReports } from './period-reports';
import { ShippingHandoverCard, ShippingReportSection } from './shipping';

type Method = DailyClosing['methods'][number]['method'];

const PILL =
  'inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-surface px-4 py-2 text-[13px] font-semibold text-ink shadow-sm transition hover:bg-accent disabled:opacity-60';
const DARK_PILL =
  'inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-hover disabled:opacity-60';

const GRID = 'grid grid-cols-[minmax(200px,2.4fr)_1fr_0.6fr_1.1fr_1.1fr] items-center gap-3';

const METHOD_ICON: Record<Method, string> = {
  QRIS: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2',
  CASH: 'M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M6 10v4M18 10v4',
  CARD: 'M3 6h18v12H3zM3 10h18M7 15h4',
  COMPLIMENT: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2-4-6-3-5 0M12 7c2-4 6-3 5 0',
};

function Icon({ d, className = 'h-4 w-4' }: { d: string; className?: string }) {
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

const rp = (value: number) => formatIDR(value).replace(/\s/g, ' ');
const longDate = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

export default function ReportsPage() {
  const { staff } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canSave = Boolean(staff?.permissions.includes('manage_cash_counts'));
  // Kasir hanya melihat closing hariannya; laporan periode (HPP, waste, stok) untuk pemilik/manajer.
  const canViewPeriod = Boolean(staff?.permissions.includes('view_reports'));
  const canToggleOutlet = Boolean(staff?.permissions.includes('toggle_outlet'));
  const canHandOverShipping = Boolean(staff?.permissions.includes('record_shipping_handover'));
  const [confirmClose, setConfirmClose] = useState(false);
  const today = new Date().toLocaleDateString('en-CA');
  const [date, setDate] = useState(today);
  const [category, setCategory] = useState('ALL');
  const [opening, setOpening] = useState('');
  const [counted, setCounted] = useState('');
  const [showPeriod, setShowPeriod] = useState(false);
  const [showShipping, setShowShipping] = useState(false);
  const [printedAt, setPrintedAt] = useState<Date | null>(null);
  const storeQuery = useQuery({
    queryKey: ['store'],
    queryFn: () => apiFetch<StoreDto>('/store'),
  });
  const outletClosed = Boolean(storeQuery.data?.settings.outletClosed);

  const outletMutation = useMutation({
    mutationFn: (open: boolean) =>
      apiFetch<StoreDto>('/store/outlet', { method: 'PATCH', body: { open } }),
    onSuccess: (store) => {
      queryClient.setQueryData(['store'], store);
      void queryClient.invalidateQueries({ queryKey: ['public-store'] });
      setConfirmClose(false);
      toast(
        store.settings.outletClosed
          ? 'Outlet ditutup. Pemesanan dihentikan.'
          : 'Outlet dibuka. Pemesanan aktif kembali.',
        'success',
      );
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const closingQuery = useQuery({
    queryKey: ['reports', 'daily-closing', date],
    queryFn: () => apiFetch<DailyClosing>(`/reports/daily-closing?date=${date}`),
  });
  const data = closingQuery.data;
  const cashSales = data?.methods.find((item) => item.method === 'CASH')?.amount ?? 0;
  const expected = (Number(opening) || 0) + cashSales;
  const difference = counted === '' ? null : Number(counted) - expected;

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch('/cash-counts', {
        method: 'POST',
        body: JSON.stringify({
          date,
          source: 'LACI_KASIR',
          countedAmount: Number(counted),
          note: `Closing harian · modal awal ${rp(Number(opening) || 0)} · tunai diharapkan ${rp(expected)}`.slice(
            0,
            300,
          ),
        }),
      }),
    onSuccess: () => {
      toast('Closing harian disimpan ke Pencocokan Kas.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['cash-counts'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  // Satu baris per item per metode bayar, urut item terlaris lalu QRIS/Tunai/Kartu.
  const categories = [...new Set((data?.rows ?? []).map((row) => row.category))];
  const entries = (data?.rows ?? [])
    .filter((row) => category === 'ALL' || row.category === category)
    .flatMap((row) =>
      (data?.methods ?? [])
        .filter((item) => row.cells[item.method].quantity > 0)
        .map((item) => ({
          ...row,
          method: item.method,
          label: item.label,
          ...row.cells[item.method],
        })),
    );
  const totalQty = entries.reduce((sum, entry) => sum + entry.quantity, 0);
  const totalAmount =
    entries.reduce((sum, entry) => sum + entry.amount, 0) +
    (category === 'ALL' ? (data?.adjustment ?? 0) : 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <nav
            className="mb-1 flex items-center gap-2 text-[12px] text-muted"
            aria-label="Breadcrumb"
          >
            <Link href="/app/home" className="inline-flex items-center gap-1 hover:text-ink">
              <Icon d="M19 12H5M11 6l-6 6 6 6" className="h-3.5 w-3.5" /> Beranda
            </Link>
            <span>/</span>
            <span className="font-semibold text-ink">Closing Harian</span>
          </nav>
          <h1 className="text-2xl font-bold text-ink sm:text-[28px]">Closing Harian Penjualan</h1>
          <p className="mt-1 text-[13px] text-muted">
            Rekap penjualan per item berdasarkan metode{' '}
            {data?.methods.map((item) => item.label).join(', ') ?? 'pembayaran'} · {longDate(date)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <input
            type="date"
            value={date}
            max={today}
            onChange={(event) => event.target.value && setDate(event.target.value)}
            aria-label="Tanggal closing"
            className="rounded-full bg-surface px-3 py-2 text-[13px] text-ink shadow-sm"
          />
          {canToggleOutlet && storeQuery.data && (
            <button
              type="button"
              className={outletClosed ? DARK_PILL : PILL}
              disabled={outletMutation.isPending}
              onClick={() => (outletClosed ? outletMutation.mutate(true) : setConfirmClose(true))}
            >
              <Icon d={outletClosed ? 'M8 11V7a4 4 0 0 1 7.5-2M6 11h12v10H6z' : 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4'} />
              {outletClosed ? 'Buka Outlet' : 'Tutup Outlet'}
            </button>
          )}
          <button type="button" className={PILL} onClick={() => setPrintedAt(new Date())}>
            <Icon d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z" /> Cetak Rekap
          </button>
          {canSave && (
            <button
              type="button"
              className={DARK_PILL}
              disabled={counted === '' || saveMutation.isPending}
              title={counted === '' ? 'Isi hitung tunai aktual dulu' : undefined}
              onClick={() => saveMutation.mutate()}
            >
              <Icon d="M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4" />
              {saveMutation.isPending ? 'Menyimpan...' : 'Simpan Closing Harian'}
            </button>
          )}
        </div>
      </div>

      {outletClosed && (
        <p className="rounded-2xl bg-[#fbe4e4] px-4 py-3 text-[13px] font-semibold text-out">
          Outlet sedang tutup: pemesanan dari kasir, QR meja, dan website dihentikan.
        </p>
      )}

      <Modal
        open={confirmClose}
        onClose={() => setConfirmClose(false)}
        size="sm"
        title="Tutup outlet?"
        description="Semua pemesanan (kasir, QR meja, website) dihentikan sampai outlet dibuka lagi. Pesanan yang sudah ada tetap bisa diproses dan dibayar."
        footer={
          <>
            <Button variant="ghost" className="flex-1" onClick={() => setConfirmClose(false)}>
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              disabled={outletMutation.isPending}
              onClick={() => outletMutation.mutate(false)}
            >
              Tutup Outlet
            </Button>
          </>
        }
      >
        {null}
      </Modal>

      {closingQuery.isLoading && <LoadingState label="Memuat closing harian..." />}
      {closingQuery.error && (
        <ErrorState
          description={getApiErrorMessage(closingQuery.error)}
          action={
            <Button size="sm" onClick={() => void closingQuery.refetch()}>
              Coba lagi
            </Button>
          }
        />
      )}

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-[22px] bg-action p-5 text-white">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-semibold">Total Penjualan</span>
                <span className="rounded-full bg-[#d7f0e3] px-3 py-1 text-[11px] font-semibold text-ink">
                  {data.transactions} transaksi
                </span>
              </div>
              <p className="mt-4 text-[26px] font-bold">{rp(data.totalAmount)}</p>
              <p className="mt-1 text-[12px] text-white/70">
                {data.items} item terjual {date === today ? 'hari ini' : ''}
              </p>
            </div>
            {data.methods.map((item) => (
              <div key={item.method} className="rounded-[22px] bg-surface p-5 shadow-sm">
                <div className="flex items-center justify-between gap-2 text-ink">
                  <span className="inline-flex items-center gap-2 text-[14px] font-semibold">
                    <Icon d={METHOD_ICON[item.method]} /> {item.label}
                  </span>
                  <span className="text-[12px] text-muted">
                    {data.totalAmount ? Math.round((item.amount / data.totalAmount) * 100) : 0}%
                  </span>
                </div>
                <p className="mt-5 text-[22px] font-bold text-ink">{rp(item.amount)}</p>
                <p className="mt-1 text-[12px] text-muted">
                  {item.items} item · {item.transactions} transaksi
                </p>
              </div>
            ))}
          </div>

          <section className="rounded-[24px] bg-surface p-4 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[17px] font-semibold text-ink">Penjualan per Item</h2>
                <p className="text-[12px] text-muted">
                  Daftar item terjual lengkap dengan total kuantitas dan metode pembayaran
                </p>
              </div>
              <div
                className="no-scrollbar flex max-w-full overflow-x-auto rounded-full bg-canvas p-1 print:hidden"
                role="group"
                aria-label="Filter kategori"
              >
                {['ALL', ...categories].map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={category === key}
                    onClick={() => setCategory(key)}
                    className={cn(
                      'whitespace-nowrap rounded-full px-3.5 py-1 text-[12px] font-semibold',
                      category === key ? 'bg-action text-white' : 'text-ink hover:bg-accent',
                    )}
                  >
                    {key === 'ALL' ? 'Semua' : key}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-5 overflow-x-auto">
              <div className="min-w-[680px]">
                <div
                  className={cn(
                    GRID,
                    'border-b border-line pb-3 text-[12px] font-semibold text-muted',
                  )}
                >
                  <span>Menu / Produk</span>
                  <span>Kategori</span>
                  <span className="text-right">Total Qty</span>
                  <span>Pembayaran</span>
                  <span className="text-right">Subtotal</span>
                </div>
                {entries.length === 0 && (
                  <p className="py-10 text-center text-[13px] text-muted">
                    Belum ada penjualan lunas pada tanggal ini.
                  </p>
                )}
                {entries.map((entry) => (
                  <div
                    key={`${entry.name}-${entry.method}`}
                    className={cn(GRID, 'border-b border-line py-3')}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {entry.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={entry.imageUrl}
                          alt=""
                          className="h-10 w-10 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-canvas text-[14px] font-semibold text-muted">
                          {entry.name.charAt(0)}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-medium text-ink">{entry.name}</p>
                        <p className="font-mono text-[12px] text-muted">{rp(entry.unitPrice)}</p>
                      </div>
                    </div>
                    <span className="truncate text-[12px] text-muted">{entry.category}</span>
                    <span className="text-right font-mono text-[13px] text-ink">
                      {entry.quantity}
                    </span>
                    <span>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold text-ink',
                          entry.method === 'CASH' ? 'bg-[#d7f0e3]' : 'bg-canvas',
                        )}
                      >
                        <Icon d={METHOD_ICON[entry.method]} className="h-3.5 w-3.5" /> {entry.label}
                      </span>
                    </span>
                    <span className="text-right font-mono text-[14px] font-semibold text-ink">
                      {rp(entry.amount)}
                    </span>
                  </div>
                ))}
                {category === 'ALL' && data.adjustment !== 0 && (
                  <div className={cn(GRID, 'border-b border-line py-3 text-[13px] text-muted')}>
                    <span>Diskon & penyesuaian pesanan</span>
                    <span />
                    <span />
                    <span />
                    <span className="text-right font-mono">{rp(data.adjustment)}</span>
                  </div>
                )}
                <div className={cn(GRID, 'mt-1 rounded-b-xl bg-canvas px-2 py-4')}>
                  <span className="text-[16px] font-semibold text-ink">Total Closing</span>
                  <span />
                  <span className="text-right font-mono text-[13px] text-ink">{totalQty} pcs</span>
                  <span className="text-[12px] text-muted">{entries.length} entri</span>
                  <span className="text-right text-[20px] font-bold text-ink">
                    {rp(totalAmount)}
                  </span>
                </div>
              </div>
            </div>
          </section>

          <section className="grid items-end gap-4 rounded-[24px] bg-surface p-4 shadow-sm sm:grid-cols-2 sm:p-6 lg:grid-cols-[1fr_1fr_1fr_auto]">
            <label className="block">
              <span className="text-[12px] text-muted">Modal awal laci</span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={opening}
                onChange={(event) => setOpening(event.target.value)}
                placeholder="0"
                className="mt-1 block w-40 rounded-lg bg-canvas px-3 py-2 font-mono text-[15px] text-ink"
              />
            </label>
            <div>
              <p className="text-[12px] text-muted">Penjualan tunai masuk</p>
              <p className="mt-2 font-mono text-[15px] text-ink">{rp(cashSales)}</p>
            </div>
            <div>
              <p className="text-[12px] text-muted">Tunai diharapkan di laci</p>
              <p className="mt-1 text-[20px] font-bold text-ink">{rp(expected)}</p>
            </div>
            <div className="flex items-end gap-3">
              <label className="block">
                <span className="text-[12px] text-muted">Hitung tunai aktual</span>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={counted}
                  onChange={(event) => setCounted(event.target.value)}
                  placeholder={String(expected)}
                  className="mt-1 block w-40 rounded-lg bg-canvas px-3 py-2 font-mono text-[15px] text-ink"
                />
              </label>
              {difference !== null && (
                <span
                  role="status"
                  className={cn(
                    'mb-1 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-semibold',
                    difference === 0
                      ? 'bg-[#d7f0e3] text-ink'
                      : difference > 0
                        ? 'bg-[#fdf0c4] text-ink'
                        : 'bg-[#fbd9d6] text-ink',
                  )}
                >
                  {difference === 0
                    ? 'Sesuai (Rp 0)'
                    : `${difference > 0 ? 'Lebih' : 'Kurang'} ${rp(Math.abs(difference))}`}
                </span>
              )}
            </div>
          </section>
        </>
      )}

      {data && printedAt && (
        <>
          <Modal
            open
            onClose={() => setPrintedAt(null)}
            title="Cetak Rekap"
            description="Laporan tutup kasir format struk thermal."
            footer={
              <>
                <Button variant="ghost" onClick={() => setPrintedAt(null)} className="flex-1">
                  Tutup
                </Button>
                <Button variant="dark" onClick={() => window.print()} className="flex-1">
                  Cetak
                </Button>
              </>
            }
          >
            <ClosingReceipt
              data={data}
              store={storeQuery.data}
              cashier={staff?.name ?? '-'}
              opening={Number(opening) || 0}
              counted={counted === '' ? null : Number(counted)}
              printedAt={printedAt}
            />
          </Modal>
          {createPortal(
            <ClosingReceipt
              data={data}
              store={storeQuery.data}
              cashier={staff?.name ?? '-'}
              opening={Number(opening) || 0}
              counted={counted === '' ? null : Number(counted)}
              printedAt={printedAt}
              className="print-receipt hidden print:block"
            />,
            document.body,
          )}
        </>
      )}

      {canHandOverShipping && (
        <div className="print:hidden">
          <ShippingHandoverCard />
        </div>
      )}

      {canViewPeriod && (
        <div className="print:hidden">
          <button
            type="button"
            className={PILL}
            aria-expanded={showShipping}
            onClick={() => setShowShipping((value) => !value)}
          >
            {showShipping ? 'Sembunyikan laporan ongkir' : 'Laporan ongkir'}
          </button>
          {showShipping && (
            <div className="mt-4">
              <ShippingReportSection canVoid={canSave} />
            </div>
          )}
        </div>
      )}

      {canViewPeriod && (
        <div className="print:hidden">
          <button
            type="button"
            className={PILL}
            aria-expanded={showPeriod}
            onClick={() => setShowPeriod((value) => !value)}
          >
            {showPeriod
              ? 'Sembunyikan laporan periode'
              : 'Laporan periode (HPP, kanal, waste, stok)'}
          </button>
          {showPeriod && (
            <div className="mt-4">
              <PeriodReports />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
