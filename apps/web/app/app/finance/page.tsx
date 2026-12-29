'use client';

import { useQuery } from '@tanstack/react-query';
import type { FeatureCode } from '@pos/shared';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  LoadingState,
  PageHeader,
  Table,
  Tabs,
  Td,
  Th,
  Tr,
  cn,
} from '@pos/ui';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { useAuth } from '@/components/providers/auth-provider';
import { apiFetch, getApiErrorMessage, buildQuery } from '@/lib/api';
import { hasFeature, useEntitlements } from '@/lib/entitlements';
import { downloadFinancialExcel, downloadFinancialPdf } from '@/lib/financial-export';
import type { FinancialReport, IngredientCostAuditResponse } from '@/lib/types';

type StatementTab = 'income' | 'balance' | 'cashflow';
type PeriodOption = 'thisMonth' | 'lastMonth' | 'thisYear' | 'custom';

const PERIOD_LABELS: Record<PeriodOption, string> = {
  thisMonth: 'Bulan ini',
  lastMonth: 'Bulan lalu',
  thisYear: 'Tahun ini',
  custom: 'Kustom',
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function dateString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function periodRange(period: Exclude<PeriodOption, 'custom'>): { from: string; to: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();

  if (period === 'lastMonth') {
    return {
      from: dateString(new Date(year, month - 1, 1)),
      to: dateString(new Date(year, month, 0)),
    };
  }

  if (period === 'thisYear') {
    return { from: dateString(new Date(year, 0, 1)), to: dateString(now) };
  }

  return { from: dateString(new Date(year, month, 1)), to: dateString(now) };
}

function formatDisplayDate(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function money(value: number): string {
  const abs = Math.abs(Math.round(value)).toLocaleString('id-ID');
  return value < 0 ? `(Rp ${abs})` : `Rp ${abs}`;
}

function percent(value: number): string {
  return `${value.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`;
}

function StatementRow({
  label,
  value,
  strong,
  indent,
  valueText,
}: {
  label: string;
  value?: number;
  strong?: boolean;
  indent?: boolean;
  valueText?: string;
}) {
  return (
    <Tr className={strong ? 'font-bold' : undefined}>
      <Td className={cn(indent && 'pl-4', strong && 'font-bold')}>{label}</Td>
      <Td
        align="right"
        className={cn(strong && 'font-bold', (value ?? 0) < 0 && 'text-out')}
      >
        {valueText ?? money(value ?? 0)}
      </Td>
    </Tr>
  );
}

function SectionRow({ label }: { label: string }) {
  return (
    <Tr>
      <Td colSpan={2} className="bg-soft text-[10px] font-bold uppercase tracking-wide text-muted">
        {label}
      </Td>
    </Tr>
  );
}

export default function FinancePage() {
  const { staff } = useAuth();
  const canView = Boolean(
    staff &&
      ['OWNER', 'MANAGER'].includes(staff.role) &&
      staff.permissions.includes('view_reports'),
  );

  const entitlements = useEntitlements().data;
  const withBalance = hasFeature(entitlements, 'bal');
  const has = (feature: FeatureCode) => hasFeature(entitlements, feature);

  const initialRange = periodRange('thisMonth');
  const [tab, setTab] = useState<StatementTab>('income');
  const [period, setPeriod] = useState<PeriodOption>('thisMonth');
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [asOf, setAsOf] = useState(initialRange.to);

  const queryString = useMemo(
    // `asOf` (posisi Neraca) hanya dikirim bila paket punya Neraca; tanpa itu API menolak 402.
    () => buildQuery({ from, to, ...(withBalance ? { asOf: tab === 'balance' ? asOf : to } : {}) }),
    [from, to, asOf, tab, withBalance],
  );

  const costAuditQuery = useQuery({
    queryKey: ['reports', 'ingredient-cost-audit', 'finance-warning'],
    queryFn: () => apiFetch<IngredientCostAuditResponse>('/reports/ingredient-cost-audit'),
    enabled: canView && has('inv'),
    staleTime: 60_000,
  });

  const storeQuery = useQuery({
    queryKey: ['store', 'finance-export'],
    queryFn: () => apiFetch<{ name: string }>('/store'),
    enabled: canView,
    staleTime: 60_000,
  });

  const reportQuery = useQuery({
    queryKey: ['reports', 'financial', queryString],
    queryFn: () => apiFetch<FinancialReport>(`/reports/financial${queryString}`),
    enabled: canView && Boolean(entitlements),
    staleTime: 30_000,
  });

  function choosePeriod(next: PeriodOption) {
    setPeriod(next);
    if (next === 'custom') {
      return;
    }

    const range = periodRange(next);
    setFrom(range.from);
    setTo(range.to);
    setAsOf(range.to);
  }

  if (!canView) {
    return (
      <ErrorState
        title="Akses ditolak"
        description="Finance hanya dapat diakses oleh Pemilik dan Manajer."
      />
    );
  }

  const report = reportQuery.data;
  const balance = report?.balance ?? null;
  const hppNote = withBalance ? 'HPP: berdasarkan pemakaian bahan.' : 'HPP: dari HPP manual produk.';
  const displayFrom = report?.meta.from ?? from;
  const displayTo = report?.meta.to ?? to;
  const displayAsOf = balance?.asOf ?? asOf;
  const rangeLabel =
    tab === 'balance'
      ? `Per ${formatDisplayDate(displayAsOf)}`
      : `${formatDisplayDate(displayFrom)} s/d ${formatDisplayDate(displayTo)}`;

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Finance"
        description="Laba rugi, neraca, dan arus kas dari transaksi toko."
        actions={
          <>
            {has('close') && (
              <Link href="/app/finance/period-close">
              <Button size="sm" variant="soft">
                Tutup Periode
              </Button>
            </Link>
            )}
            {has('cash') && (
              <Link href="/app/finance/cash-counts">
              <Button size="sm" variant="soft">
                Kas Fisik
              </Button>
            </Link>
            )}
            {has('inv') && (
              <Link href="/app/finance/audit">
              <Button size="sm" variant="soft">
                Audit Biaya
              </Button>
            </Link>
            )}
            {has('asset') && (
              <Link href="/app/finance/assets">
              <Button size="sm" variant="soft">
                Aset Tetap
              </Button>
            </Link>
            )}
            {has('loan') && (
              <Link href="/app/finance/loans">
              <Button size="sm" variant="soft">
                Utang
              </Button>
            </Link>
            )}
            {has('equity') && (
              <Link href="/app/finance/equity">
              <Button size="sm" variant="soft">
                Modal & Prive
              </Button>
            </Link>
            )}
            {has('buy') && (
              <Link href="/app/finance/purchases">
              <Button size="sm" variant="soft">
                Kelola Pembelian
              </Button>
            </Link>
            )}
            <Link href="/app/finance/expenses">
              <Button size="sm" variant="dark">
                Kelola Beban
              </Button>
            </Link>
            {report && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await apiFetch('/reports/export-audit', {
                      method: 'POST',
                      body: {
                        reportType: tab,
                        period: `${report.meta.from}..${report.meta.to}`,
                        asOf: report.meta.asOf,
                        format: 'EXCEL',
                      },
                    }).catch(() => undefined);
                    await downloadFinancialExcel(report, storeQuery.data?.name ?? 'Toko');
                  }}
                >
                  Excel
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await apiFetch('/reports/export-audit', {
                      method: 'POST',
                      body: {
                        reportType: tab,
                        period: `${report.meta.from}..${report.meta.to}`,
                        asOf: report.meta.asOf,
                        format: 'PDF',
                      },
                    }).catch(() => undefined);
                    await downloadFinancialPdf(report, storeQuery.data?.name ?? 'Toko');
                  }}
                >
                  PDF
                </Button>
              </>
            )}
          </>
        }
      />

      <Tabs<StatementTab>
        variant="underline"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'income', label: 'Laba Rugi' },
          ...(withBalance ? [{ value: 'balance' as const, label: 'Neraca' }] : []),
          { value: 'cashflow', label: 'Arus Kas' },
        ]}
        className="mb-3"
      />

      <Card className="mb-3 p-3">
        {tab === 'balance' ? (
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold text-muted">
                Posisi per tanggal
              </span>
              <input
                type="date"
                value={asOf}
                onChange={(event) => setAsOf(event.target.value)}
                className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] text-ink outline-none focus:border-[#aaa]"
              />
            </label>
            <span className="pb-1 text-[10px] text-muted">{rangeLabel}</span>
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-wrap gap-1">
              {(Object.keys(PERIOD_LABELS) as PeriodOption[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => choosePeriod(option)}
                  className={cn(
                    'rounded-lg border px-2.5 py-1.5 text-[10px] transition',
                    period === option
                      ? 'border-action bg-action font-bold text-white'
                      : 'border-line bg-surface text-ink hover:border-action',
                  )}
                >
                  {PERIOD_LABELS[option]}
                </button>
              ))}
            </div>

            {period === 'custom' ? (
              <div className="flex flex-wrap items-end gap-2">
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold text-muted">Dari</span>
                  <input
                    type="date"
                    value={from}
                    onChange={(event) => setFrom(event.target.value)}
                    className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] text-ink outline-none focus:border-[#aaa]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold text-muted">Sampai</span>
                  <input
                    type="date"
                    value={to}
                    onChange={(event) => {
                      setTo(event.target.value);
                      setAsOf(event.target.value);
                    }}
                    className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] text-ink outline-none focus:border-[#aaa]"
                  />
                </label>
              </div>
            ) : null}

            <span className="pb-1 text-[10px] text-muted">{rangeLabel}</span>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => void reportQuery.refetch()}
            >
              Muat ulang
            </Button>
          </div>
        )}
      </Card>

      {costAuditQuery.data && costAuditQuery.data.costMismatches.length > 0 && (
        <div className="mb-3 rounded-lg border border-[#ecd9b6] bg-[#fdf8ed] px-3 py-2 text-[10px] text-low">
          Biaya bahan tidak konsisten dengan replay movement:{' '}
          {costAuditQuery.data.costMismatches
            .map((ingredient) => `${ingredient.name} (${money(ingredient.costDifference)})`)
            .join(', ')}
          . Jalankan Audit Biaya/rekonsiliasi sebelum memakai data riil.
        </div>
      )}
      {report?.meta.periodClosed && (
        <div className="mb-3 rounded-lg border border-[#bfe0cf] bg-[#f4fbf6] px-3 py-2 text-[10px] text-ok">
          Periode ditutup: {formatDisplayDate(report.meta.periodClosed.closedAt.slice(0, 10))}
        </div>
      )}
      {tab !== 'balance' && !report?.meta.periodClosed && report?.meta.periodOngoing && (
        <div className="mb-3 rounded-lg border border-[#d8e4f0] bg-[#f4f8fc] px-3 py-2 text-[10px] text-muted">
          Periode berjalan; angka dapat berubah.
        </div>
      )}

      {balance &&
        (balance.depreciationWarning ||
          balance.negativeCash ||
          balance.openingBalancePending) && (
          <div className="mb-3 rounded-lg border border-[#ecd9b6] bg-[#fdf8ed] px-3 py-2 text-[10px] leading-relaxed text-low">
            {balance.depreciationWarning &&
              'Ada beban penyusutan manual lama; gunakan modul Aset Tetap. '}
            {balance.negativeCash &&
              'Saldo kas negatif; periksa setoran modal atau data pembayaran. '}
            {balance.openingBalancePending &&
              'Saldo awal persediaan belum di-offset sebagai modal pemilik. '}
          </div>
        )}

      {reportQuery.isLoading ? (
        <Card className="p-4">
          <LoadingState label="Memuat laporan keuangan..." />
        </Card>
      ) : reportQuery.isError ? (
        <Card className="p-4">
          <ErrorState
            description={getApiErrorMessage(reportQuery.error)}
            action={
              <Button size="sm" onClick={() => void reportQuery.refetch()}>
                Coba lagi
              </Button>
            }
          />
        </Card>
      ) : report ? (
        <>
          {tab === 'income' && (
            <Card className="overflow-hidden">
              {!report.income.expenseDataAvailable ? (
                <div className="border-b border-[#ecd9b6] bg-[#fdf8ed] px-4 py-2.5 text-[10px] leading-relaxed text-low">
                  Beban operasional belum terisi. Laba bersih belum memperhitungkan gaji, sewa,
                  utilitas, penyusutan, dan beban lain.
                </div>
              ) : (
                <div className="border-b border-line bg-soft px-4 py-2 text-[10px] text-muted">
                  Berdasarkan beban yang dicatat.
                </div>
              )}
              {report.income.legacyManualDepreciationCount > 0 && (
                <div className="border-b border-[#ecd9b6] bg-[#fdf8ed] px-4 py-2 text-[10px] text-low">
                  Ada beban penyusutan manual lama. Penyusutan baru memakai jadwal aset tetap.
                </div>
              )}
              {report.income.zeroHppOrderCount > 0 && (
                <div className="border-b border-[#ecd9b6] bg-[#fdf8ed] px-4 py-2 text-[10px] text-low">
                  HPP mungkin kurang: {report.income.zeroHppOrderCount} pesanan dengan HPP 0
                  (pendapatan terdampak {money(report.income.zeroHppRevenue)}).
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                <div>
                  <b className="text-[13px] text-ink">Laba Rugi</b>
                  <p className="text-[10px] text-muted">{rangeLabel}</p>
                  <p className="mt-0.5 text-[9px] text-muted">Pendapatan dan beban: basis kas. {hppNote} Arus kas operasi: {money(report.cashflow.operating.total)}.</p>
                </div>
                <div className="flex gap-2">
                  <Badge tone="muted">Margin kotor {percent(report.income.grossMargin)}</Badge>
                  <Badge tone="muted">Margin bersih {percent(report.income.netMargin)}</Badge>
                </div>
              </div>
              <Table>
                <thead>
                  <tr>
                    <Th>Komponen</Th>
                    <Th align="right">Nilai</Th>
                  </tr>
                </thead>
                <tbody>
                  <SectionRow label="Pendapatan" />
                  <StatementRow label="Penjualan minuman" value={report.income.revenue.beverages} indent />
                  <StatementRow label="Penjualan makanan" value={report.income.revenue.food} indent />
                  {report.income.revenue.otherIncome !== 0 && (
                    <StatementRow label="Pendapatan lain" value={report.income.revenue.otherIncome} indent />
                  )}
                  {report.income.revenue.refundPriorPeriod !== 0 && (
                    <StatementRow
                      label="Refund pesanan periode sebelumnya"
                      value={-report.income.revenue.refundPriorPeriod}
                      indent
                    />
                  )}
                  <StatementRow label="Total pendapatan" value={report.income.revenue.total} strong />
                  <StatementRow label="Harga pokok penjualan (HPP)" value={report.income.cogs} strong />
                  <StatementRow label="Laba kotor" value={report.income.grossProfit} strong />
                  <SectionRow label="Beban operasional" />
                  <StatementRow label="Gaji" value={report.income.expenses.salaries} indent />
                  <StatementRow label="Sewa" value={report.income.expenses.rent} indent />
                  <StatementRow label="Utilitas" value={report.income.expenses.utilities} indent />
                  <StatementRow label="Penyusutan" value={report.income.expenses.depreciation} indent />
                  <StatementRow label="Beban lainnya" value={report.income.expenses.other} indent />
                  <StatementRow
                    label="Total beban operasional"
                    value={report.income.expenses.total}
                    strong
                  />
                  <StatementRow label="Beban bunga" value={report.income.interestExpense} />
                  <StatementRow label="Laba bersih" value={report.income.netProfit} strong />
                </tbody>
              </Table>
            </Card>
          )}

          {tab === 'balance' && balance && (
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                <div>
                  <b className="text-[13px] text-ink">Neraca</b>
                  <p className="text-[10px] text-muted">{rangeLabel}</p>
                  <p className="mt-0.5 text-[9px] text-muted">Pendapatan dan beban: basis kas. {hppNote} Arus kas operasi: {money(report.cashflow.operating.total)}.</p>
                </div>
                <Badge tone={balance.isBalanced ? 'ok' : 'out'}>
                  {balance.isBalanced
                    ? 'Seimbang'
                    : `Tidak seimbang · selisih ${money(balance.difference)}`}
                </Badge>
              </div>
              <Table>
                <thead>
                  <tr>
                    <Th>Komponen</Th>
                    <Th align="right">Nilai</Th>
                  </tr>
                </thead>
                <tbody>
                  <SectionRow label="Aset lancar" />
                  <StatementRow label="Kas" value={balance.assets.current.cash} indent />
                  <StatementRow label="Persediaan (nilai historis, rata-rata tertimbang)" value={balance.assets.current.inventory} indent />
                  <StatementRow label="Total aset lancar" value={balance.assets.current.total} strong />
                  <SectionRow label="Aset tetap" />
                  <StatementRow label="Peralatan (harga perolehan)" value={balance.assets.fixed.equipment} indent />
                  <StatementRow
                    label="Akumulasi penyusutan"
                    value={-balance.assets.fixed.accumulatedDepreciation}
                    indent
                  />
                  <StatementRow label="Nilai buku bersih" value={balance.assets.fixed.netBookValue} indent />
                  <StatementRow label="Total aset tetap" value={balance.assets.fixed.total} strong />
                  <StatementRow label="Total aset" value={balance.assets.total} strong />
                  <SectionRow label="Kewajiban" />
                  <StatementRow label="Utang usaha" value={balance.liabilities.tradePayable} indent />
                  <StatementRow label="Utang bank" value={balance.liabilities.bankLoan} indent />
                  <StatementRow
                    label="Utang bank jangka pendek (<= 12 bulan)"
                    valueText={
                      balance.liabilities.shortTerm === null
                        ? 'Belum tersedia'
                        : money(balance.liabilities.shortTerm)
                    }
                    indent
                  />
                  <StatementRow
                    label="Utang bank jangka panjang"
                    value={balance.liabilities.longTerm}
                    indent
                  />
                  <StatementRow
                    label="Utang bank belum diklasifikasikan"
                    value={balance.liabilities.unclassified}
                    indent
                  />
                  <StatementRow
                    label="Bunga terutang"
                    value={balance.liabilities.interestPayable}
                    indent
                  />
                  <StatementRow label="Titipan ongkir" value={balance.liabilities.shippingDeposit} indent />
                  <StatementRow label="Total kewajiban" value={balance.liabilities.total} strong />
                  <SectionRow label="Ekuitas" />
                  <StatementRow
                    label="Modal pemilik"
                    value={balance.equity.ownerCapital}
                    indent
                  />
                  <StatementRow
                    label="Laba ditahan / laba tahun berjalan"
                    value={balance.equity.retainedEarnings}
                    indent
                  />
                  <StatementRow
                    label="Total ekuitas"
                    value={balance.equity.total}
                    strong
                  />
                  <StatementRow
                    label="Total kewajiban + ekuitas"
                    value={balance.totalLiabilitiesAndEquity}
                    strong
                  />
                </tbody>
              </Table>
            </Card>
          )}

          {tab === 'cashflow' && (
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                <div>
                  <b className="text-[13px] text-ink">Arus Kas</b>
                  <p className="text-[10px] text-muted">{rangeLabel}</p>
                  <p className="mt-0.5 text-[9px] text-muted">Pendapatan dan beban: basis kas. {hppNote} Arus kas operasi: {money(report.cashflow.operating.total)}.</p>
                </div>
                {report.cashflow.isReconciled !== null && (
                <Badge tone={report.cashflow.isReconciled ? 'ok' : 'out'}>
                  {report.meta.reconciliation
                    ? `Terakhir dicocokkan dengan kas fisik: ${formatDisplayDate(report.meta.reconciliation.date)} (selisih ${money(report.meta.reconciliation.difference)})`
                    : report.cashflow.isReconciled
                      ? 'Konsisten dengan data transaksi'
                      : `Selisih kas ${money((report.cashflow.closingCash ?? 0) - (report.cashflow.balanceSheetCash ?? 0))}`}
                </Badge>
                )}
              </div>
              <Table>
                <thead>
                  <tr>
                    <Th>Komponen</Th>
                    <Th align="right">Nilai</Th>
                  </tr>
                </thead>
                <tbody>
                  <SectionRow label="Aktivitas operasi" />
                  <StatementRow label="Penerimaan dari pelanggan" value={report.cashflow.operating.receipts} indent />
                  {Boolean(report.cashflow.operating.shippingReceived) && (
                    <StatementRow label="Titipan ongkir diterima" value={report.cashflow.operating.shippingReceived} indent />
                  )}
                  {Boolean(report.cashflow.operating.shippingHandedOver) && (
                    <StatementRow label="Serah ongkir ke kurir" value={-report.cashflow.operating.shippingHandedOver} indent />
                  )}
                  {withBalance && (
                  <StatementRow
                    label="Pembayaran ke pemasok (pembelian dibayar)"
                    valueText={
                      report.cashflow.supplierPaymentsAvailable
                        ? money(-report.cashflow.operating.supplierPayments)
                        : 'Belum ada data'
                    }
                    indent
                  />
                  )}
                  {(!withBalance || report.cashflow.operating.rawMaterials > 0) && (
                    <StatementRow label="Belanja bahan" value={-report.cashflow.operating.rawMaterials} indent />
                  )}
                  <StatementRow label="Gaji" value={-report.cashflow.operating.salaries} indent />
                  <StatementRow
                    label="Beban operasional lain"
                    value={-report.cashflow.operating.other}
                    indent
                  />
                  {withBalance && (
                    <StatementRow label="Beban bunga" value={-report.cashflow.operating.interest} indent />
                  )}
                  <StatementRow label="Total arus kas operasi" value={report.cashflow.operating.total} strong />
                  {withBalance && (
                  <>
                  <SectionRow label="Aktivitas investasi" />
                  <StatementRow
                    label="Pembelian peralatan"
                    value={-report.cashflow.investing.equipmentPurchase}
                    indent
                  />
                  <StatementRow
                    label="Penjualan peralatan"
                    value={report.cashflow.investing.equipmentSale}
                    indent
                  />
                  <StatementRow label="Total arus kas investasi" value={report.cashflow.investing.total} strong />
                  <SectionRow label="Aktivitas pendanaan" />
                  <StatementRow label="Penerimaan utang" value={report.cashflow.financing.debtReceived} indent />
                  <StatementRow label="Pembayaran utang" value={-report.cashflow.financing.debtPaid} indent />
                  <StatementRow
                    label="Tambahan modal pemilik"
                    value={report.cashflow.financing.capitalContribution}
                    indent
                  />
                  <StatementRow label="Prive" value={-report.cashflow.financing.drawings} indent />
                  <StatementRow label="Total arus kas pendanaan" value={report.cashflow.financing.total} strong />
                  </>
                  )}
                  <StatementRow label="Kenaikan/penurunan bersih kas" value={report.cashflow.netChange} strong />
                  {withBalance && (
                    <>
                      <StatementRow label="Kas awal" value={report.cashflow.openingCash ?? 0} />
                      <StatementRow label="Kas akhir" value={report.cashflow.closingCash ?? 0} strong />
                    </>
                  )}
                </tbody>
              </Table>
            </Card>
          )}

          <Card className="mt-3 p-3">
            <b className="text-[11px] text-ink">Catatan data</b>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[10px] leading-relaxed text-muted">
              {report.meta.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </Card>
        </>
      ) : null}
    </div>
  );
}
