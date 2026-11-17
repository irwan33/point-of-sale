'use client';

import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Card, ErrorState, LoadingState, PageHeader, Select, Table, Td, Th, Tr, cn } from '@pos/ui';
import Link from 'next/link';
import { useState } from 'react';

import { useAuth } from '@/components/providers/auth-provider';
import { apiFetch, getApiErrorMessage } from '@/lib/api';
import type { HppBackfillDryRunResponse, IngredientCostAuditResponse } from '@/lib/types';

function money(value: number): string {
  return `Rp ${Math.abs(Math.round(value)).toLocaleString('id-ID')}`;
}

export default function AuditPage() {
  const { staff } = useAuth();
  const canView = Boolean(
    staff && ['OWNER', 'MANAGER'].includes(staff.role) && staff.permissions.includes('view_reports'),
  );
  const [ingredientId, setIngredientId] = useState('');
  const auditQuery = useQuery({
    queryKey: ['reports', 'ingredient-cost-audit'],
    queryFn: () => apiFetch<IngredientCostAuditResponse>('/reports/ingredient-cost-audit'),
    enabled: canView,
  });
  const backfillQuery = useQuery({
    queryKey: ['reports', 'hpp-backfill-dry-run'],
    queryFn: () => apiFetch<HppBackfillDryRunResponse>('/reports/hpp-backfill/dry-run'),
    enabled: canView,
  });

  if (!canView) {
    return <ErrorState title="Akses ditolak" description="Audit biaya hanya untuk Pemilik dan Manajer." />;
  }

  const audit = auditQuery.data;
  const selected =
    audit?.ingredients.find((ingredient) => ingredient.id === ingredientId) ?? audit?.ingredients[0];
  const backfill = backfillQuery.data;

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Audit Biaya Bahan"
        description="Telusuri movement, rata-rata berjalan, konversi satuan, dan dry-run backfill HPP. Tidak ada perubahan data."
        actions={
          <Link href="/app/finance">
            <Button size="sm" variant="ghost">Kembali ke Laporan</Button>
          </Link>
        }
      />

      {auditQuery.isLoading ? (
        <Card className="p-4"><LoadingState label="Memuat audit biaya..." /></Card>
      ) : auditQuery.isError ? (
        <Card className="p-4">
          <ErrorState
            description={getApiErrorMessage(auditQuery.error)}
            action={<Button size="sm" onClick={() => void auditQuery.refetch()}>Coba lagi</Button>}
          />
        </Card>
      ) : audit ? (
        <>
          <Card className="mb-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <b className="text-[12px] text-ink">Ringkasan</b>
                <p className="text-[10px] text-muted">
                  {audit.anomalies.length} bahan dengan spike harga atau biaya di luar batas ·{' '}
                  {audit.ingredientsWithoutCostBounds.length} bahan belum punya batas min/max ·{' '}
                  {audit.purchaseSpikes.length} spike pembelian.
                </p>
              </div>
              <Badge tone={audit.anomalies.length > 0 ? 'out' : 'ok'}>
                {audit.anomalies.length > 0 ? 'Ada anomali' : 'Tidak ada anomali'}
              </Badge>
            </div>
          </Card>

          {audit.ingredientsWithoutCostBounds.length > 0 && (
            <Card className="mb-3 p-3">
              <b className="text-[11px] text-ink">Bahan belum punya batas biaya min/max</b>
              <div className="mt-1.5 flex flex-wrap gap-1 text-[10px] text-muted">
                {audit.ingredientsWithoutCostBounds.map((ingredient) => (
                  <span key={ingredient.id} className="rounded border border-line px-1.5 py-1">
                    {ingredient.name} ({money(ingredient.currentCost)}/{ingredient.baseUnit})
                  </span>
                ))}
              </div>
            </Card>
          )}

          {audit.costMismatches.length > 0 && (
            <Card className="mb-3 p-3">
              <b className="text-[11px] text-ink">Rekonsiliasi biaya tersimpan vs replay movement</b>
              <div className="mt-1.5 space-y-1 text-[10px]">
                {audit.costMismatches.map((ingredient) => (
                  <div key={ingredient.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#ecd9b6] bg-[#fdf8ed] px-2 py-1.5">
                    <span>{ingredient.name}</span>
                    <span>
                      tersimpan {money(ingredient.currentCost)}/{ingredient.baseUnit} · replay{' '}
                      {money(ingredient.replayedCost)}/{ingredient.baseUnit} · selisih{' '}
                      {money(ingredient.costDifference)}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card className="mb-3 p-3">
            <div className="flex flex-wrap items-end gap-2">
              <label className="block min-w-[240px]">
                <span className="mb-1 block text-[10px] font-semibold text-muted">Bahan</span>
                <Select
                  value={selected?.id ?? ''}
                  onChange={(event) => setIngredientId(event.target.value)}
                >
                  {(audit.ingredients ?? []).map((ingredient) => (
                    <option key={ingredient.id} value={ingredient.id}>
                      {ingredient.name} ({ingredient.baseUnit})
                    </option>
                  ))}
                </Select>
              </label>
              {selected && (
                <div className="text-[10px] text-muted">
                  Biaya sekarang <b className="text-ink">{money(selected.currentCost)}/{selected.baseUnit}</b> · stok {selected.currentStock} {selected.baseUnit} · batas {selected.minCostPerBaseUnit === null ? '-' : money(selected.minCostPerBaseUnit)} s/d {selected.maxCostPerBaseUnit === null ? '-' : money(selected.maxCostPerBaseUnit)}
                </div>
              )}
            </div>
          </Card>

          {selected && (
            <Card className="mb-3 overflow-hidden">
              <div className="border-b border-line px-4 py-2.5">
                <b className="text-[12px] text-ink">Movement {selected.name}</b>
              </div>
              <Table>
                <thead>
                  <tr>
                    <Th>Tanggal</Th>
                    <Th>Jenis</Th>
                    <Th align="right">Qty</Th>
                    <Th align="right">Unit cost</Th>
                    <Th align="right">Nilai</Th>
                    <Th align="right">Rata-rata berjalan</Th>
                    <Th>Input pembelian</Th>
                  </tr>
                </thead>
                <tbody>
                  {selected.movements.map((movement) => (
                    <Tr key={movement.id}>
                      <Td>{movement.date}</Td>
                      <Td>{movement.typeLabel}</Td>
                      <Td align="right">{movement.quantity} {movement.unit}</Td>
                      <Td align="right">{movement.unitCost === null ? '-' : `${money(movement.unitCost)}/${movement.unit}`}</Td>
                      <Td align="right">{movement.value === null ? '-' : money(movement.value)}</Td>
                      <Td align="right">{money(movement.runningAverage)}/{movement.unit}</Td>
                      <Td>
                        {movement.inputUnit
                          ? `${movement.inputQuantity} ${movement.inputUnit} @ ${money(movement.inputUnitCost ?? 0)} = ${money(movement.inputLineTotal ?? 0)}`
                          : '-'}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}

          {(audit.productsWithoutRecipe.length > 0 ||
            audit.productsWithUntrackedRecipe.length > 0 ||
            audit.zeroHppOrders.length > 0) && (
            <div className="mb-3 grid gap-3 md:grid-cols-3">
              <Card className="p-3">
                <b className="text-[11px] text-ink">Produk tanpa resep</b>
                {audit.productsWithoutRecipe.length === 0 ? (
                  <p className="mt-1 text-[10px] text-muted">Tidak ada.</p>
                ) : (
                  <div className="mt-1.5 space-y-1 text-[10px]">
                    {audit.productsWithoutRecipe.map((product) => (
                      <div key={product.id} className="flex justify-between gap-2">
                        <span>{product.name}</span>
                        <span className="text-muted">{product.orderCount} item · {money(product.affectedRevenue)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
              <Card className="p-3">
                <b className="text-[11px] text-ink">Produk dengan resep belum tracked</b>
                {audit.productsWithUntrackedRecipe.length === 0 ? (
                  <p className="mt-1 text-[10px] text-muted">Tidak ada.</p>
                ) : (
                  <div className="mt-1.5 space-y-1 text-[10px]">
                    {audit.productsWithUntrackedRecipe.map((product) => (
                      <div key={product.id} className="truncate">{product.name}</div>
                    ))}
                  </div>
                )}
              </Card>
              <Card className="p-3">
                <b className="text-[11px] text-ink">Pesanan dengan HPP 0</b>
                {audit.zeroHppOrders.length === 0 ? (
                  <p className="mt-1 text-[10px] text-muted">Tidak ada.</p>
                ) : (
                  <div className="mt-1.5 space-y-1 text-[10px]">
                    {audit.zeroHppOrders.map((order) => (
                      <div key={order.id} className="flex justify-between gap-2">
                        <span>{order.orderNo}</span>
                        <span className="text-muted">{money(order.total)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          )}

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
              <b className="text-[12px] text-ink">Dry-run backfill HPP</b>
              {backfill && (
                <span className="text-[10px] text-muted">
                  {backfill.summary.orderCount} pesanan · lama {money(backfill.summary.oldHpp)} · baru {money(backfill.summary.newHpp)} · selisih {money(backfill.summary.difference)}
                </span>
              )}
            </div>
            {backfillQuery.isLoading ? (
              <div className="p-4"><LoadingState label="Menghitung dry-run..." /></div>
            ) : backfillQuery.isError ? (
              <div className="p-4">
                <ErrorState description={getApiErrorMessage(backfillQuery.error)} />
              </div>
            ) : backfill ? (
              <Table>
                <thead>
                  <tr>
                    <Th>Pesanan</Th>
                    <Th>Tanggal konfirmasi</Th>
                    <Th align="right">HPP lama</Th>
                    <Th align="right">HPP baru</Th>
                    <Th align="right">Selisih</Th>
                  </tr>
                </thead>
                <tbody>
                  {backfill.orders.map((order) => (
                    <Tr key={order.orderId}>
                      <Td>{order.orderNo}</Td>
                      <Td>{order.confirmedAt ?? '-'}</Td>
                      <Td align="right">{money(order.oldHpp)}</Td>
                      <Td align="right">{money(order.newHpp)}</Td>
                      <Td align="right" className={cn(order.difference > 0 && 'text-out')}>
                        {money(order.difference)}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            ) : null}
          </Card>

          {backfill && (
            <div className="mt-3 rounded-lg border border-[#d8e4f0] bg-[#f4f8fc] px-3 py-2 text-[10px] leading-relaxed text-muted">
              {backfill.summary.note} Dampak laba kotor: {money(backfill.summary.grossProfitImpact)}; dampak persediaan: {money(backfill.summary.inventoryImpact)}.
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
