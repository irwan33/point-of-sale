'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FIXED_ASSET_FUNDING_SOURCES,
  FIXED_ASSET_FUNDING_SOURCE_LABELS,
  type FixedAssetFundingSource,
} from '@pos/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  Table,
  Td,
  Th,
  Tr,
  useToast,
  cn,
} from '@pos/ui';
import Link from 'next/link';
import { useState } from 'react';

import { useAuth } from '@/components/providers/auth-provider';
import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { confirmNegativeCash } from '@/lib/negative-cash';
import type { FixedAssetDto, LoanDto } from '@/lib/types';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function dateString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatDate(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

function money(value: number): string {
  return `Rp ${Math.abs(Math.round(value)).toLocaleString('id-ID')}`;
}

interface Draft {
  name: string;
  acquisitionDate: string;
  cost: string;
  usefulLifeMonths: string;
  salvageValue: string;
  fundingSource: FixedAssetFundingSource;
  loanId: string;
}

const emptyDraft = (): Draft => ({
  name: '',
  acquisitionDate: dateString(new Date()),
  cost: '',
  usefulLifeMonths: '12',
  salvageValue: '0',
  fundingSource: 'KAS',
  loanId: '',
});

export default function AssetsPage() {
  const { staff } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canView = Boolean(
    staff && ['OWNER', 'MANAGER'].includes(staff.role) && staff.permissions.includes('view_reports'),
  );
  const canWrite = Boolean(staff?.role === 'OWNER' && staff.permissions.includes('manage_fixed_assets'));

  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [voidTarget, setVoidTarget] = useState<FixedAssetDto | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const assetsQuery = useQuery({
    queryKey: ['fixed-assets'],
    queryFn: () => apiFetch<FixedAssetDto[]>('/fixed-assets?limit=100'),
    enabled: canView,
  });
  const loansQuery = useQuery({
    queryKey: ['loans', 'assets'],
    queryFn: () => apiFetch<LoanDto[]>('/loans?limit=100&status=ACTIVE'),
    enabled: canView,
  });

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: ['fixed-assets'] });
    void queryClient.invalidateQueries({ queryKey: ['reports', 'financial'] });
    void queryClient.invalidateQueries({ queryKey: ['equity'] });
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      const cost = Number(draft.cost);
      const life = Number(draft.usefulLifeMonths);
      const salvage = Number(draft.salvageValue);
      if (!(cost > 0) || !(life > 0) || salvage < 0) {
        throw new Error('Harga perolehan, umur, dan nilai residu tidak valid.');
      }
      if (draft.fundingSource === 'UTANG' && !draft.loanId) {
        throw new Error('Pilih pinjaman untuk sumber dana utang.');
      }
      if (
        draft.fundingSource === 'KAS' &&
        !(await confirmNegativeCash(cost, 'pembelian aset tunai'))
      ) {
        throw new Error('Dibatalkan.');
      }
      return apiFetch<FixedAssetDto>('/fixed-assets', {
        method: 'POST',
        body: {
          name: draft.name,
          acquisitionDate: draft.acquisitionDate,
          cost,
          usefulLifeMonths: life,
          salvageValue: salvage,
          fundingSource: draft.fundingSource,
          ...(draft.fundingSource === 'UTANG' ? { loanId: draft.loanId } : {}),
        },
      });
    },
    onSuccess: () => {
      toast('Aset tetap dicatat.', 'success');
      setCreateOpen(false);
      setDraft(emptyDraft());
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const voidMutation = useMutation({
    mutationFn: () => {
      if (!voidTarget) throw new Error('Aset tidak ditemukan.');
      return apiFetch<FixedAssetDto>(`/fixed-assets/${voidTarget.id}/void`, {
        method: 'POST',
        body: { reason: voidReason },
      });
    },
    onSuccess: () => {
      toast('Aset di-void.', 'success');
      setVoidTarget(null);
      setVoidReason('');
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  if (!canView) {
    return <ErrorState title="Akses ditolak" description="Aset Tetap hanya dapat diakses Pemilik dan Manajer." />;
  }

  const assets = assetsQuery.data ?? [];
  const activeLoans = loansQuery.data ?? [];

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Aset Tetap"
        description="Penyusutan dimulai pada bulan perolehan. Penjualan/pelepasan belum didukung."
        actions={
          <>
            <Link href="/app/finance">
              <Button size="sm" variant="ghost">Kembali ke Laporan</Button>
            </Link>
            {canWrite && (
              <Button size="sm" variant="dark" onClick={() => setCreateOpen(true)}>
                + Aset Tetap
              </Button>
            )}
          </>
        }
      />

      {assetsQuery.isLoading ? (
        <Card className="p-4"><LoadingState label="Memuat aset..." /></Card>
      ) : assetsQuery.isError ? (
        <Card className="p-4">
          <ErrorState
            description={getApiErrorMessage(assetsQuery.error)}
            action={<Button size="sm" onClick={() => void assetsQuery.refetch()}>Coba lagi</Button>}
          />
        </Card>
      ) : assets.length === 0 ? (
        <EmptyState title="Belum ada aset tetap" description="Tambahkan peralatan atau aset tetap lainnya." />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <thead>
              <tr>
                <Th>Aset</Th>
                <Th>Perolehan</Th>
                <Th>Pendanaan</Th>
                <Th align="right">Harga</Th>
                <Th align="right">Penyusutan/bln</Th>
                <Th align="right">Akumulasi</Th>
                <Th align="right">Nilai buku</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {assets.map((asset) => (
                <Tr key={asset.id} className={cn(asset.voidedAt && 'text-muted')}>
                  <Td>
                    <b className="block text-[11px]">{asset.name}</b>
                    <span className="text-[9px] text-muted">
                      {asset.usefulLifeMonths} bulan · residu {money(asset.salvageValue)}
                    </span>
                    {asset.voidedAt && <Badge tone="out" className="mt-1">Void</Badge>}
                  </Td>
                  <Td>{formatDate(asset.acquisitionDate)}</Td>
                  <Td>
                    <Badge tone="muted">{asset.fundingSourceLabel}</Badge>
                    {asset.loan && <span className="mt-1 block text-[9px] text-muted">{asset.loan.lender}</span>}
                  </Td>
                  <Td align="right">{money(asset.cost)}</Td>
                  <Td align="right">{money(asset.monthlyDepreciation)}</Td>
                  <Td align="right">{money(asset.accumulatedDepreciation)}</Td>
                  <Td align="right">{money(asset.netBookValue)}</Td>
                  <Td align="right">
                    {canWrite && !asset.voidedAt && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setVoidTarget(asset);
                          setVoidReason('');
                        }}
                      >
                        Void
                      </Button>
                    )}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Aset tetap baru"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)} className="flex-1">Batal</Button>
            <Button variant="dark" onClick={() => createMutation.mutate()} disabled={createMutation.isPending} className="flex-1">
              {createMutation.isPending ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Nama aset">
            <Input value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} />
          </Field>
          <Field label="Tanggal perolehan">
            <Input type="date" value={draft.acquisitionDate} max={dateString(new Date())} onChange={(event) => setDraft((current) => ({ ...current, acquisitionDate: event.target.value }))} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Harga perolehan">
              <Input type="number" min={0} value={draft.cost} onChange={(event) => setDraft((current) => ({ ...current, cost: event.target.value }))} />
            </Field>
            <Field label="Umur (bulan)">
              <Input type="number" min={1} value={draft.usefulLifeMonths} onChange={(event) => setDraft((current) => ({ ...current, usefulLifeMonths: event.target.value }))} />
            </Field>
          </div>
          <Field label="Nilai residu">
            <Input type="number" min={0} value={draft.salvageValue} onChange={(event) => setDraft((current) => ({ ...current, salvageValue: event.target.value }))} />
          </Field>
          <Field label="Sumber dana">
            <Select
              value={draft.fundingSource}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  fundingSource: event.target.value as FixedAssetFundingSource,
                  loanId: event.target.value === 'UTANG' ? current.loanId : '',
                }))
              }
            >
              {FIXED_ASSET_FUNDING_SOURCES.map((source) => (
                <option key={source} value={source}>{FIXED_ASSET_FUNDING_SOURCE_LABELS[source]}</option>
              ))}
            </Select>
          </Field>
          {draft.fundingSource === 'UTANG' && (
            <Field label="Pinjaman">
              <Select value={draft.loanId} onChange={(event) => setDraft((current) => ({ ...current, loanId: event.target.value }))}>
                <option value="">Pilih pinjaman</option>
                {activeLoans.map((loan) => (
                  <option key={loan.id} value={loan.id}>{loan.lender} · sisa {money(loan.outstandingPrincipal)}</option>
                ))}
              </Select>
            </Field>
          )}
          {draft.fundingSource === 'SETORAN_PEMILIK' && (
            <p className="text-[10px] text-muted">Aset ini otomatis dicatat sebagai setoran modal pemilik (non-kas).</p>
          )}
        </div>
      </Modal>

      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title="Void aset tetap"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setVoidTarget(null)} className="flex-1">Batal</Button>
            <Button variant="dark" onClick={() => voidMutation.mutate()} disabled={voidReason.trim().length < 3 || voidMutation.isPending} className="flex-1">
              Void
            </Button>
          </>
        }
      >
        <Field label="Alasan void">
          <Input value={voidReason} onChange={(event) => setVoidReason(event.target.value)} placeholder="Contoh: salah input aset" />
        </Field>
      </Modal>
    </div>
  );
}
