'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CASH_COUNT_SOURCES,
  CASH_COUNT_SOURCE_LABELS,
  type CashCountSource,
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
import type { CashCountDto } from '@/lib/types';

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
  date: string;
  source: CashCountSource;
  countedAmount: string;
  note: string;
}

const emptyDraft = (): Draft => ({
  date: dateString(new Date()),
  source: 'LACI_KASIR',
  countedAmount: '',
  note: '',
});

export default function CashCountsPage() {
  const { staff } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canView = Boolean(
    staff && ['OWNER', 'MANAGER'].includes(staff.role) && staff.permissions.includes('view_reports'),
  );
  const canWrite = Boolean(staff?.permissions.includes('manage_cash_counts'));
  const isOwner = staff?.role === 'OWNER';

  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [adjustTarget, setAdjustTarget] = useState<CashCountDto | null>(null);
  const [adjustNote, setAdjustNote] = useState('');
  const [voidAdjustTarget, setVoidAdjustTarget] = useState<CashCountDto | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidCountTarget, setVoidCountTarget] = useState<CashCountDto | null>(null);

  const countsQuery = useQuery({
    queryKey: ['cash-counts'],
    queryFn: () => apiFetch<CashCountDto[]>('/cash-counts'),
    enabled: canView,
  });

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: ['cash-counts'] });
    void queryClient.invalidateQueries({ queryKey: ['reports', 'financial'] });
    void queryClient.invalidateQueries({ queryKey: ['expenses'] });
  }

  const createMutation = useMutation({
    mutationFn: () => {
      const counted = Number(draft.countedAmount);
      if (counted < 0 || Number.isNaN(counted)) throw new Error('Nominal kas fisik tidak valid.');
      return apiFetch<CashCountDto>('/cash-counts', {
        method: 'POST',
        body: {
          date: draft.date,
          source: draft.source,
          countedAmount: counted,
          note: draft.note,
        },
      });
    },
    onSuccess: () => {
      toast('Kas fisik dicatat.', 'success');
      setCreateOpen(false);
      setDraft(emptyDraft());
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const adjustMutation = useMutation({
    mutationFn: () => {
      if (!adjustTarget) throw new Error('Pencocokan tidak ditemukan.');
      return apiFetch<CashCountDto>(`/cash-counts/${adjustTarget.id}/adjustment`, {
        method: 'POST',
        body: { note: adjustNote },
      });
    },
    onSuccess: () => {
      toast('Penyesuaian kas dicatat.', 'success');
      setAdjustTarget(null);
      setAdjustNote('');
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const voidAdjustMutation = useMutation({
    mutationFn: () => {
      if (!voidAdjustTarget) throw new Error('Pencocokan tidak ditemukan.');
      return apiFetch<CashCountDto>(`/cash-counts/${voidAdjustTarget.id}/void-adjustment`, {
        method: 'POST',
        body: { reason: voidReason },
      });
    },
    onSuccess: () => {
      toast('Penyesuaian kas di-void.', 'success');
      setVoidAdjustTarget(null);
      setVoidReason('');
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const voidCountMutation = useMutation({
    mutationFn: () => {
      if (!voidCountTarget) throw new Error('Pencocokan tidak ditemukan.');
      return apiFetch<CashCountDto>(`/cash-counts/${voidCountTarget.id}/void`, {
        method: 'POST',
        body: { reason: voidReason },
      });
    },
    onSuccess: () => {
      toast('Pencocokan kas di-void.', 'success');
      setVoidCountTarget(null);
      setVoidReason('');
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  if (!canView) {
    return <ErrorState title="Akses ditolak" description="Kas Fisik hanya untuk Pemilik dan Manajer." />;
  }

  const counts = countsQuery.data ?? [];

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Pencocokan Kas Fisik"
        description="Bandingkan kas fisik dengan saldo sistem. Selisih tidak dijurnal otomatis."
        actions={
          <>
            <Link href="/app/finance">
              <Button size="sm" variant="ghost">Kembali ke Laporan</Button>
            </Link>
            {canWrite && (
              <Button size="sm" variant="dark" onClick={() => setCreateOpen(true)}>
                + Kas Fisik
              </Button>
            )}
          </>
        }
      />

      {countsQuery.isLoading ? (
        <Card className="p-4"><LoadingState label="Memuat kas fisik..." /></Card>
      ) : countsQuery.isError ? (
        <Card className="p-4">
          <ErrorState
            description={getApiErrorMessage(countsQuery.error)}
            action={<Button size="sm" onClick={() => void countsQuery.refetch()}>Coba lagi</Button>}
          />
        </Card>
      ) : counts.length === 0 ? (
        <EmptyState title="Belum ada pencocokan" description="Catat kas fisik untuk mencocokkan saldo sistem." />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <thead>
              <tr>
                <Th>Tanggal</Th>
                <Th>Sumber</Th>
                <Th align="right">Kas fisik</Th>
                <Th align="right">Sistem</Th>
                <Th align="right">Selisih</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {counts.map((count) => {
                const voided = Boolean(count.voidedAt);
                const hasAdjustment = Boolean(count.adjustmentExpenseId || count.adjustmentOtherIncomeId);
                return (
                  <Tr key={count.id} className={cn(voided && 'text-muted')}>
                    <Td>{formatDate(count.date)}</Td>
                    <Td>
                      {count.sourceLabel}
                      {count.note && <span className="block text-[9px] text-muted">{count.note}</span>}
                    </Td>
                    <Td align="right">{money(count.countedAmount)}</Td>
                    <Td align="right">{money(count.systemAmount)}</Td>
                    <Td align="right">{money(count.difference)}</Td>
                    <Td>
                      {voided ? (
                        <Badge tone="out">Void</Badge>
                      ) : (
                        <Badge tone={count.status === 'MATCH' ? 'ok' : 'low'}>
                          {count.status === 'MATCH' ? 'Sesuai' : 'Selisih'}
                        </Badge>
                      )}
                    </Td>
                    <Td align="right">
                      <div className="flex justify-end gap-1">
                        {isOwner && !voided && Math.abs(count.difference) >= 0.01 && !hasAdjustment && (
                          <Button
                            size="sm"
                            variant="dark"
                            onClick={() => {
                              setAdjustTarget(count);
                              setAdjustNote('');
                            }}
                          >
                            Sesuaikan
                          </Button>
                        )}
                        {isOwner && hasAdjustment && !voided && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setVoidAdjustTarget(count);
                              setVoidReason('');
                            }}
                          >
                            Void penyesuaian
                          </Button>
                        )}
                        {canWrite && !voided && !hasAdjustment && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setVoidCountTarget(count);
                              setVoidReason('');
                            }}
                          >
                            Void
                          </Button>
                        )}
                      </div>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Catat kas fisik"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)} className="flex-1">Batal</Button>
            <Button variant="dark" onClick={() => createMutation.mutate()} disabled={createMutation.isPending} className="flex-1">
              Simpan
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Tanggal">
            <Input type="date" value={draft.date} max={dateString(new Date())} onChange={(event) => setDraft((current) => ({ ...current, date: event.target.value }))} />
          </Field>
          <Field label="Sumber">
            <Select value={draft.source} onChange={(event) => setDraft((current) => ({ ...current, source: event.target.value as CashCountSource }))}>
              {CASH_COUNT_SOURCES.map((source) => (
                <option key={source} value={source}>{CASH_COUNT_SOURCE_LABELS[source]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Jumlah kas fisik">
            <Input type="number" min={0} value={draft.countedAmount} onChange={(event) => setDraft((current) => ({ ...current, countedAmount: event.target.value }))} />
          </Field>
          <Field label="Catatan (opsional)">
            <Input value={draft.note} onChange={(event) => setDraft((current) => ({ ...current, note: event.target.value }))} />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title="Catat penyesuaian kas"
        description={adjustTarget ? `Selisih ${money(adjustTarget.difference)}` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdjustTarget(null)} className="flex-1">Batal</Button>
            <Button variant="dark" onClick={() => adjustMutation.mutate()} disabled={adjustNote.trim().length < 3 || adjustMutation.isPending} className="flex-1">
              Simpan
            </Button>
          </>
        }
      >
        <Field label="Keterangan wajib">
          <Input value={adjustNote} onChange={(event) => setAdjustNote(event.target.value)} placeholder="Contoh: selisih hitung laci" />
        </Field>
      </Modal>

      <Modal
        open={Boolean(voidAdjustTarget) || Boolean(voidCountTarget)}
        onClose={() => {
          setVoidAdjustTarget(null);
          setVoidCountTarget(null);
          setVoidReason('');
        }}
        title={voidAdjustTarget ? 'Void penyesuaian kas' : 'Void pencocokan kas'}
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setVoidAdjustTarget(null);
                setVoidCountTarget(null);
                setVoidReason('');
              }}
              className="flex-1"
            >
              Batal
            </Button>
            <Button
              variant="dark"
              onClick={() => (voidAdjustTarget ? voidAdjustMutation.mutate() : voidCountMutation.mutate())}
              disabled={voidReason.trim().length < 3}
              className="flex-1"
            >
              Void
            </Button>
          </>
        }
      >
        <Field label="Alasan void">
          <Input value={voidReason} onChange={(event) => setVoidReason(event.target.value)} />
        </Field>
      </Modal>
    </div>
  );
}
