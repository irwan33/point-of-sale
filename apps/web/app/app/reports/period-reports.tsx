'use client';

import { useQuery } from '@tanstack/react-query';
import { ORDER_CHANNELS, ORDER_CHANNEL_LABELS, formatIDR, type OrderChannel } from '@pos/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  KpiCard,
  LoadingState,
  PageHeader,
  SectionCard,
  Select,
  Table,
  Td,
  Th,
  Tr,
} from '@pos/ui';
import { useState } from 'react';

import { apiFetch, buildQuery, getApiErrorMessage } from '@/lib/api';
import { hasFeature, useEntitlements } from '@/lib/entitlements';
import type {
  IngredientUsageRow,
  ReportSummary,
  SalesByChannelRow,
  StockReconciliationRow,
  TopProductRow,
  WasteRow,
} from '@/lib/types';

export function PeriodReports() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [channel, setChannel] = useState<'' | OrderChannel>('');

  const query = buildQuery({
    from: from || undefined,
    to: to || undefined,
    channel: channel || undefined,
  });

  const summaryQuery = useQuery({
    queryKey: ['reports', 'summary', query],
    queryFn: () => apiFetch<ReportSummary>(`/reports/summary${query}`),
  });

  const salesQuery = useQuery({
    queryKey: ['reports', 'sales', query],
    queryFn: () => apiFetch<SalesByChannelRow[]>(`/reports/sales-by-channel${query}`),
  });

  const topQuery = useQuery({
    queryKey: ['reports', 'top', query],
    queryFn: () =>
      apiFetch<TopProductRow[]>(
        `/reports/top-products${buildQuery({
          from: from || undefined,
          to: to || undefined,
          channel: channel || undefined,
          limit: 8,
        })}`,
      ),
  });

  // Laporan bahan hanya untuk paket dengan Inventori; tanpa itu endpoint-nya tidak dipanggil.
  const inventoryEnabled = hasFeature(useEntitlements().data, 'inv');

  const wasteQuery = useQuery({
    queryKey: ['reports', 'waste', query],
    queryFn: () => apiFetch<WasteRow[]>(`/reports/waste${query}`),
    enabled: inventoryEnabled,
  });

  const usageQuery = useQuery({
    queryKey: ['reports', 'usage', query],
    queryFn: () => apiFetch<IngredientUsageRow[]>(`/reports/ingredient-usage${query}`),
    enabled: inventoryEnabled,
  });

  const reconciliationQuery = useQuery({
    queryKey: ['reports', 'reconciliation'],
    queryFn: () => apiFetch<StockReconciliationRow[]>('/reports/stock-reconciliation'),
    enabled: inventoryEnabled,
  });

  const loading =
    summaryQuery.isLoading ||
    salesQuery.isLoading ||
    topQuery.isLoading ||
    wasteQuery.isLoading ||
    usageQuery.isLoading ||
    reconciliationQuery.isLoading;

  const error =
    summaryQuery.error ??
    salesQuery.error ??
    topQuery.error ??
    wasteQuery.error ??
    usageQuery.error ??
    reconciliationQuery.error;

  const summary = summaryQuery.data;

  return (
    <div>
      <PageHeader
        title="Laporan"
        description="Penjualan, HPP, produk terlaris, waste, dan rekonsiliasi stok."
        actions={
          <Button
            size="sm"
            onClick={() => {
              void summaryQuery.refetch();
              void salesQuery.refetch();
              void topQuery.refetch();
              void wasteQuery.refetch();
              void usageQuery.refetch();
              void reconciliationQuery.refetch();
            }}
          >
            Muat ulang
          </Button>
        }
      />

      <div className="mb-3 flex flex-wrap items-end gap-2">
        <div className="text-[10px] text-muted">
          <span className="mb-1 block">Dari</span>
          <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        </div>
        <div className="text-[10px] text-muted">
          <span className="mb-1 block">Sampai</span>
          <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </div>
        <Select
          value={channel}
          onChange={(event) => setChannel(event.target.value as '' | OrderChannel)}
          className="w-auto"
          aria-label="Filter kanal"
        >
          <option value="">Semua kanal</option>
          {ORDER_CHANNELS.map((item) => (
            <option key={item} value={item}>
              {ORDER_CHANNEL_LABELS[item]}
            </option>
          ))}
        </Select>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setFrom('');
            setTo('');
            setChannel('');
          }}
        >
          Reset
        </Button>
      </div>

      {loading && <LoadingState label="Memuat laporan..." />}
      {error && (
        <ErrorState
          description={getApiErrorMessage(error)}
          action={
            <Button size="sm" onClick={() => window.location.reload()}>
              Coba lagi
            </Button>
          }
        />
      )}

      {!loading && !error && summary && (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="Pesanan" value={summary.orderCount} />
            <KpiCard label="Penjualan terkonfirmasi" value={formatIDR(summary.revenue)} />
            <KpiCard label="HPP bahan" value={formatIDR(summary.hpp)} />
            <KpiCard label="Laba kotor" value={formatIDR(summary.grossProfit)} />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <SectionCard title="Penjualan per kanal">
              <Table>
                <thead>
                  <tr>
                    <Th>Kanal</Th>
                    <Th align="right">Pesanan</Th>
                    <Th align="right">Total</Th>
                    <Th align="right">Lunas</Th>
                  </tr>
                </thead>
                <tbody>
                  {(salesQuery.data ?? []).map((row) => (
                    <Tr key={row.channel}>
                      <Td>{row.channelLabel}</Td>
                      <Td align="right">{row.orderCount}</Td>
                      <Td align="right">{formatIDR(row.total)}</Td>
                      <Td align="right">{formatIDR(row.paidTotal)}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </SectionCard>

            <SectionCard title="Produk terlaris">
              {(topQuery.data ?? []).length === 0 ? (
                <EmptyState title="Belum ada data" />
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>Produk</Th>
                      <Th align="right">Terjual</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {(topQuery.data ?? []).map((row) => (
                      <Tr key={row.name}>
                        <Td>{row.name}</Td>
                        <Td align="right">{row.quantity}</Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </SectionCard>

            {inventoryEnabled && (
              <>
                <SectionCard title="Pemakaian bahan">
                  {(usageQuery.data ?? []).length === 0 ? (
                    <EmptyState title="Belum ada data" />
                  ) : (
                    <Table>
                      <thead>
                        <tr>
                          <Th>Bahan</Th>
                          <Th align="right">Terpakai</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {(usageQuery.data ?? []).map((row) => (
                          <Tr key={row.ingredientId}>
                            <Td>{row.ingredientName}</Td>
                            <Td align="right">
                              {row.used} {row.baseUnit}
                            </Td>
                          </Tr>
                        ))}
                      </tbody>
                    </Table>
                  )}
                </SectionCard>

                <SectionCard title="Waste dan penyesuaian">
                  {(wasteQuery.data ?? []).length === 0 ? (
                    <EmptyState title="Belum ada data" />
                  ) : (
                    <Table>
                      <thead>
                        <tr>
                          <Th>Bahan</Th>
                          <Th>Jenis</Th>
                          <Th align="right">Jumlah</Th>
                          <Th>Alasan</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {(wasteQuery.data ?? []).map((row) => (
                          <Tr key={row.id}>
                            <Td>{row.ingredientName}</Td>
                            <Td>{row.typeLabel}</Td>
                            <Td align="right">
                              {row.quantity > 0 ? '+' : ''}
                              {row.quantity} {row.baseUnit}
                            </Td>
                            <Td>{row.reason}</Td>
                          </Tr>
                        ))}
                      </tbody>
                    </Table>
                  )}
                </SectionCard>
              </>
            )}
          </div>

          {inventoryEnabled && (
            <SectionCard title="Rekonsiliasi stok" description="Saldo awal + mutasi fisik">
              <Table>
                <thead>
                  <tr>
                    <Th>Bahan</Th>
                    <Th align="right">Hitungan buku</Th>
                    <Th align="right">Stok fisik</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {(reconciliationQuery.data ?? []).map((row) => (
                    <Tr key={row.ingredientId}>
                      <Td>{row.ingredientName}</Td>
                      <Td align="right">
                        {row.book} {row.baseUnit}
                      </Td>
                      <Td align="right">
                        {row.physical} {row.baseUnit}
                      </Td>
                      <Td>
                        <Badge tone={row.status === 'OK' ? 'ok' : 'out'}>
                          {row.status === 'OK' ? 'Sesuai' : 'Selisih'}
                        </Badge>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </SectionCard>
          )}
        </div>
      )}
    </div>
  );
}
